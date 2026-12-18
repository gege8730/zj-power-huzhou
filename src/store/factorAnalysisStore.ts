import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import { getDataFile, getTimeList } from '@/api/weather'
import { getStaRadiationByTime, getStaRadiationTimeList } from '@/api/newEnergy'
import type { StaRadiationItem } from '@/api/newEnergy'

/** 弹窗「实况要素」下拉项：与源站 homeConfig 的要素表对齐，只列有自动站数据源的实况要素 */
export interface FactorAnalysisElement {
  key: string
  label: string
  /** 所属类别（气温/降水/风/能见度/相对湿度/辐射），同一类别同时只能选一个要素 */
  group: string
  type: string
  optionIndex: number
  stationEle: string
  /** 格点数据（METEREAL）要素编码，空表示该要素没有格点数据 */
  gridEle?: string
  unit: string
  digits: number
  /** 数据来源：自动站逐小时文件（默认）或新能源辐射站接口 */
  source?: 'station' | 'radiation'
}

export interface FactorAnalysisCurvePoint {
  time: string
  fullTime: string
  value: number | null
}

/** 一条要素曲线（多选要素时一个要素一条） */
export interface FactorAnalysisSeries {
  key: string
  label: string
  type: string
  unit: string
  points: FactorAnalysisCurvePoint[]
}

/** 距离点击格点最近的自动站 */
export interface FactorAnalysisStation {
  stationId: string
  stationName: string
  countyName: string
  lon: number
  lat: number
  distanceKm: number
}

interface TimelineItem {
  dateTime: string
  filePath: string
}

interface StationRow {
  stationId?: string | number
  stationName?: string
  cnty?: string
  longitude?: number
  latitude?: number
  value?: number | string
  srcValue?: string
  [key: string]: unknown
}

const ANALYSIS_ELEMENTS: FactorAnalysisElement[] = [
  { key: 'temperature-0', label: '整点气温', group: '气温', type: 'temperature', optionIndex: 0, stationEle: 'T1', gridEle: '10MIN_T', unit: '℃', digits: 1 },
  { key: 'temperature-1', label: '日最高气温', group: '气温', type: 'temperature', optionIndex: 1, stationEle: 'TH24', gridEle: 'TH24', unit: '℃', digits: 1 },
  { key: 'temperature-2', label: '日最低气温', group: '气温', type: 'temperature', optionIndex: 2, stationEle: 'TL24', gridEle: 'TL24', unit: '℃', digits: 1 },
  { key: 'precipitation-0', label: '1小时降水', group: '降水', type: 'precipitation', optionIndex: 0, stationEle: 'R1', gridEle: 'R', unit: 'mm', digits: 1 },
  { key: 'precipitation-1', label: '3小时降水', group: '降水', type: 'precipitation', optionIndex: 1, stationEle: 'R3', gridEle: 'R3', unit: 'mm', digits: 1 },
  { key: 'precipitation-2', label: '6小时降水', group: '降水', type: 'precipitation', optionIndex: 2, stationEle: 'R6', gridEle: 'R6', unit: 'mm', digits: 1 },
  { key: 'precipitation-3', label: '12小时降水', group: '降水', type: 'precipitation', optionIndex: 3, stationEle: 'R12', gridEle: 'R12', unit: 'mm', digits: 1 },
  { key: 'precipitation-4', label: '24小时降水', group: '降水', type: 'precipitation', optionIndex: 4, stationEle: 'R24', gridEle: 'R24', unit: 'mm', digits: 1 },
  { key: 'wind-0', label: '极大风', group: '风', type: 'wind', optionIndex: 0, stationEle: 'WSIM1', gridEle: 'EXMAXWINDV', unit: 'm/s', digits: 1 },
  { key: 'visibility-0', label: '整点能见度', group: '能见度', type: 'visibility', optionIndex: 0, stationEle: 'VIS1', gridEle: 'VIS', unit: 'm', digits: 0 },
  { key: 'visibility-1', label: '日最小能见度', group: '能见度', type: 'visibility', optionIndex: 1, stationEle: 'VIS24', gridEle: 'VIS24', unit: 'm', digits: 0 },
  { key: 'humidity-0', label: '整点湿度', group: '相对湿度', type: 'humidity', optionIndex: 0, stationEle: 'RH1', gridEle: '10MIN_RELH', unit: '%', digits: 1 },
  { key: 'radiation-0', label: '站点辐射', group: '辐射', type: 'radiation', optionIndex: 0, stationEle: '', unit: 'W/㎡', digits: 0, source: 'radiation' },
]

