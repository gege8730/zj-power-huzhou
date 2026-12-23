import type { Dayjs } from 'dayjs'
import { downloadFy4bGridFile, getFy4bGridFileList, type Fy4bGridFile } from '@/api/newEnergy'
import { parseScmocPngData, SCMOC_PNG_MISSING_VALUE, type ScmocPngGrid } from '@/utils/scmocPng'

/** FY-4B 总辐射产品编码（15 分钟一张 PNG，格点值 W/㎡） */
export const FY4B_RADIATION_PROD_CODE = 'FY4B_SSR_SSI'

/** 辐射预报站点（来自湖州辐射站点接口的站号 / 站名 / 经纬度） */
export interface RadiationStation {
  id: string
  name: string
  lon: number
  lat: number
  county?: string
}

/** 站点时序中的一个 15 分钟时次；无文件或格点缺测时为 null（曲线断开） */
export interface RadiationSeriesPoint {
  fullTime: string
  value: number | null
}

const SLOT_MINUTES = 15
const DOWNLOAD_CONCURRENCY = 4
/** 文件列表接口单次返回条数上限与分批窗口（3 天 × 96 个 15 分钟时次 = 288 < 500） */
const FILE_LIST_LIMIT = 500
const FILE_WINDOW_DAYS = 3
const SERIES_CACHE_LIMIT = 6000
/** 缺测（null）缓存的有效期：文件可能晚到，短 TTL 后允许重新探测 */
const NULL_CACHE_TTL_MS = 2 * 60 * 1000
interface SeriesCacheEntry { value: number | null; at: number }
/** 站位采样值缓存：key = 站点 + ptime，避免同一日期反复统计时重复下载解析 */
const seriesCache = new Map<string, SeriesCacheEntry>()

function cacheKey(station: RadiationStation, ptime: string) {
  const stationKey = station.id || `${station.lon.toFixed(3)},${station.lat.toFixed(3)}`
  return `${stationKey}|${ptime}`
}

function rememberCache(key: string, value: number | null) {
  if (seriesCache.has(key)) seriesCache.delete(key)
  seriesCache.set(key, { value, at: Date.now() })
  while (seriesCache.size > SERIES_CACHE_LIMIT) {
    const oldest = seriesCache.keys().next().value
    if (oldest === undefined) break
    seriesCache.delete(oldest)
  }
}

function readCache(key: string): { hit: boolean; value: number | null } {
  const entry = seriesCache.get(key)
  if (!entry) return { hit: false, value: null }
  // 缺测值只短暂缓存：该时次文件可能刚生成 / 缺测判据来自夜间，过一会儿再试仍可命中真实值
  if (entry.value === null && Date.now() - entry.at > NULL_CACHE_TTL_MS) {
    seriesCache.delete(key)
    return { hit: false, value: null }
  }
  return { hit: true, value: entry.value }
}

/** 取站点经纬度最近的 FY-4B 格点（parseScmocPngData 输出行序南→北，直接按 sLat 起算） */
function sampleGridAt(grid: ScmocPngGrid, lon: number, lat: number): number | null {
  const { meta, values } = grid
  if (!meta.width || !meta.height || !meta.lonStep || !meta.latStep) return null
  const col = Math.round((lon - meta.sLon) / meta.lonStep)
  const row = Math.round((lat - meta.sLat) / meta.latStep)
  if (col < 0 || col >= meta.width || row < 0 || row >= meta.height) return null
  const raw = values[row * meta.width + col]
  if (!Number.isFinite(raw) || raw === SCMOC_PNG_MISSING_VALUE || raw >= 9999) return null
  return Math.round(raw * 10) / 10
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      await worker(items[index])
    }
  })
  await Promise.all(runners)
}

