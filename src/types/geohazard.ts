/** 地质灾害风险等级：与右侧色标、地图填色一一对应 */
export type HazardRiskLevel = 'red' | 'orange' | 'yellow' | 'green'

/** 风险县：统计面板、列表与地图填色共用同一份数据 */
export interface HazardCountyRisk {
  /** 行政区码，取前 6 位与区县边界匹配 */
  adcode: number
  /** 市县名称，如「安吉县」 */
  name: string
  /** 所属地市，如「湖州市」 */
  city: string
  /** 风险等级 */
  level: HazardRiskLevel
}

/** 地质灾害气象风险预警产品（页面唯一数据源） */
export interface HazardForecastResult {
  /** 预警日期，YYYY-MM-DD */
  date: string
  /** 发布时间，YYYY-MM-DD HH:mm */
  publishTime: string
  /** 有风险的市县，空数组表示当前暂无风险 */
  counties: HazardCountyRisk[]
}

/** 风险等级展示配置 */
export interface HazardLevelMeta {
  /** 等级标识 */
  key: HazardRiskLevel
  /** 中文名，如「红色风险」 */
  label: string
  /** 主色值 */
  color: string
  /** 次级色值，用于渐变与阴影 */
  deepColor: string
}

/** 风险等级展示顺序：红 → 橙 → 黄 → 绿，面板、图例、地图统一按此顺序取配置 */
export const HAZARD_LEVELS: readonly HazardLevelMeta[] = [
  // 红/黄/绿沿用强对流页「风险等级」色标的同源色值，橙色是本页新增的一档
  { key: 'red', label: '红色风险', color: '#fa5151', deepColor: '#c81f28' },
  { key: 'orange', label: '橙色风险', color: '#ff8f1f', deepColor: '#d86412' },
  { key: 'yellow', label: '黄色风险', color: '#ffd859', deepColor: '#c99a00' },
  { key: 'green', label: '绿色风险', color: '#52d195', deepColor: '#128a4a' },
]

/** 按等级取展示配置，未知等级按最低档（绿色）处理，避免地图空白一片 */
export function getHazardLevelMeta(level: string): HazardLevelMeta {
  return HAZARD_LEVELS.find((item) => item.key === level) || HAZARD_LEVELS[HAZARD_LEVELS.length - 1]
}
