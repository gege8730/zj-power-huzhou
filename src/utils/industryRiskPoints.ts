/**
 * 行业风险点整理（地质灾害页「行业底座」的数据源）。
 *
 * 数据来自众创平台的两个签名接口：
 * - `getQJDsectors`：行业领域列表（`industrySectorId` + `sectorName`）
 * - `getQJDwarnPoints`：各行业的风险点（带经纬度）
 *
 * 这里做三件事：
 * 1. 按 `sectorName` 把行业 ID 对到「行业底座」的 8 个行业 key（顺序与左侧面板一致）；
 * 2. 用 `industrySectorId` 把风险点归到对应行业，并取经纬度；
 * 3. 只保留湖州范围（有行政区码看 3305 前缀，没有码看是否落在湖州外接框内）。
 */
import { INDUSTRY_BASE_ITEMS } from '@/components/left/industryBaseShared'
import { HUZHOU_ADCODE_PREFIX } from '@/constants/huzhouRegions'
import { matchIndustryKey } from '@/utils/industryWarnings'

/** 整理后的行业风险点：可直接按经纬度落图，并按行业底座勾选状态过滤 */
export interface IndustryRiskPoint {
  /** 命中的行业底座 key */
  industryKey: string
  /** 行业名称（山洪灾害 / 地质灾害 …） */
  industryLabel: string
  /** 接口下发的行业 ID，便于回查 */
  industrySectorId: string
  /** 行业图标（与左侧「行业底座」一致） */
  icon: string
  /** 风险点名称 */
  name: string
  lon: number
  lat: number
  /** 接口原始条目，后续做详情弹窗时直接取用 */
  raw: Record<string, any>
}

/** 接口列表常见包装：DS 直接是数组，或再包一层 dataList / list / rows / records */
function readList(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw
  const record = raw as Record<string, any> | null | undefined
  if (!record || typeof record !== 'object') return []
  const nested = record.dataList ?? record.list ?? record.rows ?? record.records ?? record.data
  return Array.isArray(nested) ? nested : []
}

const readId = (item: any) =>
  String(item?.industrySectorId ?? item?.sectorId ?? item?.id ?? '').trim()

const readSectorName = (item: any) =>
  String(item?.sectorName ?? item?.name ?? item?.sectorTitle ?? '').trim()

/** 经纬度候选字段：不同批次接口字段名不统一，逐个试 */
const COORD_PAIRS: Array<[string, string]> = [
  ['lon', 'lat'],
  ['lng', 'lat'],
  ['longitude', 'latitude'],
  ['warnPointLon', 'warnPointLat'],
  ['pointLon', 'pointLat'],
  ['gcjLon', 'gcjLat'],
  ['x', 'y'],
  ['LON', 'LAT'],
]

const isLon = (value: number) => value >= 73 && value <= 136
const isLat = (value: number) => value >= 3 && value <= 54

/** 读风险点经纬度：数值字段优先，其次兼容 "120.1,30.8" 这类字符串 */
function readCoordinate(item: any): [number, number] | null {
  for (const [lonKey, latKey] of COORD_PAIRS) {
    const lon = Number(item?.[lonKey])
    const lat = Number(item?.[latKey])
    if (Number.isFinite(lon) && Number.isFinite(lat) && isLon(lon) && isLat(lat)) return [lon, lat]
  }
  const text = String(item?.location ?? item?.point ?? item?.coordinate ?? '')
  const numbers = text.match(/-?\d+(?:\.\d+)?/g)
  if (!numbers || numbers.length < 2) return null
  const first = Number(numbers[0])
  const second = Number(numbers[1])
  if (isLon(first) && isLat(second)) return [first, second]
  if (isLat(first) && isLon(second)) return [second, first]
  return null
}

/** 行政区划码：风险点接口给的是 regionCode（12 位乡镇级），其余字段只是兜底 */
const readRegionCode = (item: any) =>
  String(item?.regionCode ?? item?.areaCode ?? item?.adcode ?? item?.countyCode ?? '').trim()

