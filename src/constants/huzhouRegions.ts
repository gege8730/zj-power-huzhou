/**
 * 湖州地区选择：全市 + 5 个区县。
 *
 * 新能源页与地质灾害页共用同一套选项与文案，保证两个页面的「地区选择」完全一致；
 * 南太湖新区（330509）在地图上并入吴兴区，所以这里不单列。
 */
export const HUZHOU_REGION_OPTIONS = [
  { key: 'huzhou', name: '湖州', countyName: '' },
  { key: 'changxing', name: '长兴', countyName: '长兴县' },
  { key: 'anji', name: '安吉', countyName: '安吉县' },
  { key: 'wuxing', name: '吴兴', countyName: '吴兴区' },
  { key: 'nanxun', name: '南浔', countyName: '南浔区' },
  { key: 'deqing', name: '德清', countyName: '德清县' },
] as const

export type HuzhouRegionKey = (typeof HUZHOU_REGION_OPTIONS)[number]['key']

/** 湖州行政区码前缀 */
export const HUZHOU_ADCODE_PREFIX = '3305'

/** 湖州外接框（略放宽），用于把外部数据按经纬度筛到湖州范围 */
export const HUZHOU_BBOX = { west: 118.9, east: 120.6, south: 30.1, north: 31.4 }

/** 经纬度是否落在湖州外接框内 */
export const isInHuzhouLonLat = (lon: number, lat: number) =>
  lon >= HUZHOU_BBOX.west
  && lon <= HUZHOU_BBOX.east
  && lat >= HUZHOU_BBOX.south
  && lat <= HUZHOU_BBOX.north