/**
 * 站点 FY-4B 辐射时序：
 * 1) 按统计时段取 FY4B_SSR_SSI 文件列表；
 * 2) 时段内按 15 分钟铺横轴，有文件的时次下载 PNG → 解析 → 取站点最近格点；
 * 3) 无文件/夜间缺测/越界统一为 null，保证曲线只在有值处绘制。
 */
export async function loadStationSeries(
  station: RadiationStation,
  start: Dayjs,
  end: Dayjs,
  onProgress?: (done: number, total: number) => void,
): Promise<RadiationSeriesPoint[]> {
  // 文件列表按窗口分批拉取（接口单次 limitCnt 上限 1000，且时段过长会被截断）：每批 3 天约 288 个 15 分钟时次
  const files: Fy4bGridFile[] = []
  for (let windowStart = start.startOf('day'); !windowStart.isAfter(end); windowStart = windowStart.add(FILE_WINDOW_DAYS, 'day')) {
    const windowEnd = windowStart.add(FILE_WINDOW_DAYS, 'day').subtract(1, 'millisecond')
    const res = await getFy4bGridFileList({
      prodCode: FY4B_RADIATION_PROD_CODE,
      startTime: windowStart.format('YYYYMMDDHHmmss'),
      endTime: (windowEnd.isAfter(end) ? end : windowEnd).format('YYYYMMDDHHmmss'),
      limitCnt: FILE_LIST_LIMIT,
      dataType: 'png',
      dataFormat: 'json',
    })
    if (Array.isArray(res?.DS)) files.push(...res.DS)
  }
  files.sort((a, b) => String(a.ptime).localeCompare(String(b.ptime)))
  const fileByPtime = new Map<string, Fy4bGridFile>()
  files.forEach((file) => {
    if (file?.ptime && file.filePath) fileByPtime.set(String(file.ptime), file)
  })

  // 时段内的 15 分钟槽位（与产品时次对齐：起点 / 终点都向下取整到 15 分钟边界，否则任意分钟选择器永远匹配不到产品 ptime）
  const alignSlot = (time: Dayjs) => {
    const floored = time.second(0).millisecond(0)
    return floored.subtract(floored.minute() % SLOT_MINUTES, 'minute')
  }
  const slotStart = alignSlot(start)
  const slotEnd = alignSlot(end)
  const slots: Array<{ ptime: string; fullTime: string }> = []
  for (let t = slotStart; !t.isAfter(slotEnd); t = t.add(SLOT_MINUTES, 'minute')) {
    slots.push({ ptime: `${t.format('YYYYMMDDHHmm')}00`, fullTime: t.format('YYYY-MM-DD HH:mm') })
  }

  const valueByPtime = new Map<string, number | null>()
  const pending: Array<{ ptime: string; filePath: string }> = []
  slots.forEach(({ ptime }) => {
    const key = cacheKey(station, ptime)
    const cached = readCache(key)
    if (cached.hit) {
      valueByPtime.set(ptime, cached.value)
      return
    }
    const file = fileByPtime.get(ptime)
    if (!file) {
      valueByPtime.set(ptime, null)
      return
    }
    pending.push({ ptime, filePath: file.filePath })
  })

  const total = slots.length
  let done = slots.length - pending.length
  onProgress?.(done, total)
  await runWithConcurrency(pending, DOWNLOAD_CONCURRENCY, async ({ ptime, filePath }) => {
    let value: number | null = null
    let ok = false
    try {
      const blob = await downloadFy4bGridFile({ ptime, filePath })
      const grid = await parseScmocPngData(blob)
      value = sampleGridAt(grid, station.lon, station.lat)
      ok = true
    } catch (error) {
      console.warn('[新能源] FY-4B 辐射文件解析失败', ptime, error)
    }
    valueByPtime.set(ptime, value)
    if (ok) rememberCache(cacheKey(station, ptime), value)
    done += 1
    onProgress?.(done, total)
  })

  return slots.map(({ ptime, fullTime }) => ({ fullTime, value: valueByPtime.get(ptime) ?? null }))
}