/**
 * 是否属于湖州：只认行政区划码，`regionCode` 以 3305 开头即为湖州（含下属区县）。
 * 不再用经纬度包围盒兜底：包围盒会盖到杭州、嘉兴等邻市（实测框内有 2 万多条外市点），
 * 宁可丢掉极少数没有区划码的记录，也不能把外市点位画进湖州。
 */
const isHuzhouPoint = (item: any) => readRegionCode(item).startsWith(HUZHOU_ADCODE_PREFIX)

/** sectorName → 行业 key（按行业底座顺序匹配），返回 industrySectorId → key 的映射 */
export function buildSectorKeyMap(rawSectors: unknown): Map<string, string> {
  const map = new Map<string, string>()
  readList(rawSectors).forEach((item) => {
    const id = readId(item)
    if (!id) return
    const key = matchIndustryKey(readSectorName(item))
    if (key) map.set(id, key)
  })
  return map
}

/** 把两个接口的返回整理成可直接落图的湖州行业风险点 */
export function toIndustryRiskPoints(rawSectors: unknown, rawPoints: unknown): IndustryRiskPoint[] {
  const sectorKeys = buildSectorKeyMap(rawSectors)
  if (!sectorKeys.size) return []

  const seen = new Set<string>()
  const result: IndustryRiskPoint[] = []
  readList(rawPoints).forEach((item) => {
    const industrySectorId = readId(item)
    const industryKey = sectorKeys.get(industrySectorId)
    if (!industryKey) return

    const point = readCoordinate(item)
    if (!point || !isHuzhouPoint(item)) return

    const meta = INDUSTRY_BASE_ITEMS.find((entry) => entry.key === industryKey)
    const name = String(
      item?.warnPointName ?? item?.pointName ?? item?.name ?? item?.title ?? meta?.label ?? '',
    ).trim()
    // 同一点位可能重复下发，按「行业 + 坐标 + 名称」去重
    const uniqueKey = `${industryKey}|${point[0].toFixed(4)}|${point[1].toFixed(4)}|${name}`
    if (seen.has(uniqueKey)) return
    seen.add(uniqueKey)

    result.push({
      industryKey,
      industryLabel: meta?.label ?? '',
      industrySectorId,
      icon: meta?.icon ?? '',
      name,
      lon: point[0],
      lat: point[1],
      raw: item,
    })
  })
  return result
}

/**
 * 会话级缓存：风险点接口一次返回 8MB / 8 万条，耗时 5–6 秒，
 * 同一标签页内只拉一次；只缓存筛完湖州的部分（约 2000 条，几百 KB）。
 * v2：筛选口径改为「只认 regionCode」，旧缓存作废。
 */
const CACHE_KEY = 'hzqx:industry-risk-points:v2'
/** 缓存有效期：风险点相对静态，30 分钟内复用，超时重新拉取 */
const CACHE_TTL_MS = 30 * 60 * 1000

interface RiskPointCachePayload {
  savedAt: number
  points: IndustryRiskPoint[]
}

/** 读缓存；过期 / 解析失败 / 结构不对时返回 null，并顺手清掉脏数据 */
export function readCachedIndustryRiskPoints(): IndustryRiskPoint[] | null {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const payload = JSON.parse(raw) as RiskPointCachePayload
    if (!payload || !Array.isArray(payload.points) || typeof payload.savedAt !== 'number') {
      window.sessionStorage.removeItem(CACHE_KEY)
      return null
    }
    if (Date.now() - payload.savedAt > CACHE_TTL_MS) {
      window.sessionStorage.removeItem(CACHE_KEY)
      return null
    }
    return payload.points
  } catch {
    return null
  }
}

/** 写缓存；sessionStorage 不可用（隐私模式 / 配额满）时静默跳过 */
export function writeCachedIndustryRiskPoints(points: IndustryRiskPoint[]): void {
  try {
    const payload: RiskPointCachePayload = { savedAt: Date.now(), points }
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload))
  } catch {
    // 存不下就算了，下次照常请求接口
  }
}

/** 清掉缓存（接口换字段 / 需要强制刷新时调用） */
export function clearCachedIndustryRiskPoints(): void {
  try {
    window.sessionStorage.removeItem(CACHE_KEY)
  } catch {
    // ignore
  }
}
