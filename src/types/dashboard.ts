export interface WeatherFactorGroup {
  name: string
  options: string[]
}

export interface ForecastDay {
  week: string
  date: string
  weather: string
  icon: string
  high: number
  low: number
  wind: string
  level: string
}

export interface WarningCell {
  risk: '低风险' | '中风险' | '高风险' | '0' | '1' | '2'
}

export interface WarningHour {
  time: string  // 如 "14:00"
  risk: '0' | '1' | '2'  // 0=低风险, 1=中风险, 2=高风险
}
export interface WarningRow {
  observeTime: string,
  warning:WarningRow[]
}
export interface WarningRow {
  town: string
  hours: WarningHour[]  // 第一个为 realtime（当前实况），其余为未来小时
}

export interface SimilarDay {
  date: string
  percent: number
  high: number
  low: number
  rain: number
}

export interface MaterialFile {
  title: string
  updateTime: string
  pdfUrl?: string
  filePath?: string
  category?: string
  type?: string
}

export interface LayerGroup {
  title: string
  switchable: boolean
  enabled: boolean
  items: Array<{ name: string; checked: boolean }>
}

export interface WarningSummaryTab {
  key: string
  name: string
  count: number
}

export interface WarningAreaGroup {
  city: string
  counties: string[]
  /** 该地市命中的预警条数，悬浮汇总里跟在市名后展示 */
  count?: number
}

export interface WarningSummaryRow {
  name: string
  count: number
  /** 实时预警接口返回的图标地址；缺省时用本地兜底图标 */
  icon?: string
  /** 该行预警影响的市/区县汇总（带条数），用于悬浮展示 */
  areas?: WarningAreaGroup[]
}

export interface WarningSummary {
  tabs: WarningSummaryTab[]
  /** 全部预警下的灾种汇总 */
  rows: WarningSummaryRow[]
  /** 按影响程度分组的灾种汇总：点红/橙/黄/蓝 tab 时列表切到该级别下的灾种 */
  severityRows?: Record<string, WarningSummaryRow[]>
}

/** 「湖州气象预警」面板的 tab（红色/橙色/黄色/蓝色预警） */
export type WarningTab = WarningSummaryTab

export interface DashboardMock {
  time: string
  date: string
  week: string
  helpText: string
  title: string
  mapTitle: string
  mapSubtitle: string
  queryPlaceholder: string
  weatherFactors: WeatherFactorGroup[]
  forecastText: string
  /** 短临预报（未来 3 小时），与 forecastText 分栏展示 */
  shortForecast?: string
  forecastDays: any[]
  toolbar: string[]
  activeToolbar: string
  layerGroups: LayerGroup[]
  warning: WarningRow
  similarDays: SimilarDay[]
  materialTabs: string[]
  materialFiles: MaterialFile[]
  /** 右侧「重要气象信息」面板正文 */
  importantInfoText?: string
  /** 右侧「湖州气象预警」面板的 tab 与分类计数 */
  warningSummary?: WarningSummary
  timeline: Array<{ dateTime: string; filePath: string }>
}