/** 下拉分组顺序与显示名 */
const ELEMENT_GROUP_LABELS = ['气温', '降水', '风', '能见度', '相对湿度', '辐射']

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const radius = 6371
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(a))
}

/**
 * 按点击点粗略落在湖州哪个区县，供副标题「县-站名气象站」使用。
 * 源站 county_ex 由后端直接给出，本项目自动站文件没有该字段，这里按经纬度近似。
 */
function inferCounty(lng: number, lat: number) {
  if (lng < 119.86 && lat < 30.82) return '安吉县'
  if (lng < 120.16 && lat >= 30.86) return '长兴县'
  if (lng < 120.22 && lat < 30.78) return '德清县'
  if (lng >= 120.34 && lat >= 30.79) return '南浔区'
  return '吴兴区'
}

function pickNearestStation(list: StationRow[], lng: number, lat: number) {
  let best: StationRow | null = null
  let bestKm = Number.POSITIVE_INFINITY
  for (const row of list) {
    const rowLat = Number(row.latitude)
    const rowLon = Number(row.longitude)
    if (!Number.isFinite(rowLat) || !Number.isFinite(rowLon)) continue
    const km = haversineKm(lat, lng, rowLat, rowLon)
    if (km < bestKm) {
      bestKm = km
      best = row
    }
  }
  return best ? { station: best, km: bestKm } : null
}

function readStationValue(row: StationRow | null | undefined, digits: number): number | null {
  if (!row) return null
  const raw = row.srcValue ?? row.value
  if (raw === undefined || raw === null || raw === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value)) return null
  return Number(value.toFixed(digits))
}

/** 辐射站点接口返回的 Lon/Lat 是字符串，按点击点找最近辐射站 */
function pickNearestRadiationStation(list: StaRadiationItem[], lng: number, lat: number) {
  let best: StaRadiationItem | null = null
  let bestKm = Number.POSITIVE_INFINITY
  for (const row of list) {
    const rowLat = Number(row.Lat)
    const rowLon = Number(row.Lon)
    if (!Number.isFinite(rowLat) || !Number.isFinite(rowLon)) continue
    const km = haversineKm(lat, lng, rowLat, rowLon)
    if (km < bestKm) {
      bestKm = km
      best = row
    }
  }
  return best ? { station: best, km: bestKm } : null
}

/** 辐射接口时次为 yyyyMMddHHmmss，转成 dayjs 对象（dayjs 核心不解自定义格式） */
function parseCompactTime(value: string) {
  const digits = String(value).replace(/\D/g, '')
  if (digits.length < 14) return dayjs(String(value))
  return dayjs(
    `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)} `
    + `${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}`,
  )
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * getDataFile 按 filePath 缓存：默认统计区间是 24 小时 = 24 个文件，
 * 切换要素 / 改时间 / 点统计会反复下载同一批文件，缓存后二次打开秒出。
 */
const stationRowsCache = new Map<string, Promise<StationRow[]>>()
const STATION_ROWS_CACHE_LIMIT = 600

/** 跨页面刷新的持久缓存：小时站点文件是不变的历史数据，放 IndexedDB 避免每次刷新重下 24 份 */
const STATION_CACHE_DB = 'hzqx-factor-analysis'
const STATION_CACHE_STORE = 'station-rows'
const STATION_CACHE_TTL = 7 * 24 * 60 * 60 * 1000

interface PersistedStationRows {
  savedAt: number
  rows: StationRow[]
}

let stationCacheDbPromise: Promise<IDBDatabase | null> | null = null

function pruneStationCache(db: IDBDatabase) {
  try {
    const tx = db.transaction(STATION_CACHE_STORE, 'readwrite')
    const request = tx.objectStore(STATION_CACHE_STORE).openCursor()
    const cutoff = Date.now() - STATION_CACHE_TTL
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const entry = cursor.value as PersistedStationRows | undefined
      if (!entry || entry.savedAt < cutoff) cursor.delete()
      cursor.continue()
    }
  } catch {
    // 清理失败不影响读取
  }
}

