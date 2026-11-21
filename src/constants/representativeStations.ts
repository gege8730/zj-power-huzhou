/**
 * 首页地图展示的五个代表站（湖州 / 长兴 / 安吉 / 德清 / 南浔）。
 *
 * 经纬度取自后端自动站实况（DATAHOUSE 要素文件）里按 stationId 精确匹配到的真实值，
 * 不是按行政区中心点估算的，改这里之前请先用 /hz/api/getDataFile 复核。
 *
 * 注意：湖州 K5454 与南浔 K5004 是非国家站（stationId 不以 58 开头），
 * 自动站图层的 isNationStation 过滤会把它们丢掉，所以这两个 ID 需要额外放行。
 */
export interface RepresentativeStation {
  /** 展示名 */
  name: string
  /** 站点编号 */
  stationId: string
  /** 经度 */
  lon: number
  /** 纬度 */
  lat: number
}

export const REPRESENTATIVE_STATIONS: RepresentativeStation[] = [
  { name: '湖州', stationId: 'K5454', lon: 120.048, lat: 30.865 },
  { name: '长兴', stationId: '58443', lon: 119.9, lat: 31.017 },
  { name: '安吉', stationId: '58446', lon: 119.707, lat: 30.631 },
  { name: '德清', stationId: '58454', lon: 119.984, lat: 30.525 },
  { name: '南浔', stationId: 'K5004', lon: 120.42, lat: 30.853 },
]

/** 代表站编号集合，供自动站图层放行与去重使用 */
export const REPRESENTATIVE_STATION_IDS = new Set(
  REPRESENTATIVE_STATIONS.map((station) => station.stationId),
)

/** stationId → 展示名；后端返回的站名（湖州城市 / 金象湖公园）不适合直接给用户看 */
export const REPRESENTATIVE_STATION_NAMES: Record<string, string> = Object.fromEntries(
  REPRESENTATIVE_STATIONS.map((station) => [station.stationId, station.name]),
)