function openStationCacheDb(): Promise<IDBDatabase | null> {
  if (stationCacheDbPromise) return stationCacheDbPromise
  if (typeof indexedDB === 'undefined') {
    stationCacheDbPromise = Promise.resolve(null)
    return stationCacheDbPromise
  }
  stationCacheDbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(STATION_CACHE_DB, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STATION_CACHE_STORE)) {
          db.createObjectStore(STATION_CACHE_STORE)
        }
      }
      request.onsuccess = () => {
        const db = request.result
        pruneStationCache(db)
        resolve(db)
      }
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return stationCacheDbPromise
}

function readPersistedStationRows(filePath: string): Promise<StationRow[] | null> {
  return openStationCacheDb().then((db) => new Promise((resolve) => {
    if (!db) {
      resolve(null)
      return
    }
    try {
      const tx = db.transaction(STATION_CACHE_STORE, 'readonly')
      const request = tx.objectStore(STATION_CACHE_STORE).get(filePath)
      request.onsuccess = () => {
        const entry = request.result as PersistedStationRows | undefined
        if (!entry || !Array.isArray(entry.rows) || !entry.rows.length) {
          resolve(null)
          return
        }
        if (Date.now() - entry.savedAt > STATION_CACHE_TTL) {
          resolve(null)
          return
        }
        resolve(entry.rows)
      }
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  }))
}

function writePersistedStationRows(filePath: string, rows: StationRow[]) {
  void openStationCacheDb().then((db) => {
    if (!db) return
    try {
      const slimRows = rows.map((row) => ({
        stationId: row.stationId,
        stationName: row.stationName,
        cnty: row.cnty,
        longitude: row.longitude,
        latitude: row.latitude,
        value: row.value,
        srcValue: row.srcValue,
      }))
      const tx = db.transaction(STATION_CACHE_STORE, 'readwrite')
      tx.objectStore(STATION_CACHE_STORE).put({ savedAt: Date.now(), rows: slimRows } satisfies PersistedStationRows, filePath)
    } catch {
      // IndexedDB 写失败不影响本次请求
    }
  })
}

function getStationRows(filePath: string): Promise<StationRow[]> {
  const cached = stationRowsCache.get(filePath)
  if (cached) return cached
  const task = (async () => {
    const persisted = await readPersistedStationRows(filePath)
    if (persisted?.length) return persisted
    const response = await getDataFile({ filePath, region: '330500' })
    const rows = (Array.isArray(response?.DS) ? response.DS : []) as StationRow[]
    if (rows.length) void writePersistedStationRows(filePath, rows)
    return rows
  })()
  stationRowsCache.set(filePath, task)
  task.then((rows) => { if (!rows.length) stationRowsCache.delete(filePath) }).catch(() => { stationRowsCache.delete(filePath) })
  if (stationRowsCache.size > STATION_ROWS_CACHE_LIMIT) {
    const oldest = stationRowsCache.keys().next().value
    if (oldest !== undefined) stationRowsCache.delete(oldest)
  }
  return task
}

/** 要素时间轴缓存：同一要素 + 同一时间范围只请求一次，重复点击地图不再打接口 */
const timeListCache = new Map<string, Promise<TimelineItem[]>>()

/** 辐射站点时次 / 逐时次数据缓存 */
const radiationTimeListCache = new Map<string, Promise<string[]>>()
const radiationRowsCache = new Map<string, Promise<StaRadiationItem[]>>()
const RADIATION_CACHE_LIMIT = 300

function getRadiationTimeListCached(startText: string, endText: string): Promise<string[]> {
  const key = `${startText}|${endText}`
  const cached = radiationTimeListCache.get(key)
  if (cached) return cached
  const task = getStaRadiationTimeList({ startTime: startText, endTime: endText })
    .then((response: any) => {
      const list = Array.isArray(response?.DS) ? response.DS : []
      return [...new Set(list.map((item: unknown) => String(item ?? '')).filter(Boolean))].sort() as string[]
    })
  radiationTimeListCache.set(key, task)
  task.catch(() => { radiationTimeListCache.delete(key) })
  return task
}

function getRadiationRowsCached(ptime: string): Promise<StaRadiationItem[]> {
  const cached = radiationRowsCache.get(ptime)
  if (cached) return cached
  const task = getStaRadiationByTime({ ptime, adminCode: '330500' })
    .then((response: any) => (Array.isArray(response?.DS) ? response.DS : []) as StaRadiationItem[])
  radiationRowsCache.set(ptime, task)
  task.catch(() => { radiationRowsCache.delete(ptime) })
  if (radiationRowsCache.size > RADIATION_CACHE_LIMIT) {
    const oldest = radiationRowsCache.keys().next().value
    if (oldest !== undefined) radiationRowsCache.delete(oldest)
  }
  return task
}

function getTimeListCached(
  element: FactorAnalysisElement,
  startText: string,
  endText: string,
): Promise<TimelineItem[]> {
  const key = `${element.stationEle}|${startText}|${endText}`
  const cached = timeListCache.get(key)
  if (cached) return cached
  const task = getTimeList({
    ncType: 'DATAHOUSE',
    ele: element.stationEle,
    startTime: startText,
    endTime: endText,
  }).then((response: any) => (Array.isArray(response?.DS) ? response.DS : [])
    .filter((item: any) => item?.filePath)
    .sort((a: any, b: any) => dayjs(a.dateTime).valueOf() - dayjs(b.dateTime).valueOf()))
  timeListCache.set(key, task)
  task.catch(() => { timeListCache.delete(key) })
  return task
}

/** 格点数据（METEREAL）时间轴与网格文件缓存 */
interface GridDataFile {
  nx: number
  ny: number
  startLon: number
  startLat: number
  endLon?: number
  endLat?: number
  lonStep: number
  latStep: number
  missingValue?: number
  v: number[]
}

const gridTimeListCache = new Map<string, Promise<TimelineItem[]>>()
const gridDataCache = new Map<string, Promise<GridDataFile | null>>()
const GRID_DATA_CACHE_LIMIT = 240

function getGridTimeListCached(
  element: FactorAnalysisElement,
  startText: string,
  endText: string,
): Promise<TimelineItem[]> {
  const key = `${element.gridEle}|${startText}|${endText}`
  const cached = gridTimeListCache.get(key)
  if (cached) return cached
  const task = getTimeList({
    ncType: 'METEREAL',
    ele: element.gridEle || '',
    startTime: startText,
    endTime: endText,
  }).then((response: any) => (Array.isArray(response?.DS) ? response.DS : [])
    .filter((item: any) => item?.filePath && dayjs(item.dateTime).minute() === 0)
    .sort((a: any, b: any) => dayjs(a.dateTime).valueOf() - dayjs(b.dateTime).valueOf()))
  gridTimeListCache.set(key, task)
  task.catch(() => { gridTimeListCache.delete(key) })
  return task
}

function getGridDataCached(filePath: string): Promise<GridDataFile | null> {
  const cached = gridDataCache.get(filePath)
  if (cached) return cached
  const task = getDataFile({ filePath, region: '330500' }).then((response: any) => {
    const ds = response?.DS
    if (!ds || typeof ds !== 'object' || Array.isArray(ds)) return null
    if (!Array.isArray(ds.v) || !Number(ds.nx) || !Number(ds.ny)) return null
    return ds as GridDataFile
  })
  gridDataCache.set(filePath, task)
  task.then((grid) => { if (!grid) gridDataCache.delete(filePath) }).catch(() => { gridDataCache.delete(filePath) })
  if (gridDataCache.size > GRID_DATA_CACHE_LIMIT) {
    const oldest = gridDataCache.keys().next().value
    if (oldest !== undefined) gridDataCache.delete(oldest)
  }
  return task
}

/** 在网格中按点击经纬度取最近格点；越界或缺测返回 null */
function sampleGridValue(grid: GridDataFile, lng: number, lat: number): number | null {
  const { nx, ny, startLon, startLat, lonStep, latStep, v, missingValue } = grid
  if (!nx || !ny || !lonStep || !latStep) return null
  const col = Math.round((lng - startLon) / lonStep)
  const row = Math.round((lat - startLat) / latStep)
  if (col < 0 || col >= nx || row < 0 || row >= ny) return null
  const raw = Number(v[row * nx + col])
  if (!Number.isFinite(raw)) return null
  if (missingValue != null && raw === Number(missingValue)) return null
  return raw
}

export const useFactorAnalysisStore = defineStore('factorAnalysis', () => {
  const dialogVisible = ref(false)
  const lng = ref(0)
  const lat = ref(0)
  const selectedKeys = ref<string[]>(['temperature-0'])
  /** 源站「格点数据 / 站点数据」切换，默认站点数据（与源站弹窗一致） */
  const switchMode = ref<'site' | 'grid'>('site')
  const loading = ref(false)
  const seriesList = ref<FactorAnalysisSeries[]>([])
  const station = ref<FactorAnalysisStation | null>(null)
  /** 统计时间区间，格式 YYYY-MM-DD HH:mm */
  const statsRange = ref<[string, string]>(['', ''])
  let requestSerial = 0

  const elements = ANALYSIS_ELEMENTS
  const elementGroups = computed(() => ELEMENT_GROUP_LABELS
    .map((label) => ({
      label,
      options: elements.filter((item) => item.group === label),
    }))
    .filter((group) => group.options.length > 0))
  const selectedElements = computed(() => (
    selectedKeys.value
      .map((key) => elements.find((item) => item.key === key))
      .filter((item): item is FactorAnalysisElement => Boolean(item))
  ))
  const coordText = computed(() => `${lng.value.toFixed(2)}, ${lat.value.toFixed(2)}`)
  const stationText = computed(() => {
    const item = station.value
    if (!item) return ''
    return `${item.countyName}-${item.stationName}气象站（距离该格点 ${item.distanceKm.toFixed(4)}km）`
  })
  const statsStartText = computed(() => (
    statsRange.value[0] ? dayjs(statsRange.value[0]).format('YYYY-MM-DD HH:mm') : ''
  ))
  const statsEndText = computed(() => (
    statsRange.value[1] ? dayjs(statsRange.value[1]).format('YYYY-MM-DD HH:mm') : ''
  ))
  const chartYName = computed(() => (
    selectedElements.value.map((item) => `${item.label}(${item.unit})`).join(' / ') || '气温(℃)'
  ))

  function openAnalysis(clickLng: number, clickLat: number) {
    lng.value = clickLng
    lat.value = clickLat
    // 与源站 d() 一致：每次打开弹窗都回到默认要素「整点气温」，避免上次改动的要素触发额外请求
    selectedKeys.value = ['temperature-0']
    const end = dayjs().startOf('hour')
    statsRange.value = [
      end.subtract(23, 'hour').format('YYYY-MM-DD HH:mm'),
      end.format('YYYY-MM-DD HH:mm'),
    ]
    dialogVisible.value = true
    void loadCurve()
  }

  function closeAnalysis() {
    dialogVisible.value = false
  }

  function setRange(value: string[]) {
    if (value.length < 2) return
    statsRange.value = [value[0], value[1]]
    void loadCurve()
  }

  function setElement(keys: string[]) {
    const previous = new Set(selectedKeys.value)
    const added = keys.filter((key) => !previous.has(key))
    const ownerByGroup = new Map<string, string>()
    keys.forEach((key) => {
      const element = elements.find((item) => item.key === key)
      if (!element) return
      // 新增的要素优先占位（同类别已有选中项被替换），未新增则保留原组内选中项
      if (added.includes(key) || !ownerByGroup.has(element.group)) {
        ownerByGroup.set(element.group, key)
      }
    })
    selectedKeys.value = keys.filter((key) => {
      const element = elements.find((item) => item.key === key)
      return element ? ownerByGroup.get(element.group) === key : false
    })
  }

  function setSwitch(mode: 'site' | 'grid') {
    switchMode.value = mode
    void loadCurve()
  }

  function runStats() {
    void loadCurve()
  }

  /** 格点数据（METEREAL）：逐个时次下载网格，按点击经纬度取最近格点值 */
  async function loadGridElementSeries(
    element: FactorAnalysisElement,
    onUpdate?: (series: FactorAnalysisSeries, station: FactorAnalysisStation | null) => void,
  ): Promise<{
    series: FactorAnalysisSeries
    station: FactorAnalysisStation | null
  } | null> {
    if (!element.gridEle) return null
    const start = dayjs(statsRange.value[0])
    const end = dayjs(statsRange.value[1])
    const timeline = await getGridTimeListCached(
      element,
      start.format('YYYYMMDDHH0000'),
      end.format('YYYYMMDDHH0000'),
    )
    if (!timeline.length) return null

    const points: FactorAnalysisCurvePoint[] = timeline.map((item) => ({
      time: dayjs(item.dateTime).format('HH:mm'),
      fullTime: dayjs(item.dateTime).format('YYYY-MM-DD HH:mm'),
      value: null,
    }))
    const snapshot = (): FactorAnalysisSeries => ({
      key: element.key,
      label: element.label,
      type: element.type,
      unit: element.unit,
      points: points.map((point) => ({ ...point })),
    })
    onUpdate?.(snapshot(), null)

    const tasks = timeline.map((item) => getGridDataCached(item.filePath).catch(() => null))
    tasks.forEach((task, index) => {
      task.then((grid) => {
        if (grid) {
          const value = sampleGridValue(grid, lng.value, lat.value)
          points[index].value = value == null ? null : Number(value.toFixed(element.digits))
        }
        onUpdate?.(snapshot(), null)
      })
    })
    await Promise.all(tasks)
    return { series: snapshot(), station: null }
  }

  async function loadElementSeries(
    element: FactorAnalysisElement,
    onUpdate?: (series: FactorAnalysisSeries, station: FactorAnalysisStation | null) => void,
  ): Promise<{
    series: FactorAnalysisSeries
    station: FactorAnalysisStation | null
  } | null> {
    if (element.source === 'radiation') return loadRadiationElementSeries(element, onUpdate)
    if (switchMode.value === 'grid' && element.gridEle) return loadGridElementSeries(element, onUpdate)
    const start = dayjs(statsRange.value[0])
    const end = dayjs(statsRange.value[1])
    const timeline = await getTimeListCached(
      element,
      start.format('YYYYMMDDHH0000'),
      end.format('YYYYMMDDHH0000'),
    )
    if (!timeline.length) return null

    // 时间轴拿到后立即并发请求所有小时文件；浏览器自身会按同源并发上限排队，
    // 不必等“最新一帧”回来才开始拉其余 23 个文件。
    const rowsTasks = timeline.map((item) => getStationRows(item.filePath).catch(() => [] as StationRow[]))

    // 站点清单每小时文件里都一样：谁先返回就用谁确定最近站，首屏骨架不用等特定文件。
    const firstRows = await Promise.race([
      new Promise<StationRow[]>((resolve) => {
        rowsTasks.forEach((task) => {
          task.then((rows) => {
            if (rows.length) resolve(rows)
          })
        })
      }),
      Promise.all(rowsTasks).then(() => [] as StationRow[]),
    ])
    const nearest = pickNearestStation(firstRows, lng.value, lat.value)
    const nearestStation: FactorAnalysisStation | null = nearest ? {
      stationId: String(nearest.station.stationId ?? ''),
      stationName: String(nearest.station.stationName ?? ''),
      countyName: String(
        nearest.station.cnty
        || inferCounty(Number(nearest.station.longitude), Number(nearest.station.latitude)),
      ),
      lon: Number(nearest.station.longitude),
      lat: Number(nearest.station.latitude),
      distanceKm: nearest.km,
    } : null

    // 时间轴刻度 + 站点定位只要最新一帧就能确定，先把它们渲染出来，
    // 用户点完地图立刻看到图表骨架和站点名，不再干等 24 个文件下载完。
    const points: FactorAnalysisCurvePoint[] = timeline.map((item) => ({
      time: dayjs(item.dateTime).format('HH:mm'),
      fullTime: dayjs(item.dateTime).format('YYYY-MM-DD HH:mm'),
      value: null,
    }))
    const snapshot = (): FactorAnalysisSeries => ({
      key: element.key,
      label: element.label,
      type: element.type,
      unit: element.unit,
      points: points.map((point) => ({ ...point })),
    })
    onUpdate?.(snapshot(), nearestStation)

    // 每个小时文件一返回就填一个点并刷新曲线，边下边画，不再等 24 个文件全部完成才出图。
    rowsTasks.forEach((task, index) => {
      task.then((rows) => {
        if (nearest) {
          const match = rows.find(
            (row) => String(row.stationId) === String(nearest.station.stationId),
          )
          points[index].value = readStationValue(match, element.digits)
        }
        onUpdate?.(snapshot(), nearestStation)
      })
    })
    await Promise.all(rowsTasks)

    return { series: snapshot(), station: nearestStation }
  }

  /** 新能源页辐射站点实况（逐小时）：辐射站与自动站是两套站点，单独定位最近辐射站 */
  async function loadRadiationElementSeries(
    element: FactorAnalysisElement,
    onUpdate?: (series: FactorAnalysisSeries, station: FactorAnalysisStation | null) => void,
  ): Promise<{
    series: FactorAnalysisSeries
    station: FactorAnalysisStation | null
  } | null> {
    const start = dayjs(statsRange.value[0])
    const end = dayjs(statsRange.value[1])
    const timeline = await getRadiationTimeListCached(
      start.format('YYYYMMDDHHmmss'),
      end.format('YYYYMMDDHHmmss'),
    )
    if (!timeline.length) return null

    const rowsTasks = timeline.map((ptime) => getRadiationRowsCached(ptime).catch(() => [] as StaRadiationItem[]))
    const firstRows = await Promise.race([
      new Promise<StaRadiationItem[]>((resolve) => {
        rowsTasks.forEach((task) => {
          task.then((rows) => {
            if (rows.length) resolve(rows)
          })
        })
      }),
      Promise.all(rowsTasks).then(() => [] as StaRadiationItem[]),
    ])
    const nearest = pickNearestRadiationStation(firstRows, lng.value, lat.value)
    const nearestStation: FactorAnalysisStation | null = nearest ? {
      stationId: String(nearest.station.Station_Id_C ?? ''),
      stationName: String(nearest.station.Station_Name ?? ''),
      countyName: inferCounty(Number(nearest.station.Lon), Number(nearest.station.Lat)),
      lon: Number(nearest.station.Lon),
      lat: Number(nearest.station.Lat),
      distanceKm: nearest.km,
    } : null

    const points: FactorAnalysisCurvePoint[] = timeline.map((ptime) => {
      const date = parseCompactTime(ptime)
      return {
        time: date.format('HH:mm'),
        fullTime: date.format('YYYY-MM-DD HH:mm'),
        value: null,
      }
    })
    const snapshot = (): FactorAnalysisSeries => ({
      key: element.key,
      label: element.label,
      type: element.type,
      unit: element.unit,
      points: points.map((point) => ({ ...point })),
    })
    onUpdate?.(snapshot(), nearestStation)

    rowsTasks.forEach((task, index) => {
      task.then((rows) => {
        if (nearest) {
          const match = rows.find(
            (row) => String(row.Station_Id_C) === String(nearest.station.Station_Id_C),
          )
          const raw = match?.V14311
          const value = Number(raw)
          points[index].value = raw != null && raw !== '' && Number.isFinite(value)
            ? Number(value.toFixed(element.digits))
            : null
        }
        onUpdate?.(snapshot(), nearestStation)
      })
    })
    await Promise.all(rowsTasks)
    return { series: snapshot(), station: nearestStation }
  }

  async function loadCurve() {
    const serial = ++requestSerial
    seriesList.value = []
    station.value = null
    if (!statsRange.value[0] || !statsRange.value[1] || !selectedKeys.value.length) return

    loading.value = true
    try {
      const slots: Array<{ series: FactorAnalysisSeries; station: FactorAnalysisStation | null } | null> =
        selectedElements.value.map(() => null)
      const publish = () => {
        if (serial !== requestSerial) return
        seriesList.value = slots
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
          .map((item) => item.series)
        const withStation = slots.find((item) => item && item.station)
        if (withStation?.station) station.value = withStation.station
      }
      const results = await Promise.all(
        selectedElements.value.map((element, index) => loadElementSeries(element, (series, stationInfo) => {
          if (serial !== requestSerial) return
          slots[index] = { series, station: stationInfo }
          // 首帧骨架（时间轴 + 站点名）一到就撤掉遮罩，后续点继续渐进刷新图表
          if (loading.value) loading.value = false
          publish()
        })),
      )
      if (serial !== requestSerial) return
      results.forEach((item, index) => {
        if (item) slots[index] = item
      })
      publish()
    } catch (error) {
      if (serial === requestSerial) {
        console.error('[实况要素分析] 加载曲线失败', error)
        ElMessage.error('实况要素分析数据加载失败')
      }
    } finally {
      if (serial === requestSerial) loading.value = false
    }
  }

  /**
   * 首页空闲时预取默认条件（整点气温 + 最近 24 小时）的时间轴与全部小时站点文件，
   * 用户点地图打开弹窗时直接命中缓存秒开，不再等 24 个文件。
   */
  let prefetchedHour = ''
  let prefetchTask: Promise<void> | null = null
  async function prefetchDefaultAnalysis() {
    const end = dayjs().startOf('hour')
    const hourKey = end.format('YYYYMMDDHH')
    if (prefetchedHour === hourKey || prefetchTask) return
    prefetchedHour = hourKey
    const element = elements.find((item) => item.key === 'temperature-0') || elements[0]
    const startText = end.subtract(23, 'hour').format('YYYYMMDDHH0000')
    const endText = end.format('YYYYMMDDHH0000')
    prefetchTask = (async () => {
      try {
        const timeline = await getTimeListCached(element, startText, endText)
        // 预取并发压到 4，与地图/面板请求共享同源 6 连接时仍给首帧留出通道
        await mapWithConcurrency(timeline, 4, async (item) => {
          try {
            await getStationRows(item.filePath)
          } catch {
            // 预取失败不提示，真正打开弹窗时会重新请求
          }
        })
      } catch {
        prefetchedHour = ''
        prefetchTask = null
      }
    })().finally(() => {
      prefetchTask = null
    })
    await prefetchTask
  }

  return {
    dialogVisible,
    lng,
    lat,
    selectedKeys,
    switchMode,
    loading,
    seriesList,
    station,
    statsRange,
    elements,
    elementGroups,
    selectedElements,
    coordText,
    stationText,
    statsStartText,
    statsEndText,
    chartYName,
    openAnalysis,
    closeAnalysis,
    setRange,
    setElement,
    setSwitch,
    runStats,
    loadCurve,
    prefetchDefaultAnalysis,
  }
})
