import { defineStore } from 'pinia'
import { ref, computed, markRaw } from 'vue'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { ElMessage } from 'element-plus'
import { getDataFile, seBiaoByCategory } from '@/api/weather'
import {
  RADAR_FORECAST_PROD_CODE,
  RADAR_IMAGE_DATATYPE,
  downloadGrbGridFile,
  downloadRadarFile,
  downloadRadarForecastFile,
  downloadScmocGridFile,
  getConvectionAlarmList,
  getConvectionAlarmPtimeList,
  getConvectionAlarmValidTimeList,
  getConvectionLiveAlarmList,
  getConvectionLivePtimeList,
  getGrbGridFileList,
  getRadarForecastFileList,
  getRadarImgList,
  getScmocGridFileList,
} from '@/api/convection'
import type {
  ConvectionAlarmEle,
  GrbGridFile,
  RadarForecastFile,
  RadarImageItem,
  ScmocGridFile,
} from '@/api/convection'
import { parseScmocPngData, SCMOC_PNG_MISSING_VALUE } from '@/utils/scmocPng'
import type { ScmocPngMeta } from '@/utils/scmocPng'
import { cropGridToExtent, downsampleGridForRender, GRID_RENDER_MAX_POINTS } from '@/utils/gridDownsample'
import { downloadScmocCloudFile, getScmocCloudFileList } from '@/api/newEnergy'
import type { NafpGridFile } from '@/api/newEnergy'
import { CLOUD_STOPS } from '@/components/newenergy/newEnergyShared'

/** 要素类型 */
export type FactorType = 'temperature' | 'precipitation' | 'wind' | 'visibility' | 'humidity' | 'cloud' | 'radiation' | 'convection'

/** 产品模式 */
export type ProductMode = 'live' | 'forecast'

/** 页面场景：常规气象要素 / 强对流专题 */
export type DashboardScene = 'home' | 'convection'

/** 要素配置 */
export interface FactorConfig {
  /** 要素类型 */
  type: FactorType
  /** 要素名称 */
  name: string
  /** 要素选项 */
  options: string[]
  /** 对应的网格选项标识（用于生成数据URL） */
  ele: string[]
  /** 对应的自动站选项标识，自动站与网格接口 ele 不完全一致 */
  stationEle: string[]
  /** 要素选项对应的时间颗粒度 */
  eleDuration: string[]
  /** 数据文件路径模板，如 '/sample/{factor}_{time}.json' */
  dataUrlTemplate?: string
  /** 强对流 SCMOC 产品编码；有值时使用预生成 PNG 产品图 */
  scmocProdCode?: string[]
  /** 强对流 GRB_BJT_PLUS 实况网格产品编码（RAIN 暴雨 / WIND 大风） */
  grbProdCode?: string[]
}

/** 色标项 */
export interface LegendColorStop {
  value: number
  color: string
}

/** 首页云量预报使用的 SCMOC 总云产品（逐小时，单位：成） */
const HOME_CLOUD_PROD_CODE = 'SCMOC-ECT01'
/** 解析后网格数值缩放：SCMOC 总云接口给百分数，除以 10 换成「成」 */
const HOME_CLOUD_VALUE_SCALE = 0.1

/** 色标接口返回的单项配置 */
export interface SebiaoConfigItem {
  alias?: string[]
  unit?: string
  stops?: LegendColorStop[]
  [key: string]: any
}

/** 当前地图和图例统一使用的色标配置 */
export interface MapColorConfig {
  fieldName: string
  unit?: string
  alias?: string[]
  stops: LegendColorStop[]
}

/** 时间轴数据 */
export interface TimelineData {
  /** 时间标签列表 */
  labels: Array<{ dateTime: string; filePath: string }>
  /** 当前选中的时间索引 */
  currentIndex: number
  /** 当前选中的时间 */
  currentLabel: { dateTime: string; filePath: string }
}

export type ConvectionRiskLevel = 0 | 1 | 2
export type ConvectionRiskType = 'composite' | 'rain' | 'wind'
const CONVECTION_RISK_TYPES: ConvectionRiskType[] = ['composite', 'rain', 'wind']
/** 与 CONVECTION_RISK_TYPES 一一对应：综合 / 暴雨 / 大风 的强对流告警要素编码 */
const CONVECTION_ALARM_ELES: ConvectionAlarmEle[] = ['CONV-RISK-LEV', 'RAT-LEV', 'SMG-LEV']
/** 强对流告警预报时间轴最多展示的时效帧数 */
const CONVECTION_ALARM_MAX_FRAMES = 24
/** 强对流告警（实况）时间轴最多展示的实况帧数与回看时长（0-2h） */
const CONVECTION_LIVE_MAX_FRAMES = 12
const CONVECTION_LIVE_WINDOW_MINUTES = 110

export interface ShortTermWarningHour {
  time?: string
  risk?: string | number
}

export interface ShortTermWarningTown {
  town?: string
  name?: string
  risk?: string | number
  level?: string | number
  hours?: ShortTermWarningHour[]
  [key: string]: any
}

export interface ShortTermWarningData {
  observeTime?: string
  time?: string
  warning?: ShortTermWarningTown[]
  [key: string]: any
}

export interface ConvectionRenderData {
  observeTime: string
  timeline: Array<{ dateTime: string; filePath: string }>
  frames: Record<string, Record<string, ConvectionRiskLevel>>
  /** 每个时次地图实际可见面的最高风险等级，供时间轴色条与地图填色保持一致 */
  riskColors?: Record<string, ConvectionRiskLevel>
}

/** 强对流告警（预报）三接口的聚合结果 */
export interface ConvectionAlarmSource {
  /** 要素编码：综合 / 暴雨 / 大风 */
  ele: ConvectionAlarmEle
  /** 起报时间 yyyyMMddHHmmss */
  ptime: string
  /** 该起报时间下的有效时效（单位分钟，升序） */
  validTimes: number[]
  /** 时效帧键 → 地区键 → 风险等级 */
  frames: Record<string, Record<string, ConvectionRiskLevel>>
}

/** 强对流告警（实况）两个接口的聚合结果 */
export interface ConvectionLiveAlarmSource {
  /** 要素编码：综合 / 暴雨 / 大风 */
  ele: ConvectionAlarmEle
  /** 最新的实况时间 yyyyMMddHHmmss */
  ptime: string
  /** 参与渲染的实况时间（升序），与 frames 的键一一对应 */
  ptimes: string[]
  /** 实况时间 → 地区键 → 风险等级 */
  frames: Record<string, Record<string, ConvectionRiskLevel>>
}

export interface ConvectionProductFile {
  blob: Blob
  filePath: string
  ptime: string
  validTime: number
}

/** 实时雷达单帧（强对流「雷达 → 实况」） */
export interface ConvectionRadarFrame {
  /** 北京时 yyyyMMddHHmmss，作为时间轴 filePath 与后续取图的键 */
  ptime: string
  /** 服务端返回的 UTC 原始时间（yyyyMMddHHmmssZ），便于排查 */
  fileTime: string
  /** 取图用的纯文件名 */
  fileName: string
}

/** 雷达外推单帧（强对流「雷达 → 雷达外推」） */
export interface ConvectionRadarForecastFrame {
  /** 时间轴键 / 取图时的 ptime（北京时 yyyyMMddHHmmss） */
  ptime: string
  /** 服务端给的文件路径，取图时把 "/" 换成 "@" */
  filePath: string
  /** 预报时效（分钟），Cref 间隔 6 分钟 */
  validTime: number
}

/** 地图渲染数据 */
export interface MapRenderData {
  /** 网格数据 */
  gridData: any | null
  convectionData: ConvectionRenderData | null
  /** 雷达实况当前帧图片地址（blob URL），由地图层按 extent 贴图 */
  radarImageUrl: string | null
  /** 边界数据 */
  boundaryData: any | null
  /** 颜色配置 */
  colorConfig: MapColorConfig | null
  /** 是否加载中 */
  loading: boolean
  /** 最后更新时间 */
  lastUpdateTime: string | null
  /** 错误信息 */
  error: string | null
}

/** 刷新状态 */
export interface RefreshState {
  /** 是否正在刷新 */
  isRefreshing: boolean
  /** 自动刷新间隔（毫秒），0表示不自动刷新 */
  autoRefreshInterval: number
  /** 上次刷新时间 */
  lastRefreshTime: string | null
  /** 刷新次数 */
  refreshCount: number
}

const LIVE_FACTORS: FactorConfig[] = [
  { type: 'temperature', name: '气温', options: ['整点', '日最高', '日最低'], ele: ['10MIN_T', 'TH24', 'TL24'], stationEle: ['T1', 'TH24', 'TL24_'], eleDuration: ['H', 'D', 'D'], dataUrlTemplate: '/sample/temp_{option}_{time}.json' },
  { type: 'precipitation', name: '降水', options: ['1h', '3h', '6h', '12h', '24h'], ele: ['R', 'R3', 'R6', 'R12', 'R24'], stationEle: ['R1', 'R3', 'R6', 'R12', 'R24'], eleDuration: ['H', 'H', 'H', 'H', 'H'], dataUrlTemplate: '/sample/rain_{option}_{time}.json' },
  { type: 'wind', name: '风', options: ['极大风',  '12h极大风'], ele: ['EXMAXWINDV', 'FEXMAX24'], stationEle: ['WSIM1',  ''], eleDuration: ['H', 'H'], dataUrlTemplate: '/sample/wind_{option}_{time}.json' },
  { type: 'visibility', name: '能见度', options: ['整点', '日最小'], ele: ['VIS', 'VIS24'], stationEle: ['VIS1', 'VIS24'], eleDuration: ['H', 'D'], dataUrlTemplate: '/sample/vis_{option}_{time}.json' },
  { type: 'humidity', name: '相对湿度', options: ['整点',], ele: ['10MIN_RELH',], stationEle: ['RH1'], eleDuration: ['H'], dataUrlTemplate: '/sample/rh_{option}_{time}.json' },
  { type: 'radiation', name: '辐射', options: ['逐15分钟'], ele: ['OSS_RADIATION'], stationEle: [''], eleDuration: ['15MIN'], dataUrlTemplate: '/sample/radiation_{time}.json' },
  // { type: 'convection', name: '强对流', options: ['综合', '暴雨', '雷电', '大风'], ele: ['CONVECTION', 'CONVECTION', 'CONVECTION', 'CONVECTION'], stationEle: ['', '', '', ''], eleDuration: ['10MIN', '10MIN', '10MIN', '10MIN'], dataUrlTemplate: '/sample/convection_{option}_{time}.json' },
]

const FORECAST_FACTORS: FactorConfig[] = [
  { type: 'temperature', name: '气温', options: ['整点', '日最高', '日最低'], ele: ['T', 'TMax24', 'TMin24'], stationEle: ['', '', ''], eleDuration: ['H', 'D', 'D'], dataUrlTemplate: '/sample/temp_{option}_{time}.json' },
  { type: 'precipitation', name: '降水', options: ['1h', '3h', '6h', '12h', '24h'], ele: ['Pr01', 'Pr03', 'Pr06', 'Pr12', 'Pr24'], stationEle: ['', '', '', '', ''], eleDuration: ['H', '3H', '6H', '12H', '24H'], dataUrlTemplate: '/sample/rain_{option}_{time}.json' },
  { type: 'wind', name: '风', options: ['极大风'], ele: ['WindEx'], stationEle: [''], eleDuration: ['H'], dataUrlTemplate: '/sample/wind_{option}_{time}.json' },
  { type: 'visibility', name: '能见度', options: ['3h'], ele: ['Vis3'], stationEle: [''], eleDuration: ['3H'], dataUrlTemplate: '/sample/vis_{option}_{time}.json' },
  { type: 'humidity', name: '相对湿度', options: ['1h'], ele: ['Rh'], stationEle: [''], eleDuration: ['H'], dataUrlTemplate: '/sample/rh_{option}_{time}.json' },
  { type: 'cloud', name: '云量', options: ['逐小时'], ele: ['OSS_CLOUD'], stationEle: [''], eleDuration: ['H'], dataUrlTemplate: '/sample/cloud_{time}.json' },
]

/**
 * 强对流专题要素清单。
 * 「风险」的综合/暴雨/大风共用短临告警接口，暴雨、大风暂为 mock，其余产品的 ele 留空，
 * 由 DashboardView 统一提示“该产品开发中”。
 * 「要素预报」使用 SCMOC 72 小时产品（3 小时间隔），前端截取当前时刻之后的 24 小时时效，
 * 取值与确定性预报复用同一套编码：-1 = 不出现，正数（暴雨 63 / 大风 61）= 出现。
 */
const CONVECTION_FACTORS: FactorConfig[] = [
  { type: 'convection', name: '风险', options: ['综合', '暴雨', '大风'], ele: ['STRONGCONV_COMPOSITE', 'STRONGCONV_RAIN', 'STRONGCONV_WIND'], stationEle: ['', '', ''], eleDuration: ['10MIN', '10MIN', '10MIN'] },
  { type: 'precipitation', name: '暴雨', options: ['实况', '要素预报', '概率预报', '确定性预报'], ele: ['R', 'Pr01', '', ''], stationEle: ['R1', '', '', ''], eleDuration: ['H', 'H', 'H', 'H'], scmocProdCode: ['', 'SCMOC-RAT', 'SCMOC-RAT-PRO', 'SCMOC-RAT-VAL'], grbProdCode: ['RAIN', '', '', ''] },
  { type: 'wind', name: '大风', options: ['实况', '要素预报', '概率预报', '确定性预报'], ele: ['EXMAXWINDV', 'WindEx', '', ''], stationEle: ['WSIM1', '', '', ''], eleDuration: ['H', 'H', 'H', 'H'], scmocProdCode: ['', 'SCMOC-SMG', 'SCMOC-SMG-PRO', 'SCMOC-SMG-VAL'], grbProdCode: ['WIND', '', '', ''] },
  { type: 'convection', name: '雷达', options: ['实况', '雷达外推'], ele: ['', ''], stationEle: ['', ''], eleDuration: ['H', 'H'] },
  { type: 'convection', name: '雷电', options: ['实况', '概率预报', '确定性预报'], ele: ['', '', ''], stationEle: ['', '', ''], eleDuration: ['10MIN', 'H', 'H'], scmocProdCode: ['', 'SCMOC-SSM-PRO', 'SCMOC-SSM-VAL'] },
  { type: 'convection', name: '冰雹', options: ['概率预报', '确定性预报'], ele: ['', ''], stationEle: ['', ''], eleDuration: ['H', 'H'], scmocProdCode: ['SCMOC-HAIL-PRO', 'SCMOC-HAIL-VAL'] },
]

const SCMOC_PROBABILITY_COLOR_CONFIG: MapColorConfig = {
  unit: '%',
  fieldName: 'value',
  stops: [
    { value: 0, color: '#58780c' },
    { value: 10, color: '#a4bf2e' },
    { value: 30, color: '#ffe64d' },
    { value: 50, color: '#ff9d27' },
    { value: 70, color: '#ef4d34' },
    { value: 90, color: '#b41b66' },
  ],
}

/**
 * 要素预报里改为套用实况分级色标的产品：暴雨 SCMOC-RAT、大风 SCMOC-SMG。
 *
 * 这两个产品的格点值不是连续物理量：实测出现处恒为常量（暴雨 63、大风 61）、
 * 其余为 -1（不出现），属于「是否达到阈值」的分类编码。为与实况观感一致，
 * 这里不再用本地两色配置，而是直接复用 seBiaoByCategory 的实况分级色标：
 * 出现处的 63 / 61 会自然落到分级色标最高档，-1 落到最低档，图例呈现 mm / m·s⁻¹ 刻度。
 */
const SCMOC_GRADED_PROD_CODES = new Set(['SCMOC-RAT', 'SCMOC-SMG'])

/** 分级色标产品编码 → 色标接口的 category / alias */
const SCMOC_GRADED_SEBIAO_TARGET: Record<string, { category: string; ele: string }> = {
  'SCMOC-RAT': { category: 'precipitation', ele: 'R' },
  'SCMOC-SMG': { category: 'wind', ele: 'EXMAXWINDV' },
}

/** 「不出现」底色，与实况色标的最低档保持一致（不落雨/不刮风处留白） */
const SCMOC_ABSENT_COLOR = '#f5f5f5'

/** 「出现」默认色：雷电、冰雹等未单独配色的分类产品沿用 */
const SCMOC_OCCUR_COLOR_DEFAULT = '#e32400'

/**
 * 雷达外推（Cref 组合反射率）反射率色阶，单位 dBZ。
 *
 * 与中央气象台雷达回波图的常用配色一致：弱回波偏冷色（蓝/青/绿），
 * 强回波偏暖色（黄/橙/红），超强回波进入紫/品红。
 * 低于首档（5 dBZ，基本无回波）与缺测值都会被 gridfield 判为超出
 * 色标范围（uMinMax）而渲染为透明，不会出现“整片底色”。
 */
const RADAR_FORECAST_COLOR_STOPS: LegendColorStop[] = [
  { value: 5, color: '#01a0f6' },
  { value: 10, color: '#00ecef' },
  { value: 15, color: '#01ff60' },
  { value: 20, color: '#019c00' },
  { value: 25, color: '#019000' },
  { value: 30, color: '#fdff00' },
  { value: 35, color: '#ffdf00' },
  { value: 40, color: '#ff9f00' },
  { value: 45, color: '#ff6f00' },
  { value: 50, color: '#ff0000' },
  { value: 55, color: '#c70000' },
  { value: 60, color: '#b000b0' },
  { value: 65, color: '#ff00ff' },
]

/** 雷达外推的色标配置（每次返回新对象，避免常量被响应式代理改写） */
function getRadarForecastColorConfig(): MapColorConfig {
  return {
    unit: 'dBZ',
    fieldName: 'value',
    stops: RADAR_FORECAST_COLOR_STOPS.map((stop) => ({ ...stop })),
  }
}

/** 低于首档（基本无回波）的格点按缺测处理：填色本就是透明，标注也不会再铺满 0 */
const RADAR_FORECAST_LABEL_MIN_VALUE = RADAR_FORECAST_COLOR_STOPS[0].value

/** 把无回波格点改成缺测值，供格点数值标注只落在真正有回波的地方 */
function maskRadarForecastEchoValues(values: Float32Array) {
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value) || value < RADAR_FORECAST_LABEL_MIN_VALUE) {
      values[index] = SCMOC_PNG_MISSING_VALUE
    }
  }
  return values
}

/**
 * 雷电实况时间轴的窗口（小时）：固定为当前整点往前的 24 个逐小时刻度。
 *
 * 注意这里不按接口返回的时次建轴：雷电时次接口只返回「真正发生过雷电」的时次，
 * 干燥季节最近 24 小时内可能一条都没有，按接口建轴会让整条时间轴变空。
 * 固定刻度下，有落点的帧正常渲染，没有落点的帧地图留空即可。
 */
const LIGHTNING_LIVE_WINDOW_HOURS = 24

/**
 * 当前时次没有网格时向前/向后回溯找有数据的时次的最大尝试次数。
 * 日最高/日最小这类按天生成的产品，最新一天的文件经常还没出，需要回退到前一天。
 */
const NEAREST_FRAME_LOOKUP_LIMIT = 8

/** ptime（yyyyMMddHHmmss）转时间轴标签，filePath 保留原始 ptime 作为落点查询的键 */
function toLightningTimelineLabel(ptime: string) {
  const time = dayjs(
    `${ptime.slice(0, 4)}-${ptime.slice(4, 6)}-${ptime.slice(6, 8)} `
    + `${ptime.slice(8, 10)}:${ptime.slice(10, 12)}:${ptime.slice(12, 14)}`,
  )
  return { dateTime: time.isValid() ? time.format('YYYY-MM-DD HH:mm:ss') : '', filePath: ptime }
}

/**
 * 雷达文件名里的 FileTime 是 UTC（形如 20261113011200Z），换成北京时并格式化为
 * 时间轴用的 ptime（yyyyMMddHHmmss）。末位 Z 会被忽略，只是标记时区。
 */
function radarUtcToBeijingPtime(fileTime: string): string {
  const digits = String(fileTime ?? '').replace(/\D/g, '').slice(0, 14)
  if (digits.length !== 14) return ''
  const utc = dayjs(
    `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)} `
    + `${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}`,
  )
  if (!utc.isValid()) return ''
  // 服务端给的是 UTC，这里统一按 +8 小时换算成北京时
  return utc.add(8, 'hour').format('YYYYMMDDHHmmss')
}

export const useMapStore = defineStore('map', () => {
  // ==================== 要素状态 ====================
  /** 当前页面场景 */
  const scene = ref<DashboardScene>('home')

  /** 产品模式：实况 / 预报 */
  const productMode = ref<ProductMode>('live')

  /** 要素配置列表：强对流场景使用专题清单，常规场景按实况/预报切换 */
  const factors = computed<FactorConfig[]>(() => scene.value === 'convection'
    ? CONVECTION_FACTORS
    : productMode.value === 'forecast' ? FORECAST_FACTORS : LIVE_FACTORS)

  /** 当前选中的主要素类型 */
  const currentFactorType = ref<FactorType>('temperature')

  /** 当前选中索引（如 '0-0' 表示第1个要素的第1个选项） */
  const currentSelection = ref('0-0')

  /** 当前强对流 SCMOC 产品编码 */
  const currentScmocProdCode = computed(
    () => currentFactor.value.scmocProdCode?.[currentOptionIndex.value] || '',
  )

  /** 当前强对流 GRB_BJT_PLUS 实况网格产品编码（RAIN / WIND） */
  const currentGrbProdCode = computed(
    () => currentFactor.value.grbProdCode?.[currentOptionIndex.value] || '',
  )

  /** 强对流专题使用 SCMOC 预生成 PNG 产品的要素（前端解析成格点后渲染） */
  const isConvectionImageProduct = computed(
    () => scene.value === 'convection' && Boolean(currentScmocProdCode.value),
  )

  /**
   * 首页「云量 · 逐小时」：旧 OSS_CLOUD 通用接口为空，改走新能源页签名产品
   * SCMOC-ECT01（总云量）真实数据，解析 PNG 后按「成」渲染。
   */
  const isHomeCloudProduct = computed(
    () => scene.value !== 'convection'
      && productMode.value === 'forecast'
      && currentFactor.value.type === 'cloud',
  )

  /** 强对流专题使用 GRB_BJT_PLUS 实况灰度图产品的要素（暴雨/大风 实况） */
  const isConvectionGrbProduct = computed(
    () => scene.value === 'convection' && Boolean(currentGrbProdCode.value),
  )

  /**
   * 套用实况分级色标的要素预报产品（暴雨 SCMOC-RAT / 大风 SCMOC-SMG）。
   * 这两个产品同样是分类编码，但用户要求色标与实况保持一致，
   * 因此不按「出现 / 不出现」两档渲染，而是复用实况的分级色标与图例。
   */
  const isConvectionGradedProduct = computed(
    () => isConvectionImageProduct.value && SCMOC_GRADED_PROD_CODES.has(currentScmocProdCode.value),
  )

  /** SCMOC 分类产品（雷电 / 冰雹 等确定性预报）使用“出现 / 不出现”编码 */
  const isConvectionCategoricalProduct = computed(
    () => isConvectionImageProduct.value
      && !currentScmocProdCode.value.endsWith('-PRO')
      && !isConvectionGradedProduct.value,
  )

  /** 强对流专题里复用常规网格产品的要素 */
  const isConvectionGridFactor = computed(
    () => scene.value === 'convection'
      && !isConvectionImageProduct.value
      && !isConvectionGrbProduct.value
      && currentFactor.value.type !== 'convection',
  )

  /** 雷电实况：按雷电时次列表构建时间轴，逐帧叠加地闪 / 云闪落点，不走网格/产品图 */
  const isConvectionLightningLive = computed(
    () => scene.value === 'convection'
      && currentFactor.value.name === '雷电'
      && currentOptionIndex.value === 0,
  )

  /** 雷达实况：逐帧把服务端返回的 4000×4000 透明 PNG 按固定经纬度范围贴到地图上 */
  const isConvectionRadarLive = computed(
    () => scene.value === 'convection'
      && currentFactor.value.name === '雷达'
      && currentOptionIndex.value === 0,
  )

  /** 雷达外推：服务端返回灰度 PNG，前端解析成格点后按 dBZ 色阶填色 */
  const isConvectionRadarForecast = computed(
    () => scene.value === 'convection'
      && currentFactor.value.name === '雷达'
      && currentOptionIndex.value === 1,
  )

  /** 强对流风险视图：使用短临告警帧而不是网格数据 */
  const isConvectionRiskView = computed(
    () => scene.value === 'convection'
      && !isConvectionImageProduct.value
      && !isConvectionGrbProduct.value
      && !isConvectionLightningLive.value
      && !isConvectionRadarLive.value
      && !isConvectionRadarForecast.value
      && currentFactor.value.type === 'convection',
  )

  /** 强对流「风险」栏：底部提供 0-2h（实况）/ 0-24h（预报）两个标签 */
  const isConvectionRiskFactor = computed(
    () => scene.value === 'convection' && currentFactor.value.name === '风险',
  )

  /** 强对流里的要素/概率/确定性预报选项：底部标签显示“预报”，时间轴从第一档开始 */
  const isConvectionForecastOption = computed(
    () => isConvectionImageProduct.value,
  )

  /** 是否预报模式（强对流专题里的网格要素按实况处理，预报类产品走 SCMOC 产品时间轴） */
  const isForecastMode = computed(
    () => productMode.value === 'forecast' && !isConvectionGridFactor.value,
  )

  /** 当前选中要素配置 */
  const currentFactor = computed(() => {
    const [factorIndex] = currentSelection.value.split('-').map(Number)
    return factors.value[factorIndex] || factors.value[0]
  })

  /** 当前选中选项索引（数组下标） */
  const currentOptionIndex = computed(() => {
    const [, optionIndex] = currentSelection.value.split('-').map(Number)
    return Number.isFinite(optionIndex) ? optionIndex : 0
  })

  /** 当前选中的选项文本 */
  const currentOption = computed(() => {
    const factor = currentFactor.value
    return factor.options[currentOptionIndex.value] || factor.options[0]
  })

  const isConvectionMode = computed(() => scene.value === 'convection')

  // ==================== 时间轴状态 ====================
  /** 时间轴请求参数 */
  const baseTime = ref(dayjs())
  const timelineParams = computed(() => {
    const ele = currentFactor.value.ele[currentOptionIndex.value] || ''
    const duration = currentFactor.value.eleDuration[currentOptionIndex.value] || 'H'

    if (isForecastMode.value) {
      const timeRange = getForecastTimeRange(baseTime.value, duration)
      return {
        ncType: 'RULER',
        ele,
        startTime: timeRange.startTime,
        endTime: timeRange.endTime,
      }
    }

    const startTime = () => {
      if (duration == 'H') return baseTime.value.subtract(24, 'hour').format('YYYYMMDDHH0000')
      else if (duration == 'D') return baseTime.value.subtract(30, 'day').format('YYYYMMDDHH0000')
      else if (duration == '15MIN') return baseTime.value.subtract(6, 'hour').format('YYYYMMDDHHmm00')
      else if (duration == '10MIN') return baseTime.value.subtract(2, 'hour').format('YYYYMMDDHHmm00')
      else return baseTime.value.subtract(24, 'hour').format('YYYYMMDDHH0000')
    }
    const endTime = () => {
      if (duration == 'H') return baseTime.value.format('YYYYMMDDHH0000')
      else if (duration == 'D') return baseTime.value.format('YYYYMMDDHH0000')
      else if (duration == '15MIN') return baseTime.value.format('YYYYMMDDHHmm00')
      else if (duration == '10MIN') return baseTime.value.format('YYYYMMDDHHmm00')
      else return baseTime.value.format('YYYYMMDDHH00')
    }
    const params_startTime = startTime()
    const params_endTime = endTime()
    return {
      "ncType": "METEREAL",
      "ele": ele,
      "startTime":params_startTime,
      "endTime": params_endTime
    }
  })

  /** 自动站时间轴请求参数：自动站 ncType 固定 DATAHOUSE，ele 与网格接口分开维护 */
  const stationTimelineParams = computed(() => ({
    ...timelineParams.value,
    ncType: 'DATAHOUSE',
    ele: isForecastMode.value ? '' : (currentFactor.value.stationEle[currentOptionIndex.value] || ''),
  }))
  /** 时间轴数据 */
  const timeline = ref<TimelineData>({
    labels: [],
    currentIndex: 0,
    currentLabel: { dateTime: '', filePath: '' },
  })
  // ==================== 地图数据状态 ====================
  /** 强对流原始短临告警数据，用于在实况/预报之间重建时间轴 */
  const convectionSource = ref<ShortTermWarningData | null>(null)
  /** 强对流告警（预报）三接口的拉取结果：起报时间 → 时效 → 各时效的告警地区 */
  const convectionAlarmSource = ref<ConvectionAlarmSource | null>(null)
  /** 强对流告警（实况）两接口的拉取结果：实况时间 → 告警地区 */
  const convectionLiveAlarmSource = ref<ConvectionLiveAlarmSource | null>(null)
  const convectionProductFiles = ref<Record<string, ScmocGridFile>>({})
  const convectionProductImageCache = ref<Record<string, Blob>>({})
  /** GRB_BJT_PLUS 实况（暴雨/大风）产品文件与时间轴数据 */
  const grbProductFiles = ref<Record<string, GrbGridFile>>({})
  const grbProductImageCache = ref<Record<string, Blob>>({})
  /** 雷达实况帧（北京时 ptime → 取图用的文件名） */
  const radarFrames = ref<Record<string, ConvectionRadarFrame>>({})
  /** 雷达 PNG 的 blob 缓存，避免来回切帧时重复下载 400KB 的图 */
  const radarImageCache = ref<Record<string, Blob>>({})
  /** 雷达外推帧（ptime → 文件路径） */
  const radarForecastFrames = ref<Record<string, ConvectionRadarForecastFrame>>({})
  /** 雷达外推灰度图缓存，避免逐帧切换时重复下载 */
  const radarForecastImageCache = ref<Record<string, Blob>>({})
  /** 离开强对流页面时暂存的视图状态（选中的要素-选项、实况/预报模式），回来时恢复 */
  const convectionViewSnapshot = ref<{ selection: string; productMode: ProductMode } | null>(null)

  /** 地图渲染数据 */
  const mapRenderData = ref<MapRenderData>({
    gridData: null,
    convectionData: null,
    radarImageUrl: null,
    boundaryData: null,
    colorConfig: null,
    loading: false,
    lastUpdateTime: null,
    error: null,
  })
  // 地图标题
  const maptitle = computed (() => {
    if (isConvectionRiskView.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime || mapRenderData.value.convectionData?.observeTime)
      const riskName = currentOption.value === '综合' ? '强对流' : `强对流${currentOption.value}`
      if (isForecastMode.value) {
        return time.isValid() ? `${time.format('YYYY年MM月DD日HH时')} ${riskName}风险预报图` : `${riskName}风险预报图`
      }
      return time.isValid() ? `${time.format('YYYY年MM月DD日HH时mm分')} ${riskName}风险图` : `${riskName}风险图`
    }
    if (isConvectionImageProduct.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime)
      const productName = `${currentFactor.value.name}${currentOption.value}`
      return time.isValid()
        ? `${time.format('YYYY年MM月DD日HH时')} ${productName}`
        : productName
    }
    if (isConvectionGrbProduct.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime)
      const gridTitle = currentFactor.value.type === 'wind' ? '大风实况分布图' : '暴雨实况分布图'
      return time.isValid()
        ? `${time.format('YYYY年MM月DD日HH时')} ${gridTitle}`
        : gridTitle
    }
    if (isConvectionRadarLive.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime)
      return time.isValid() ? `${time.format('YYYY年MM月DD日HH时mm分')} 雷达实况分布图` : '雷达实况分布图'
    }
    if (isConvectionRadarForecast.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime)
      return time.isValid() ? `${time.format('YYYY年MM月DD日HH时mm分')} 雷达外推分布图` : '雷达外推分布图'
    }
    if (isConvectionLightningLive.value) {
      const time = dayjs(timeline.value.currentLabel.dateTime)
      if (!time.isValid()) return '雷电实况分布图'
      // 与设计稿一致：标题呈现当前时次所覆盖的一小时区间
      return `${time.subtract(1, 'hour').format('YYYY年MM月DD日HH时')}-${time.format('YYYY年MM月DD日HH时')}实况雷电分布图`
    }
    if(timelineParams.value.ele == '') return '要素数据开发中...'
    const time = dayjs(timeline.value.currentLabel.dateTime)
    if (!time.isValid()) return ''

    if (isConvectionGridFactor.value) {
      const gridTitle = currentFactor.value.type === 'wind' ? '大风实况分布图' : '暴雨实况分布图'
      return `${time.format('YYYY年MM月DD日HH时')} ${gridTitle}`
    }

    if (isHomeCloudProduct.value) {
      return `${time.format('YYYY年MM月DD日HH时')} 总云量预报分布图`
    }
    if (isForecastMode.value) {
      return getForecastMapTitle(time)
    }

    if (currentFactor.value.type === 'radiation') {
      const startTime = time.subtract(15, 'minute')
      const mapTime = `${startTime.format('YYYY年M月D日HH时mm分')}-${time.format('D日HH时mm分')}`
      return `${mapTime} FY-4B辐射分布图`
    }

    const factor = `${currentOption.value.replace('h','小时')}${currentFactor.value.name}分布图`
    const duration = currentFactor.value.eleDuration[currentOptionIndex.value]
    let map_time
    if(duration == 'H'){
      map_time = time.format('YYYY年MM月DD日HH时')
    }else if(duration == 'D'){
      map_time = time.subtract(1,'day').format('YYYY年MM月DD日HH时')+'-'+time.format('DD日HH时')
    }else{
      map_time = time.format('YYYY年MM月DD日HH时MM分')
    }
    return `${map_time} ${factor}`
  })
  /** 要素文件内容缓存 */
  const dataCache = ref<Record<string, any>>({})

  /** 色标原始数据缓存：接口按 category 获取，切换子要素时再按 alias 匹配 */
  const colorConfigCache = ref<Record<string, SebiaoConfigItem[]>>({})
  /**
   * 渲染网格缓存：key 与图片缓存一致（产品图用 prodCode_ptime_filePath，
   * 常规网格用 productMode_factor_option_timeFile）。缓存的是已降采样、已按
   * 要素归一化的 markRaw 网格，命中时无需重新 parse PNG / 下载 / 四舍五入。
   */
  const parsedGridCache = ref<Record<string, any>>({})
  /** 首页云量 SCMOC 产品：当前产品下的时效帧（filePath → 文件信息） */
  const homeCloudFiles = ref<Record<string, NafpGridFile>>({})
  /** 首页云量 PNG blob 缓存，命中后切时次不再重复下载 */
  const homeCloudImageCache = ref<Record<string, Blob>>({})
  /** canRefresh 的旧网格保留提示：本帧仍在用上一帧网格，数据正在后台到达 */
  const isGridStale = ref(false)
  /** 本轮要素/时次是否已经完成过一次取数；未完成前不显示「暂无数据」，避免冷启动闪一下空状态 */
  const hasLoadedOnce = ref(false)
  let mapDataRequestSerial = 0
  let colorConfigRequestSerial = 0

  /** 当前网格 ele，用于匹配色标 alias */
  const currentGridEle = computed(() => currentFactor.value.ele[currentOptionIndex.value] || '')

  const currentConvectionFrame = computed(() => {
    const data = mapRenderData.value.convectionData
    if (!data) return null
    const frameKey = timeline.value.currentLabel.filePath || data.timeline[0]?.filePath
    return frameKey ? data.frames[frameKey] ?? null : null
  })

  // ==================== 刷新状态 ====================
  /** 刷新状态 */
  const refreshState = ref<RefreshState>({
    isRefreshing: false,
    autoRefreshInterval: 0,
    lastRefreshTime: null,
    refreshCount: 0,
  })

  // ==================== Actions ====================

  /** 切换页面场景（常规 / 强对流） */
  function setScene(next: DashboardScene) {
    if (scene.value === next) return

    // 先记下切换前的状态，后面按 key 精确失效缓存时要用到
    const leavingConvection = scene.value === 'convection'
    const oldMode = productMode.value
    const oldOption = currentOption.value
    const oldFactorIndex = Number(currentSelection.value.split('-')[0])
    const oldFactor = factors.value[oldFactorIndex]
    const oldScmocPrefix = oldFactor?.scmocProdCode?.[currentOptionIndex.value] || ''
    const oldGrbPrefix = oldFactor?.grbProdCode?.[currentOptionIndex.value] || ''

    // 离开强对流时记住当前选中的要素/选项与实况-预报模式，回来时恢复，
    // 否则每次去首页或数据查询再回来，强对流都会跳回「风险·综合·实况」那一屏
    if (leavingConvection) {
      convectionViewSnapshot.value = {
        selection: currentSelection.value,
        productMode: productMode.value,
      }
    }

    mapDataRequestSerial++
    colorConfigRequestSerial++
    scene.value = next
    productMode.value = 'live'
    currentFactorType.value = factors.value[0]?.type || 'temperature'
    currentSelection.value = '0-0'
    setTimelineLabels([])
    // 不再清空 gridData / colorConfig：保留旧图层直到新数据到达，
    // 避免切换场景时填充层被清掉再画回来（视觉上像“地图刷新”）
    mapRenderData.value.loading = false
    mapRenderData.value.error = null
    if (next !== 'convection') {
      convectionSource.value = null
      convectionAlarmSource.value = null
      convectionLiveAlarmSource.value = null
      mapRenderData.value.convectionData = null
    } else {
      const snapshot = convectionViewSnapshot.value
      if (snapshot) {
        const [factorIndex, optionIndex] = snapshot.selection.split('-').map((item) => Number(item))
        const factor = factors.value[factorIndex]
        if (factor && factor.options && optionIndex >= 0 && optionIndex < factor.options.length) {
          currentSelection.value = snapshot.selection
          productMode.value = snapshot.productMode
        }
      }
    }
    // 按 key 失效：只清理离开前可见数据源对应的缓存，其他场景/要素/时次的解析结果继续复用。
    // 缓存键都是 prodCode_ptime_filePath / productMode_factor_option_timeFile 这类内容地址，
    // 保留下来的键与当前显示无关，不会造成错帧。
    const stalePrefixes = [oldScmocPrefix, oldGrbPrefix, `${oldMode}_${oldFactor?.type || ''}_${oldOption}_`]
      .filter((prefix) => !!prefix)
    pruneRecordByPrefix(convectionProductImageCache.value, oldScmocPrefix ? [oldScmocPrefix] : [])
    pruneRecordByPrefix(grbProductImageCache.value, oldGrbPrefix ? [oldGrbPrefix] : [])
    // 雷达帧键是 ptime（强对流场景专属），离开时整体失效；留在缓存里的普通网格不动
    if (leavingConvection) {
      radarImageCache.value = {}
      radarForecastImageCache.value = {}
    }
    clearParsedGridCache(stalePrefixes)
    releaseRadarImageUrl()
    convectionProductFiles.value = {}
    grbProductFiles.value = {}
    radarFrames.value = {}
    radarForecastFrames.value = {}
  }

  async function setFactorOption(factorIndex: number, optionIndex: number) {
    const factor = factors.value[factorIndex]
    if (!factor) return

    const nextSelection = `${factorIndex}-${optionIndex}`
    if (currentSelection.value === nextSelection) return

    mapDataRequestSerial++
    colorConfigRequestSerial++
    currentFactorType.value = factor.type
    if (isConvectionMode.value) {
      // 风险栏由底部 0-2h / 0-24h 标签决定模式；要素预报复用预报网格，其余为实况
      if (factorIndex === 0) {
        if (currentFactor.value.name !== '风险') productMode.value = 'live'
      } else {
        productMode.value = factor.type !== 'convection' && optionIndex === 1 ? 'forecast' : 'live'
      }
    }
    currentSelection.value = nextSelection
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null
    mapRenderData.value.colorConfig = null
    mapRenderData.value.loading = false
    // 当前帧已被整体替换，旧要素/旧时次的已解析网格不再复用，避免切回同一帧时命中过期缓存
    clearParsedGridCache([])
    // 切换要素时上一要素的雷达帧与图片都不再适用
    releaseRadarImageUrl()
    radarFrames.value = {}
    radarForecastFrames.value = {}
    if (isConvectionMode.value) {
      mapRenderData.value.convectionData = null
      // 风险栏切换综合/暴雨/大风时，上一要素的告警结果不再适用
      convectionAlarmSource.value = null
      convectionLiveAlarmSource.value = null
      setTimelineLabels([])
    } else {
      mapRenderData.value.convectionData = null
    }
    console.log(`切换到要素 ${factor.name}，选项索引 ${currentSelection.value}`)
  }

  /** 设置产品模式 */
  function setProductMode(mode: ProductMode) {
    if (productMode.value === mode) return

    const oldMode = productMode.value
    const oldOption = currentOption.value
    const oldFactor = factors.value[Number(currentSelection.value.split('-')[0])]

    mapDataRequestSerial++
    colorConfigRequestSerial++
    productMode.value = mode
    // 强对流专题的实况/预报只切换风险帧，要素与选项保持不变
    // 常规场景切换实况/预报时保留当前要素：先按 type 找回同一要素，
    // 再按选项名找回同一档；该模式没有同名档位时回退到第一个已接数据的档位。
    // 避免点「预报/实况」后被强制重置成气温整点。
    if (!isConvectionMode.value) {
      const nextFactorIndex = factors.value.findIndex(item => item.type === oldFactor?.type)
      const oldFactorIndex = Number(currentSelection.value.split('-')[0])
      // 实况/预报是两份不同清单（实况有辐射、预报有云量），同 type 找不到时保持行位置，
      // 不回退到气温整点：第 6 行辐射 ↔ 云量仍对应同一行。
      const targetIndex = nextFactorIndex >= 0
        ? nextFactorIndex
        : Math.min(oldFactorIndex, factors.value.length - 1)
      const targetFactor = factors.value[targetIndex]
      let nextOptionIndex = targetFactor ? targetFactor.options.indexOf(oldOption) : -1
      if (nextOptionIndex < 0 && targetFactor) {
        nextOptionIndex = targetFactor.options.findIndex((_name, index) => targetFactor.ele[index] !== '')
      }
      if (nextOptionIndex < 0) nextOptionIndex = 0
      currentFactorType.value = targetFactor?.type || factors.value[0]?.type || 'temperature'
      currentSelection.value = `${targetIndex}-${nextOptionIndex}`
    }
    setTimelineLabels([])
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null
    mapRenderData.value.colorConfig = null
    mapRenderData.value.loading = false
    mapRenderData.value.error = null
    // 只失效旧模式+旧要素/选项对应的帧键，其余模式/要素的缓存继续复用
    const stalePrefixes = [oldFactor ? `${oldMode}_${oldFactor.type}_${oldOption}_` : ''].filter(Boolean)
    clearCache(stalePrefixes)
    // factors 在 productMode 变更时已切换到新清单，currentFactor 指向的可能是旧索引越界后的兜底项
    const activeFactor = factors.value[Number(currentSelection.value.split('-')[0])]
    const activeOption = activeFactor?.options[Number(currentSelection.value.split('-')[1])]
    if (activeFactor && activeOption && activeFactor.ele[activeFactor.options.indexOf(activeOption)] === '') {
      ElMessage.warning(`${activeFactor.name}·${activeOption} 暂无数据，已切到可用档位`)
    }
    // 强对流场景在实况/预报之间切换时，用同一份短临告警数据重建时间轴
    if (isConvectionMode.value) rebuildConvectionData()
  }

  /**
   * 设置当前时间索引
   */
  function setTimelineIndex(index: number): Promise<void> {
    if (index >= 0 && index < timeline.value.labels.length) {
      timeline.value.currentIndex = index
      timeline.value.currentLabel = timeline.value.labels[index]
      if (isConvectionRiskView.value) return Promise.resolve()
      // 刷新地图数据；返回 Promise 便于时间轴播放等到该时次加载完再切下一帧
      return refreshMapData()
    }
    return Promise.resolve()
  }

  /**
   * 设置时间轴标签（初始化或更新）
   */
  function setTimelineLabels(labels: Array<{ dateTime: string; filePath: string }>) {
    timeline.value.labels = labels

    if (!labels.length) {
      timeline.value.currentIndex = 0
      timeline.value.currentLabel = { dateTime: '', filePath: '' }
      return
    }

    const defaultIndex = isForecastMode.value || isConvectionForecastOption.value ? 0 : labels.length - 1
    timeline.value.currentIndex = defaultIndex
    timeline.value.currentLabel = labels[defaultIndex]
  }

  /**
   * 构建交给 gridfield 渲染的网格对象。
   *
   * - 大网格（GRB_BJT_PLUS 实况 751×901 ≈ 67.7 万格点）先按湖州范围裁剪，
   *   避免整张华东网格进入渲染层；不再步长抽样，保住原始 0.01° 分辨率，
   *   连续降水/风场才不会被搓成阶梯状色块；
   * - 结果用 markRaw 脱离 Vue 深层响应式代理，避免深层遍历再花数百毫秒；
   * - gridfield 只接受普通数组形式的 v，Float32Array 会被判为缺少主数据。
   */
  /**
   * GRB_BJT_PLUS 实况整张图覆盖华东（751×901 ≈ 67.7 万格点），页面只展示湖州。
   * 先按湖州范围裁掉无关格点，保住 0.01° 原始分辨率；直接对整张图做 max 步长抽样
   * 会把连续降水/风场搓成 0.05° 阶梯块，色斑边界变成直线多边形（参考图是平滑等值面）。
   */
  // 湖州约 119.2°~120.5°E / 30.4°~31.3°N，四周各留余量覆盖下钻与拖动；
  // 该范围 0.01° 网格约 200×150 = 3 万格点，仍低于 4 万渲染阈值。
  const HUZHOU_GRID_EXTENT = { west: 119.0, east: 121.0, south: 30.0, north: 31.5 }

  function buildRenderGrid(fileName: string, meta: ScmocPngMeta, values: Float32Array) {
    const source = {
      nx: meta.width,
      ny: meta.height,
      startLon: meta.sLon,
      startLat: meta.sLat,
      lonStep: meta.lonStep,
      latStep: meta.latStep,
      v: values,
    }
    // 仅大网格裁剪；cropGridToExtent 支持 latStep 正负（即南→北/北→南两种行序）。
    // 裁剪后已低于渲染上限，不再做会丢失 0.01° 分辨率的步长抽样。
    const cropped = source.nx * source.ny > GRID_RENDER_MAX_POINTS
      ? cropGridToExtent(source, HUZHOU_GRID_EXTENT)
      : null
    const sampled = downsampleGridForRender(
      cropped ?? source,
      SCMOC_PNG_MISSING_VALUE,
      GRID_RENDER_MAX_POINTS,
    )

    return markRaw({
      element: '',
      fileName,
      title: '',
      reportTime: '',
      nx: sampled.nx,
      ny: sampled.ny,
      startLon: sampled.startLon,
      endLon: sampled.startLon + (sampled.nx - 1) * sampled.lonStep,
      startLat: sampled.startLat,
      endLat: sampled.startLat + (sampled.ny - 1) * sampled.latStep,
      lonStep: sampled.lonStep,
      latStep: sampled.latStep,
      missingValue: SCMOC_PNG_MISSING_VALUE,
      v: sampled.v,
    })
  }

  interface RefreshContext {
    requestSerial: number
    requestProductMode: ProductMode
    requestSelection: string
    currentTimeFile: string
  }

  const makeRefreshContext = (): RefreshContext => ({
    requestSerial: ++mapDataRequestSerial,
    requestProductMode: productMode.value,
    requestSelection: currentSelection.value,
    currentTimeFile: timeline.value.currentLabel.filePath,
  })

  /** 断言本次异步结果仍然对应当前用户选择，防止切要素/切时次后旧响应覆盖新画面 */
  const isCurrentRefresh = (ctx: RefreshContext, checkTime = true) =>
    ctx.requestSerial === mapDataRequestSerial
    && ctx.requestProductMode === productMode.value
    && ctx.requestSelection === currentSelection.value
    && (!checkTime || ctx.currentTimeFile === timeline.value.currentLabel.filePath)

  /** 已解析并降采样好的渲染网格：命中时不再走 blob 下载 + PNG 解析 + 降采样 */
  const getCachedGrid = async (cacheKey: string, build: () => any | Promise<any>) => {
    const cached = parsedGridCache.value[cacheKey]
    if (cached) return cached
    const grid = await build()
    if (grid) parsedGridCache.value[cacheKey] = grid
    return grid
  }

  /** 标记本帧仍在显示上一帧网格，供 MapStage 显示「更新中…」轻提示 */
  const markStaleGrid = (keepOld: boolean, forceLoading = false) => {
    isGridStale.value = keepOld
    mapRenderData.value.loading = forceLoading || !keepOld
  }

  /** 首页云量：SCMOC 总云 PNG 解析为格点，按「成」渲染并套用灰阶色标 */
  async function refreshHomeCloud(ctx: RefreshContext, file: NafpGridFile | undefined, currentTimeFile: string) {
    if (!file) {
      mapRenderData.value.gridData = null
      mapRenderData.value.error = '当前云量预报时次不存在'
      return
    }

    markStaleGrid(!!mapRenderData.value.gridData)
    mapRenderData.value.error = null
    mapRenderData.value.convectionData = null
    mapRenderData.value.colorConfig = {
      fieldName: 'CLOUD',
      unit: '成',
      stops: CLOUD_STOPS.map((stop) => ({ ...stop })),
    }

    try {
      const imageCacheKey = `${HOME_CLOUD_PROD_CODE}_${file.ptime}_${file.filePath}`
      const cachedGrid = parsedGridCache.value[imageCacheKey]
      const blob = cachedGrid ? null : (homeCloudImageCache.value[imageCacheKey]
        || await downloadScmocCloudFile({ ptime: file.ptime, filePath: file.filePath }))
      if (!isCurrentRefresh(ctx)) return
      homeCloudImageCache.value[imageCacheKey] = blob || homeCloudImageCache.value[imageCacheKey]
      mapRenderData.value.gridData = cachedGrid || await getCachedGrid(imageCacheKey, async () => {
        if (!blob) return null
        const parsed = await parseScmocPngData(blob)
        if (!parsed) return null
        const values = new Float32Array(parsed.values.length)
        for (let i = 0; i < parsed.values.length; i += 1) {
          const raw = parsed.values[i]
          values[i] = raw === SCMOC_PNG_MISSING_VALUE || !Number.isFinite(raw)
            ? raw
            : raw * HOME_CLOUD_VALUE_SCALE
        }
        return buildRenderGrid(file.filePath, parsed.meta, values)
      })
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
    } catch (imageError: any) {
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.gridData = null
      mapRenderData.value.error = imageError?.message || '云量预报数据解析失败'
      console.error('Failed to load home cloud png:', imageError)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /** SCMOC 强对流产品图（暴雨/大风要素预报，可能需分级色标） */
  async function refreshScmocProduct(ctx: RefreshContext, file: ScmocGridFile, currentTimeFile: string) {
    if (!file) {
      if (isEmptyScmocHourKey(currentTimeFile)) {
        mapRenderData.value.gridData = null
        mapRenderData.value.convectionData = null
        mapRenderData.value.error = null
        return
      }
      mapRenderData.value.gridData = null
      mapRenderData.value.error = '当前强对流产品时次不存在'
      return
    }

    markStaleGrid(!!mapRenderData.value.gridData)
    mapRenderData.value.error = null
    mapRenderData.value.convectionData = null
    const useGradedColor = SCMOC_GRADED_PROD_CODES.has(file.prodCode)
    if (!useGradedColor) mapRenderData.value.colorConfig = getScmocColorConfig(file.prodCode)

    try {
      const imageCacheKey = `${file.prodCode}_${file.ptime}_${file.filePath}`
      const cachedGrid = parsedGridCache.value[imageCacheKey]
      // 色标与产品图并行拉取；命中已解析网格时不再下载 PNG
      const [blob, gradedConfig] = await Promise.all([
        cachedGrid ? null : (convectionProductImageCache.value[imageCacheKey]
          || downloadScmocGridFile({ ptime: file.ptime, filePath: file.filePath })),
        useGradedColor ? loadScmocGradedColorConfig(file.prodCode) : Promise.resolve(null),
      ])
      if (!isCurrentRefresh(ctx)) return
      convectionProductImageCache.value[imageCacheKey] = blob || convectionProductImageCache.value[imageCacheKey]
      if (!isCurrentRefresh(ctx)) return
      mapRenderData.value.colorConfig = gradedConfig || getScmocColorConfig(file.prodCode)
      mapRenderData.value.gridData = cachedGrid || await getCachedGrid(imageCacheKey, async () => {
        if (!blob) return null
        const grid = await parseScmocPngData(blob)
        return grid ? buildRenderGrid(file.filePath, grid.meta, grid.values) : null
      })
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
    } catch (imageError: any) {
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.gridData = null
      mapRenderData.value.error = imageError.message || '强对流产品数据解析失败'
      console.error('Failed to load convection product png:', imageError)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /** 雷达实况：渲染为图片图层，blob URL 命中时无需重复下载 */
  async function refreshRadarLive(ctx: RefreshContext, frame: ConvectionRadarFrame | undefined) {
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null
    mapRenderData.value.colorConfig = null
    isGridStale.value = false
    if (!frame) {
      releaseRadarImageUrl()
      mapRenderData.value.error = null
      return
    }
    markStaleGrid(!!mapRenderData.value.radarImageUrl)
    mapRenderData.value.error = null
    try {
      // filePath 必须传 FileName（纯文件名），传 Url（MAX/xxx.png）会 404
      const blob = radarImageCache.value[frame.fileName]
        || await downloadRadarFile({ filePath: frame.fileName })
      if (!isCurrentRefresh(ctx, false)) return
      radarImageCache.value[frame.fileName] = blob
      const nextImageUrl = URL.createObjectURL(blob)
      const previousImageUrl = mapRenderData.value.radarImageUrl
      mapRenderData.value.radarImageUrl = nextImageUrl
      if (previousImageUrl) URL.revokeObjectURL(previousImageUrl)
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
    } catch (radarError: any) {
      if (!isCurrentRefresh(ctx, false)) return
      releaseRadarImageUrl()
      mapRenderData.value.error = radarError?.response?.data?.returnMessage
        || radarError?.message
        || '雷达实况数据加载失败'
      console.error('Failed to load radar png:', radarError)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /** 雷达外推灰度图：已解析网格 + blob 双缓存 */
  async function refreshRadarForecast(ctx: RefreshContext, frame: ConvectionRadarForecastFrame | undefined) {
    mapRenderData.value.convectionData = null
    if (!frame) {
      mapRenderData.value.gridData = null
      mapRenderData.value.error = '当前雷达外推时次不存在'
      return
    }
    markStaleGrid(!!mapRenderData.value.gridData)
    mapRenderData.value.error = null
    mapRenderData.value.colorConfig = getRadarForecastColorConfig()

    try {
      const imageCacheKey = `${frame.ptime}_${frame.filePath}`
      const cachedGrid = parsedGridCache.value[imageCacheKey]
      const blob = cachedGrid ? null : (radarForecastImageCache.value[imageCacheKey]
        || await downloadRadarForecastFile({ filePath: frame.filePath, ptime: frame.ptime }))
      if (!isCurrentRefresh(ctx)) return
      radarForecastImageCache.value[imageCacheKey] = blob || radarForecastImageCache.value[imageCacheKey]
      mapRenderData.value.gridData = cachedGrid || await getCachedGrid(imageCacheKey, async () => {
        if (!blob) return null
        const grid = await parseScmocPngData(blob)
        return grid ? buildRenderGrid(frame.filePath, grid.meta, maskRadarForecastEchoValues(grid.values)) : null
      })
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
    } catch (forecastError: any) {
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.gridData = null
      mapRenderData.value.error = forecastError?.response?.data?.returnMessage
        || forecastError?.message
        || '雷达外推数据解析失败'
      console.error('Failed to load radar forecast png:', forecastError)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /** GRB_BJT_PLUS 实况产品：已解析网格 + blob + 色标缓存 */
  async function refreshGrbProduct(ctx: RefreshContext, file: GrbGridFile | undefined) {
    if (!file) {
      mapRenderData.value.gridData = null
      mapRenderData.value.error = '当前实况产品时次不存在'
      return
    }
    markStaleGrid(!!mapRenderData.value.gridData)
    mapRenderData.value.error = null
    mapRenderData.value.convectionData = null

    try {
      const imageCacheKey = `${file.prodCode}_${file.ptime}_${file.filePath}`
      const cachedGrid = parsedGridCache.value[imageCacheKey]
      const blob = cachedGrid ? null : (grbProductImageCache.value[imageCacheKey]
        || await downloadGrbGridFile({ ptime: file.ptime, filePath: file.filePath }))
      if (!isCurrentRefresh(ctx)) return
      grbProductImageCache.value[imageCacheKey] = blob || grbProductImageCache.value[imageCacheKey]
      const config = cachedGrid && mapRenderData.value.colorConfig ? mapRenderData.value.colorConfig : await loadCurrentColorConfig()
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.colorConfig = config || mapRenderData.value.colorConfig
      mapRenderData.value.gridData = cachedGrid || await getCachedGrid(imageCacheKey, async () => {
        if (!blob) return null
        const grid = await parseScmocPngData(blob)
        return grid ? buildRenderGrid(file.filePath, grid.meta, grid.values) : null
      })
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
    } catch (imageError: any) {
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.gridData = null
      mapRenderData.value.error = imageError.message || '实况产品数据解析失败'
      console.error('Failed to load GRB product png:', imageError)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /** 常规气象要素网格：key 缓存（原 dataCache）+ 已归一化结果缓存 */
  /**
   * 当前时次没有网格文件（接口 200 但 DS 为空 / filePath 为空）时，自动回退到前后最近一个
   * 真正有数据的时次。否则会出现「自动站有数值、网格空白、中间还提示暂无数据」的误导画面。
   * 回退成功后会同步时间轴索引与标签，保证标题、时间轴和画面是同一时次。
   */
  async function loadNearestAvailableGrid(ctx: RefreshContext, factor: FactorConfig) {
    const direction = isForecastMode.value ? 1 : -1
    const labels = timeline.value.labels
    let index = timeline.value.currentIndex + direction
    let attempts = 0

    while (index >= 0 && index < labels.length && attempts < NEAREST_FRAME_LOOKUP_LIMIT) {
      const label = labels[index]
      index += direction
      if (!label?.filePath) continue

      const cacheKey = `${ctx.requestProductMode}_${factor.type}_${currentOption.value}_${label.filePath}`
      let data = dataCache.value[cacheKey]
      if (!data) {
        attempts++
        try {
          data = await generateData(label.filePath)
        } catch {
          data = null
        }
        if (!data) continue
        data = normalizeMapGridDataForCurrentFactor(data)
        dataCache.value[cacheKey] = data
      }

      if (ctx.requestSerial !== mapDataRequestSerial) return true
      mapRenderData.value.gridData = data
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
      timeline.value.currentIndex = labels.indexOf(label)
      timeline.value.currentLabel = label
      // 让后续 isCurrentRefresh 校验对齐到实际展示的时次
      ctx.currentTimeFile = label.filePath
      return true
    }
    return false
  }

  async function refreshNormalGrid(ctx: RefreshContext, factor: FactorConfig, currentTimeFile: string) {
    if (timelineParams.value.ele == '') {
      mapRenderData.value.error = '当前要素数据开发中，暂无数据可展示'
      mapRenderData.value.gridData = null
      return
    }
    if (!currentTimeFile) {
      // filePath 为空说明接口没给可用文件：先尝试回退，仍无数据再交给空状态
      mapRenderData.value.gridData = null
      markStaleGrid(false, true)
      try {
        await loadNearestAvailableGrid(ctx, factor)
      } finally {
        if (isCurrentRefresh(ctx, false)) {
          mapRenderData.value.loading = false
          isGridStale.value = false
        }
      }
      return
    }
    const cacheKey = `${ctx.requestProductMode}_${factor.type}_${currentOption.value}_${currentTimeFile}`
    if (dataCache.value[cacheKey]) {
      const data = normalizeMapGridDataForCurrentFactor(dataCache.value[cacheKey])
      dataCache.value[cacheKey] = data
      mapRenderData.value.gridData = data
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
      isGridStale.value = false
      return
    }

    markStaleGrid(!!mapRenderData.value.gridData, true)
    mapRenderData.value.error = null

    try {
      const dataUrl = await generateData(currentTimeFile)
      if (!isCurrentRefresh(ctx)) return
      if (!dataUrl) {
        // 该时次文件尚未生成：回退到最近有数据的时次，避免空白地图 + 暂无数据
        if (await loadNearestAvailableGrid(ctx, factor)) return
        mapRenderData.value.gridData = null
        mapRenderData.value.lastUpdateTime = new Date().toISOString()
        return
      }
      const data = normalizeMapGridDataForCurrentFactor(dataUrl)
      dataCache.value[cacheKey] = data
      mapRenderData.value.gridData = data
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
      refreshState.value.lastRefreshTime = new Date().toISOString()
      refreshState.value.refreshCount++
    } catch (error: any) {
      if (!isCurrentRefresh(ctx, false)) return
      mapRenderData.value.error = error.message || '加载数据失败'
      console.error('Failed to refresh map data:', error)
    } finally {
      if (isCurrentRefresh(ctx, false)) {
        mapRenderData.value.loading = false
        isGridStale.value = false
      }
    }
  }

  /**
   * 手动刷新地图数据：按产品/要素分发给独立 helper，公共行为（请求上下文、stale 标记）
   * 收敛在此处，便于各分支单独演进而不改变对外 API。
   */
  async function refreshMapData() {
    const ctx = makeRefreshContext()
    const { currentTimeFile } = ctx
    const factor = currentFactor.value
    isGridStale.value = false
    hasLoadedOnce.value = true

    if (isHomeCloudProduct.value) {
      await refreshHomeCloud(ctx, homeCloudFiles.value[currentTimeFile], currentTimeFile)
      return
    }
    if (isConvectionImageProduct.value) {
      await refreshScmocProduct(ctx, convectionProductFiles.value[currentTimeFile], currentTimeFile)
      return
    }
    if (isConvectionLightningLive.value) {
      mapRenderData.value.gridData = null
      mapRenderData.value.error = null
      return
    }
    if (isConvectionRadarLive.value) {
      await refreshRadarLive(ctx, radarFrames.value[currentTimeFile])
      return
    }
    if (isConvectionRadarForecast.value) {
      await refreshRadarForecast(ctx, radarForecastFrames.value[currentTimeFile])
      return
    }
    if (isConvectionGrbProduct.value) {
      await refreshGrbProduct(ctx, grbProductFiles.value[currentTimeFile])
      return
    }
    if (isConvectionRiskView.value) {
      mapRenderData.value.gridData = null
      mapRenderData.value.error = null
      return
    }
    await refreshNormalGrid(ctx, factor, currentTimeFile)
  }

  /**
   * 获取网格数据
   */
  async function generateData (filePath: string) {
    const params = {
      filePath: filePath,
      region: '330500'
    }
    const res = await getDataFile(params)
    // 调试：打印 /api/getDataFile 的完整返回，查看除网格值外还有哪些字段
    if (import.meta.env.DEV) {
      console.log(`[getDataFile] ele=${currentGridEle.value} filePath=${filePath}`, res)
      console.log('[getDataFile] 返回顶层字段:', Object.keys(res || {}))
      if (res?.DS && typeof res.DS === 'object') {
        console.log('[getDataFile] DS 字段:', Object.fromEntries(
          Object.entries(res.DS).map(([key, value]) => [
            key,
            Array.isArray(value) ? `Array(${value.length})，前5项: ${JSON.stringify(value.slice(0, 5))}` : value,
          ]),
        ))
      }
    }
    return res.DS
  }

  function normalizeMapGridDataForCurrentFactor(gridData: any) {
    if (currentFactor.value.type !== 'visibility') return gridData
    if (gridData?.__visibilityUnit === 'm') return gridData
    return roundVisibilityGridData(gridData)
  }

  function isMissingGridValue(value: unknown, missingValue: unknown) {
    if (value == null) return true
    const numericValue = Number(value)
    if (!Number.isFinite(numericValue)) return true
    if (missingValue == null) return false

    const numericMissingValue = Number(missingValue)
    return Number.isFinite(numericMissingValue) && numericValue === numericMissingValue
  }

  function roundVisibilityGridValue(value: unknown, missingValue: unknown) {
    if (isMissingGridValue(value, missingValue)) return value
    const meterValue = productMode.value === 'forecast' ? Number(value) * 1000 : Number(value)
    return Math.round(meterValue)
  }

  function roundOptionalVisibilityGridValue(value: unknown, missingValue: unknown) {
    if (value == null || isMissingGridValue(value, missingValue)) return value
    return roundVisibilityGridValue(value, missingValue)
  }

  /** 同一网格对象重复做能见度取整时直接复用结果，避免每次刷新都遍历整个 Float32Array */
  const visibilityRoundedCache = new WeakMap<object, any>()

  function roundVisibilityGridData(gridData: any) {
    if (!gridData) return gridData

    const cached = visibilityRoundedCache.get(gridData)
    if (cached) return cached

    const missingValue = gridData.missingValue

    if (gridData.values instanceof Float32Array) {
      const values = new Float32Array(gridData.values.length)
      for (let index = 0; index < gridData.values.length; index++) {
        values[index] = Number(roundVisibilityGridValue(gridData.values[index], missingValue))
      }

      const rounded = {
        ...gridData,
        __visibilityUnit: 'm',
        values,
        minValue: roundOptionalVisibilityGridValue(gridData.minValue, missingValue),
        maxValue: roundOptionalVisibilityGridValue(gridData.maxValue, missingValue),
      }
      visibilityRoundedCache.set(gridData, rounded)
      return rounded
    }

    if (Array.isArray(gridData.v)) {
      const rounded = {
        ...gridData,
        __visibilityUnit: 'm',
        v: gridData.v.map((value: unknown) => roundVisibilityGridValue(value, missingValue)),
        minValue: roundOptionalVisibilityGridValue(gridData.minValue, missingValue),
        maxValue: roundOptionalVisibilityGridValue(gridData.maxValue, missingValue),
      }
      visibilityRoundedCache.set(gridData, rounded)
      return rounded
    }

    const rounded = {
      ...gridData,
      __visibilityUnit: 'm',
    }
    visibilityRoundedCache.set(gridData, rounded)
    return rounded
  }

  /**
   * 手动刷新
   */
  async function manualRefresh() {
    refreshState.value.isRefreshing = true
    try {
      await refreshMapData()
    } finally {
      refreshState.value.isRefreshing = false
    }
  }

  /**
   * 设置边界数据
   */
  function setBoundaryData(data: any) {
    mapRenderData.value.boundaryData = data
  }

  /**
   * 设置颜色配置
   */
  function setColorConfig(config: MapColorConfig | null) {
    mapRenderData.value.colorConfig = config
  }

  function setConvectionWarningData(source: ShortTermWarningData | null | undefined) {
    convectionSource.value = source ?? null
    return rebuildConvectionData()
  }

  /** 当前「风险」选项（综合/暴雨/大风）对应的强对流告警要素编码 */
  const currentConvectionAlarmEle = computed<ConvectionAlarmEle>(
    () => CONVECTION_ALARM_ELES[currentOptionIndex.value] || CONVECTION_ALARM_ELES[0],
  )

  /**
   * 告警时间列表缓存与请求去重：
   * - ptime / validtime 列表短期内不变，同一 ele 反复点击时间轴无需重复请求；
   * - token 让重复点击只有最后一次生效，避免 N+1 请求叠加时旧结果覆盖新画面；
   * - 告警地区请求用固定大小的并发池，防止一次点击几十个时效同时打满接口。
   */
  const alarmTimeListCache = new Map<string, string[] | number[]>()
  const alarmForecastToken = { value: 0 }
  const alarmLiveToken = { value: 0 }
  const ALARM_FETCH_CONCURRENCY = 4

  async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<R>,
  ): Promise<R[]> {
    const results = new Array<R>(items.length)
    let cursor = 0
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor++
        results[index] = await worker(items[index], index)
      }
    })
    await Promise.all(runners)
    return results
  }

  /**
   * 按当前「风险」选项拉取强对流告警（预报）三个接口，一次点击依次请求：
   * 起报时间列表 → 该起报时间下的时效列表 → 每个时效的告警地区。
   * 结果写入 convectionAlarmSource，由 rebuildConvectionData 生成 0-24h 预报帧。
   */
  async function loadConvectionAlarmTimeline() {
    if (!isConvectionRiskView.value) return null

    const token = ++alarmForecastToken.value
    const ele = currentConvectionAlarmEle.value
    const requestSelection = currentSelection.value
    const isCurrent = () => token === alarmForecastToken.value
      && requestSelection === currentSelection.value
      && ele === currentConvectionAlarmEle.value

    mapRenderData.value.loading = true
    mapRenderData.value.error = null

    try {
      const ptimeKey = `forecast:ptime:${ele}`
      let ptimeList = alarmTimeListCache.get(ptimeKey) as string[] | undefined
      if (!ptimeList) {
        const ptimeResponse = await getConvectionAlarmPtimeList({ ele })
        if (!isCurrent()) return null
        ptimeList = (Array.isArray(ptimeResponse.DS) ? ptimeResponse.DS : [])
          .map((item) => String(item ?? '').trim())
          .filter((item) => /^\d{14}$/.test(item))
          .sort()
        alarmTimeListCache.set(ptimeKey, ptimeList)
      }
      const latestPtime = ptimeList![ptimeList!.length - 1]
      if (!latestPtime) {
        convectionAlarmSource.value = null
        return rebuildConvectionData()
      }

      const validTimeKey = `forecast:valid:${ele}:${latestPtime}`
      let validTimes = alarmTimeListCache.get(validTimeKey) as number[] | undefined
      if (!validTimes) {
        const validTimeResponse = await getConvectionAlarmValidTimeList({ ele, ptime: latestPtime })
        if (!isCurrent()) return null
        validTimes = (Array.isArray(validTimeResponse.DS) ? validTimeResponse.DS : [])
          .map((item) => Number(item))
          .filter((item) => Number.isFinite(item) && item > 0)
          .sort((a, b) => a - b)
          .slice(0, CONVECTION_ALARM_MAX_FRAMES)
        alarmTimeListCache.set(validTimeKey, validTimes)
      }
      if (!validTimes!.length) {
        convectionAlarmSource.value = null
        return rebuildConvectionData()
      }

      // 逐时效取告警地区：单个时效失败不影响其他时效，限流避免 N+1 请求瞬时打满后端
      const alarmResponses = await mapWithConcurrency(
        validTimes!,
        ALARM_FETCH_CONCURRENCY,
        (validTime) => getConvectionAlarmList({ ele, ptime: latestPtime, validTime })
          .catch(() => null),
      )
      if (!isCurrent()) return null

      const frames: Record<string, Record<string, ConvectionRiskLevel>> = {}
      validTimes!.forEach((validTime, index) => {
        const rows = alarmResponses[index]?.DS
        frames[buildAlarmFrameKey(ele, validTime)] = buildAlarmRiskMap(Array.isArray(rows) ? rows : [])
      })

      convectionAlarmSource.value = {
        ele,
        ptime: latestPtime,
        validTimes,
        frames,
      }
      return rebuildConvectionData()
    } catch (error: any) {
      if (requestSelection !== currentSelection.value) return null
      convectionAlarmSource.value = null
      const fallback = rebuildConvectionData()
      // rebuildConvectionData 会把 error 覆盖成通用文案，这里保留接口的真实报错（如权限不足）
      mapRenderData.value.error = error?.response?.data?.returnMessage
        || error?.message
        || '强对流告警预报数据加载失败'
      console.error('Failed to load convection alarm timeline:', error)
      return fallback
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /**
   * 按当前「风险」选项拉取强对流告警（实况）两个接口，一次点击依次请求：
   * 实况时间列表 → 时间列表里落在 0-2h 窗口内的各实况时间的告警地区。
   * 结果写入 convectionLiveAlarmSource，由 rebuildConvectionData 生成 0-2h 实况帧。
   */
  async function loadConvectionLiveAlarmTimeline() {
    if (!isConvectionRiskView.value) return null

    const token = ++alarmLiveToken.value
    const ele = currentConvectionAlarmEle.value
    const requestSelection = currentSelection.value
    const isCurrent = () => token === alarmLiveToken.value
      && requestSelection === currentSelection.value
      && ele === currentConvectionAlarmEle.value

    mapRenderData.value.loading = true
    mapRenderData.value.error = null

    try {
      const ptimeKey = `live:ptime:${ele}`
      let ptimeList = alarmTimeListCache.get(ptimeKey) as string[] | undefined
      if (!ptimeList) {
        const ptimeResponse = await getConvectionLivePtimeList({ ele })
        if (!isCurrent()) return null
        // 接口给的是「一周内的实况时间」，可能倒序或有重复，这里去重后升序
        ptimeList = Array.from(
          new Set(
            (Array.isArray(ptimeResponse.DS) ? ptimeResponse.DS : [])
              .map((item) => String(item ?? '').trim())
              .filter((item) => /^\d{14}$/.test(item)),
          ),
        ).sort()
        alarmTimeListCache.set(ptimeKey, ptimeList)
      }
      const latestPtime = ptimeList![ptimeList!.length - 1]
      if (!latestPtime) {
        convectionLiveAlarmSource.value = null
        return rebuildConvectionData()
      }

      // 只渲染最新实况时间往前 CONVECTION_LIVE_WINDOW_MINUTES 分钟内的时次（0-2h）
      const liveTimes = pickConvectionLivePtimes(ptimeList!, latestPtime)
      // 单个时次没有数据（空 DS 或该时次请求失败）不应拖垮整条时间轴；限流并支持取消
      const alarmResponses = await mapWithConcurrency(
        liveTimes,
        ALARM_FETCH_CONCURRENCY,
        (ptime) => getConvectionLiveAlarmList({ ele, ptime }).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason }),
        ),
      )
      if (!isCurrent()) return null

      const frames: Record<string, Record<string, ConvectionRiskLevel>> = {}
      const ptimes: string[] = []
      liveTimes.forEach((ptime, index) => {
        const settled = alarmResponses[index]
        if (settled.status === 'rejected') {
          if (import.meta.env.DEV) { console.warn(`强对流实况告警 ${ptime} 获取失败，跳过该时次`, settled.reason) }
          return
        }
        frames[ptime] = buildAlarmRiskMap(Array.isArray(settled.value?.DS) ? settled.value.DS : [])
        ptimes.push(ptime)
      })

      convectionLiveAlarmSource.value = {
        ele,
        ptime: latestPtime,
        ptimes,
        frames,
      }
      return rebuildConvectionData()
    } catch (error: any) {
      if (requestSelection !== currentSelection.value) return null
      convectionLiveAlarmSource.value = null
      const fallback = rebuildConvectionData()
      // rebuildConvectionData 会把 error 覆盖成通用文案，这里保留接口的真实报错（如权限不足）
      mapRenderData.value.error = error?.response?.data?.returnMessage
        || error?.message
        || '强对流告警实况数据加载失败'
      console.error('Failed to load convection live alarm timeline:', error)
      return fallback
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /**
   * 雷电实况：时间轴固定为「当前整点往前 24 小时」的逐小时刻度（从早到晚），
   * 不按雷电时次接口返回建轴 —— 该接口只返回真正发生过雷电的时次，
   * 干燥季节最近 24 小时可能一条都没有，按接口建轴会让整条时间轴变空。
   *
   * 固定刻度后：有落点的时次由地图控件层按 ptime 取数渲染，没有落点的时次地图留空，
   * 时间轴本身始终是完整的 24 个刻度。
   */
  async function loadConvectionLightningTimeline() {
    if (!isConvectionLightningLive.value) return null

    // 末位取当前整点：该时次覆盖的是「上一整点到当前整点」这一小时，此刻已经是完整的一小时，
    // 轴上共 24 个整点刻度（当前整点往前 23 小时 ~ 当前整点），默认选中最后这个最新时次。
    const endTime = dayjs().minute(0).second(0).millisecond(0)
    const labels = Array.from(
      { length: LIGHTNING_LIVE_WINDOW_HOURS },
      (_, index) => toLightningTimelineLabel(
        endTime
          .subtract(LIGHTNING_LIVE_WINDOW_HOURS - 1 - index, 'hour')
          .format('YYYYMMDDHHmm00'),
      ),
    )

    setTimelineLabels(labels)
    mapRenderData.value.error = null
    mapRenderData.value.lastUpdateTime = new Date().toISOString()
    return timeline.value.labels
  }

  /**
   * 雷达实况：拉最近帧列表建时间轴。
   *
   * 服务端行为（已实测）：startTime / endTime 不生效，固定返回最近 21 帧（约 1 小时，3 分钟一帧），
   * 且返回顺序是最新在前。这里统一按北京时升序排列，末位即最新帧，
   * setTimelineLabels 在实况模式下默认选中末位，符合「打开就是最新一张」的预期。
   */
  async function loadConvectionRadarTimeline() {
    if (!isConvectionRadarLive.value) return null

    mapRenderData.value.loading = true
    mapRenderData.value.error = null

    try {
      const now = dayjs()
      const response = await getRadarImgList({
        datatype: RADAR_IMAGE_DATATYPE,
        startTime: now.subtract(1, 'hour').format('YYYYMMDDHHmmss'),
        endTime: now.format('YYYYMMDDHHmmss'),
      })
      // 真实数组在 DS.DS 里（双层嵌套），不是 DS 本身
      const list: RadarImageItem[] = Array.isArray(response?.DS?.DS) ? response.DS.DS : []

      const frames: Record<string, ConvectionRadarFrame> = {}
      list.forEach((item) => {
        const fileName = String(item?.FileName ?? '').trim()
        if (!fileName) return
        const ptime = radarUtcToBeijingPtime(item?.FileTime)
        if (!ptime) return
        frames[ptime] = { ptime, fileTime: String(item.FileTime ?? ''), fileName }
      })
      radarFrames.value = frames

      const labels = Object.keys(frames)
        .sort()
        .map((ptime) => toLightningTimelineLabel(ptime))
      setTimelineLabels(labels)
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
      if (!labels.length) {
        releaseRadarImageUrl()
        mapRenderData.value.error = '雷达实况暂无数据'
        return timeline.value.labels
      }
      // 首帧（最新时次）的 PNG 由 refreshMapData 取回并写成 blob URL，地图层据此贴图
      await refreshMapData()
      return timeline.value.labels
    } catch (error: any) {
      radarFrames.value = {}
      releaseRadarImageUrl()
      setTimelineLabels([])
      mapRenderData.value.error = error?.response?.data?.returnMessage
        || error?.message
        || '雷达实况数据加载失败'
      console.error('Failed to load radar timeline:', error)
      return null
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /** 回收雷达 PNG 的 blob URL，避免逐帧切换时内存持续增长 */
  function releaseRadarImageUrl() {
    const current = mapRenderData.value.radarImageUrl
    if (current) {
      URL.revokeObjectURL(current)
      mapRenderData.value.radarImageUrl = null
    }
  }

  /**
   * 播放时预热下一帧的图片，避免每帧都要等一次下载（否则每拍会多出 300ms 以上）
   * 只写缓存，不动 mapRenderData，出错静默忽略。
   */
  async function prefetchTimelineFrame(index: number) {
    const label = timeline.value.labels[index]
    if (!label) return
    const filePath = label.filePath
    try {
      if (isConvectionRadarForecast.value) {
        const frame = radarForecastFrames.value[filePath]
        if (!frame) return
        const cacheKey = `${frame.ptime}_${frame.filePath}`
        if (radarForecastImageCache.value[cacheKey]) return
        radarForecastImageCache.value[cacheKey] = await downloadRadarForecastFile({
          filePath: frame.filePath,
          ptime: frame.ptime,
        })
        return
      }
      if (isConvectionRadarLive.value) {
        const frame = radarFrames.value[filePath]
        if (!frame || radarImageCache.value[frame.fileName]) return
        radarImageCache.value[frame.fileName] = await downloadRadarFile({ filePath: frame.fileName })
        return
      }
      if (isConvectionImageProduct.value) {
        const file = convectionProductFiles.value[filePath]
        if (!file) return
        const cacheKey = `${file.prodCode}_${file.ptime}_${file.filePath}`
        if (convectionProductImageCache.value[cacheKey]) return
        convectionProductImageCache.value[cacheKey] = await downloadScmocGridFile({
          ptime: file.ptime,
          filePath: file.filePath,
        })
        return
      }
      if (isConvectionGrbProduct.value) {
        const file = grbProductFiles.value[filePath]
        if (!file) return
        const cacheKey = `${file.prodCode}_${file.ptime}_${file.filePath}`
        if (grbProductImageCache.value[cacheKey]) return
        grbProductImageCache.value[cacheKey] = await downloadGrbGridFile({
          ptime: file.ptime,
          filePath: file.filePath,
        })
      }
    } catch {
      // 预热失败不影响正常播放，下一帧仍会自己拉取
    }
  }

  /**
   * 雷达外推：拉要素文件列表建时间轴。
   *
   * 返回的是灰度 PNG（组合反射率 Cref），真正的时间轴刻度要按 ptime + validTime
   * 换算成预报时刻，同一 ptime 下可能带多个时效，因此键用 `${ptime}_${validTime}`。
   */
  async function loadConvectionRadarForecastTimeline() {
    if (!isConvectionRadarForecast.value) return null

    const requestSelection = currentSelection.value
    mapRenderData.value.loading = true
    mapRenderData.value.error = null
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null

    try {
      const response = await getRadarForecastFileList({
        prodCode: RADAR_FORECAST_PROD_CODE,
        limitCnt: 100,
        dataFormat: 'json',
      })
      if (requestSelection !== currentSelection.value) return null
      // 列表接口的 DS 就是数组本身（与雷达实况的 DS.DS 不同）
      const list: RadarForecastFile[] = Array.isArray(response?.DS)
        ? response.DS
        : (Array.isArray((response?.DS as any)?.DS) ? (response.DS as any).DS : [])

      const frames: Record<string, ConvectionRadarForecastFrame> = {}
      const labels: Array<{ dateTime: string; filePath: string }> = []
      list.forEach((item) => {
        const filePath = String(item?.filePath ?? '').trim()
        const ptime = String(item?.ptime ?? '').replace(/\D/g, '').slice(0, 14)
        if (!filePath || ptime.length !== 14) return
        const validTime = Number(item?.validTime) || 0
        const key = `${ptime}_${validTime}`
        if (frames[key]) return
        const observe = dayjs(
          `${ptime.slice(0, 4)}-${ptime.slice(4, 6)}-${ptime.slice(6, 8)} `
          + `${ptime.slice(8, 10)}:${ptime.slice(10, 12)}:${ptime.slice(12, 14)}`,
        )
        if (!observe.isValid()) return
        frames[key] = { ptime, filePath, validTime }
        // 外推图展示的是预报时刻，而不是起报时刻
        labels.push({
          dateTime: observe.add(validTime, 'minute').format('YYYY-MM-DD HH:mm:ss'),
          filePath: key,
        })
      })

      radarForecastFrames.value = frames
      labels.sort((a, b) => a.dateTime.localeCompare(b.dateTime))
      setTimelineLabels(labels)
      mapRenderData.value.lastUpdateTime = new Date().toISOString()
      if (!labels.length) {
        mapRenderData.value.error = '雷达外推暂无数据'
        return timeline.value.labels
      }
      await refreshMapData()
      return timeline.value.labels
    } catch (error: any) {
      radarForecastFrames.value = {}
      setTimelineLabels([])
      mapRenderData.value.gridData = null
      mapRenderData.value.error = error?.response?.data?.returnMessage
        || error?.message
        || '雷达外推数据加载失败'
      console.error('Failed to load radar forecast timeline:', error)
      return null
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /** 按当前产品模式（0-2h 实况 / 0-24h 预报）重建强对流帧与时间轴 */
  function rebuildConvectionData() {
    const riskType = CONVECTION_RISK_TYPES[currentOptionIndex.value] ?? 'composite'
    // 风险栏 0-24h 预报只认告警三接口的数据，未取到就留空由调用方提示
    const useAlarmSource = isConvectionRiskFactor.value && productMode.value === 'forecast'
    const liveAlarmRender = convectionLiveAlarmSource.value
      ? buildConvectionLiveAlarmRenderData(convectionLiveAlarmSource.value)
      : null
    // 风险栏 0-2h 实况优先用实况告警两接口；接口不可用时退回短临告警，保证地图仍有数据
    const useLiveAlarmSource = isConvectionRiskFactor.value && productMode.value === 'live'
    const renderData = useAlarmSource
      ? (convectionAlarmSource.value ? buildConvectionAlarmRenderData(convectionAlarmSource.value) : null)
      : useLiveAlarmSource
        ? (liveAlarmRender ?? buildConvectionRenderData(convectionSource.value, 'live', riskType))
        : buildConvectionRenderData(convectionSource.value, productMode.value, riskType)
    if (!isConvectionRiskView.value) return renderData
    mapRenderData.value.convectionData = renderData
    mapRenderData.value.gridData = null
    mapRenderData.value.colorConfig = null
    mapRenderData.value.error = renderData ? null : '强对流风险暂无数据'
    setTimelineLabels(renderData?.timeline ?? [])
    mapRenderData.value.lastUpdateTime = new Date().toISOString()
    return renderData
  }

  /** 获取当前 SCMOC 产品的最新起报时次及其全部有效时效 */
  async function loadConvectionProductTimeline() {
    const prodCode = currentScmocProdCode.value
    const requestSelection = currentSelection.value
    if (!prodCode) return

    mapRenderData.value.loading = true
    mapRenderData.value.error = null
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null

    try {
      const fileListRequestParams = {
        prodCode,
        limitCnt: 50,
        dataType: 'png',
        dataFormat: 'json',
      } as const
      if (prodCode.endsWith('-PRO') || prodCode.endsWith('-VAL')) {
        console.log(
          '[SCMOC] 文件列表接口请求参数 getNafpNwfdScmocOfGridEleTimeListByTimeRange:',
          fileListRequestParams,
        )
      }
      const response = await getScmocGridFileList(fileListRequestParams)
      if (
        requestSelection !== currentSelection.value
        || prodCode !== currentScmocProdCode.value
      ) {
        return
      }

      const files = Array.isArray(response.DS) ? response.DS : []
      const ptimeValues = files
        .map((item) => item.ptime)
        .filter((ptime) => /^\d{14}$/.test(ptime))
        .sort()
      const latestPtime = ptimeValues[ptimeValues.length - 1]
      // 时间轴统一按 24 小时窗口展示：要素预报（SCMOC-RAT / SCMOC-SMG）服务端
      // 虽然给到 72 小时，但跨 3 天排刻度太长，截在 24 小时内更符合「逐 1 小时」的预期
      const latestFiles = files
        .filter((item) => item.ptime === latestPtime && Number(item.validTime) >= 1 && Number(item.validTime) <= 24)
        .sort((a, b) => Number(a.validTime) - Number(b.validTime))

      // 只保留「当前时刻及以后」的有效时次：3 小时间隔产品的最新起报常常已过去几个时次，
      // 若把过期时次排在最前，进页面就会停在过期帧；全部过期时退回完整列表，避免时间轴为空
      const currentHour = dayjs().startOf('hour')
      const isUpcoming = (dateTime: string) => {
        const validTime = dayjs(dateTime)
        return validTime.isValid() && !validTime.isBefore(currentHour)
      }

      if (SCMOC_GRADED_PROD_CODES.has(prodCode)) {
        // 暴雨 SCMOC-RAT / 大风 SCMOC-SMG 的要素预报服务端只给 3 小时间隔
        // （validTime 3、6、9…72），拿不到逐小时产品；这里仍按逐 1 小时打刻度，
        // 没有产品的整点用占位键留空帧，refreshMapData 会把它渲染成空图。
        const maxValidTime = Math.max(...latestFiles.map((item) => Number(item.validTime)))
        const fileByValidTime = new Map(
          latestFiles.map((item) => [Number(item.validTime), item]),
        )
        const hourlyTicks = Array.from({ length: maxValidTime }, (_, index) => index + 1)
          .map((hour) => {
            const file = fileByValidTime.get(hour)
            return {
              dateTime: formatScmocValidTime(latestPtime, hour),
              filePath: file ? file.filePath : buildEmptyScmocHourKey(latestPtime, hour),
            }
          })
        const upcomingTicks = hourlyTicks.filter((item) => isUpcoming(item.dateTime))
        const timelineLabels = upcomingTicks.length ? upcomingTicks : hourlyTicks

        convectionProductFiles.value = Object.fromEntries(
          latestFiles.map((item) => [item.filePath, item]),
        )
        setTimelineLabels(timelineLabels)
        // 逐小时刻度里混着空档，默认落在第一个真正有产品的整点上，避免进页面就是空图
        const firstAvailableIndex = timelineLabels.findIndex(
          (item) => !isEmptyScmocHourKey(item.filePath),
        )
        if (firstAvailableIndex > 0) {
          timeline.value.currentIndex = firstAvailableIndex
          timeline.value.currentLabel = timelineLabels[firstAvailableIndex]
        }
        await refreshMapData()
        return
      }

      const upcomingFiles = latestFiles.filter((item) => isUpcoming(
        formatScmocValidTime(item.ptime, item.validTime),
      ))
      const timelineFiles = upcomingFiles.length ? upcomingFiles : latestFiles

      convectionProductFiles.value = Object.fromEntries(
        timelineFiles.map((item) => [item.filePath, item]),
      )
      setTimelineLabels(timelineFiles.map((item) => ({
        dateTime: formatScmocValidTime(item.ptime, item.validTime),
        filePath: item.filePath,
      })))

      if (!timelineFiles.length) {
        mapRenderData.value.error = '当前强对流产品暂无可用时次'
        return
      }

      await refreshMapData()
    } catch (error: any) {
      if (requestSelection !== currentSelection.value) return
      convectionProductFiles.value = {}
      setTimelineLabels([])
      mapRenderData.value.error = error.message || '强对流产品时次加载失败'
      console.error('Failed to load convection product timeline:', error)
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /**
   * 首页「云量 · 逐小时」时间轴：走新能源页已验证有真实数据的签名接口
   * SCMOC-ECT01；按最新起报时间 + 时效（小时）生成逐小时刻度。
   */
  async function loadHomeCloudTimeline() {
    const requestSelection = currentSelection.value
    mapRenderData.value.loading = true
    mapRenderData.value.error = null
    try {
      const response = await getScmocCloudFileList({ prodCode: HOME_CLOUD_PROD_CODE, limitCnt: 1000 })
      if (requestSelection !== currentSelection.value) return
      const allFiles = (Array.isArray(response.DS) ? response.DS : [])
        .filter((item) => /^\d{14}$/.test(item.ptime || ''))
        .filter((item) => Number.isFinite(Number(item.validTime)))
        .sort((a, b) => a.ptime.localeCompare(b.ptime) || Number(a.validTime) - Number(b.validTime))
      if (!allFiles.length) {
        setTimelineLabels([])
        homeCloudFiles.value = {}
        mapRenderData.value.error = '暂无云量预报数据'
        return
      }
      const latestPtime = allFiles[allFiles.length - 1].ptime
      const latestFiles = allFiles.filter((item) => item.ptime === latestPtime)
      const now = baseTime.value
      const futureFiles = latestFiles.filter((item) => {
        const validAt = dayjs(formatScmocValidTime(item.ptime, Number(item.validTime)))
        return !validAt.isBefore(now.startOf('hour'))
      })
      const timelineFiles = futureFiles.length ? futureFiles : latestFiles.slice(-24)
      const timelineLabels = timelineFiles.map((item) => ({
        dateTime: formatScmocValidTime(item.ptime, Number(item.validTime)),
        filePath: item.filePath,
      }))
      homeCloudFiles.value = timelineFiles.reduce<Record<string, NafpGridFile>>((acc, item) => {
        acc[item.filePath] = item
        return acc
      }, {})
      setTimelineLabels(timelineLabels)
      await refreshMapData()
    } catch (error: any) {
      setTimelineLabels([])
      homeCloudFiles.value = {}
      const message = error?.message || '云量预报数据加载失败'
      mapRenderData.value.error = message
      ElMessage.error(message)
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /**
   * 获取 GRB_BJT_PLUS 实况产品（暴雨 RAIN / 大风 WIND）的逐时时间轴。
   * 服务端实况数据存在滞后（实测可滞后 1 天以上），因此按 7 天窗口回捞，
   * 再截取最新的若干时次；实况取最新时次作为当前帧，时间轴从旧到新排列。
   */
  async function loadGrbProductTimeline() {
    /** 服务端实况数据滞后可达 1 天以上，按 7 天窗口回捞再截取最新时次 */
    const lookbackDays = 7
    /** 时间轴最多展示的帧数（逐小时） */
    const maxFrames = 24
    const prodCode = currentGrbProdCode.value
    const requestSelection = currentSelection.value
    if (!prodCode) return

    mapRenderData.value.loading = true
    mapRenderData.value.error = null
    mapRenderData.value.gridData = null
    mapRenderData.value.convectionData = null

    try {
      const response = await getGrbGridFileList({
        prodCode,
        startTime: baseTime.value.subtract(lookbackDays, 'day').format('YYYYMMDDHH0000'),
        endTime: baseTime.value.format('YYYYMMDDHHmmss'),
        limitCnt: 100,
        dataType: 'png',
        dataFormat: 'json',
      })
      if (
        requestSelection !== currentSelection.value
        || prodCode !== currentGrbProdCode.value
      ) {
        return
      }

      const allFiles = (Array.isArray(response.DS) ? response.DS : [])
        .filter((item) => /^\d{14}$/.test(item.ptime))
        .sort((a, b) => a.ptime.localeCompare(b.ptime))
      // 实况数据可能滞后，只保留最新的 maxFrames 个时次，避免时间轴过长
      const latestFiles = allFiles.slice(-maxFrames)

      grbProductFiles.value = Object.fromEntries(
        latestFiles.map((item) => [item.filePath, item]),
      )
      setTimelineLabels(latestFiles.map((item) => ({
        dateTime: formatGrbPtime(item.ptime),
        filePath: item.filePath,
      })))

      if (!latestFiles.length) {
        mapRenderData.value.error = '当前实况产品暂无可用时次'
        return
      }

      await refreshMapData()
    } catch (error: any) {
      if (requestSelection !== currentSelection.value) return
      grbProductFiles.value = {}
      setTimelineLabels([])
      mapRenderData.value.error = error.message || '实况产品时次加载失败'
      console.error('Failed to load GRB product timeline:', error)
    } finally {
      mapRenderData.value.loading = false
    }
  }

  /**
   * 根据当前要素从接口获取色标，并按当前 ele 匹配 alias。
   * 若没有 alias 匹配项，则使用该 category 返回的第一条色标。
   */
  async function loadCurrentColorConfig() {
    const requestSerial = ++colorConfigRequestSerial
    const requestProductMode = productMode.value
    const requestSelection = currentSelection.value
    // GRB_BJT_PLUS 实况网格按要素 ele（暴雨 R / 大风 EXMAXWINDV）取用常规色标，不在此排除
    if (isConvectionRiskView.value || isConvectionImageProduct.value || isConvectionRadarLive.value
      || isConvectionRadarForecast.value) {
      setColorConfig(null)
      return null
    }
    const category = currentFactor.value.type
    const ele = currentGridEle.value
    if (!category || !ele) {
      setColorConfig(null)
      return null
    }

    try {
      let list = colorConfigCache.value[category]
      if (!list) {
        const response = await seBiaoByCategory({ category })
        list = normalizeSebiaoList(response.DS)
        colorConfigCache.value[category] = list
      }
      if (
        requestSerial !== colorConfigRequestSerial
        || requestProductMode !== productMode.value
        || requestSelection !== currentSelection.value
        || category !== currentFactor.value.type
        || ele !== currentGridEle.value
      ) {
        return null
      }

      const matched = pickSebiaoConfig(list, ele)
      const config = buildMapColorConfig(matched, ele)
      setColorConfig(config)
      return config
    } catch (error) {
      if (requestSerial !== colorConfigRequestSerial) return null
      console.error('色标配置加载失败:', error)
      setColorConfig(null)
      return null
    }
  }

  /**
   * 要素预报（暴雨 SCMOC-RAT / 大风 SCMOC-SMG）套用实况分级色标。
   *
   * 这两个产品的格点值是「出现 / 不出现」编码（出现处 63 / 61，不出现 -1），
   * 与实况 GRB 产品共用 seBiaoByCategory 的同一份分级色标，让图例呈现 mm / m·s⁻¹ 刻度、
   * 配色与实况完全一致：出现处落在最高档，不出现处落在最低档。
   * 取不到接口色标时返回 null，由调用方保留本地两色占位配置。
   */
  async function loadScmocGradedColorConfig(prodCode: string) {
    const target = SCMOC_GRADED_SEBIAO_TARGET[prodCode]
    if (!target) return null

    try {
      let list = colorConfigCache.value[target.category]
      if (!list) {
        const response = await seBiaoByCategory({ category: target.category })
        list = normalizeSebiaoList(response.DS)
        colorConfigCache.value[target.category] = list
      }
      const matched = pickSebiaoConfig(list, target.ele)
      return buildMapColorConfig(matched, target.ele)
    } catch (error) {
      console.error('要素预报分级色标加载失败:', error)
      return null
    }
  }

  /**
   * 清除缓存
   * keyPrefixes 为空时全清；传入前缀时只清相关产品/要素，保留其余帧的解析结果
   */
  const pruneRecordByPrefix = (record: Record<string, any>, prefixes: string[]) => {
    if (!prefixes.length) return
    for (const key of Object.keys(record)) {
      if (prefixes.some((prefix) => key.startsWith(prefix))) delete record[key]
    }
  }

  const clearParsedGridCache = (keyPrefixes: string[] = []) => {
    if (!keyPrefixes.length) {
      parsedGridCache.value = {}
      return
    }
    const next: Record<string, any> = {}
    for (const [key, value] of Object.entries(parsedGridCache.value)) {
      if (!keyPrefixes.some((prefix) => key.startsWith(prefix))) next[key] = value
    }
    parsedGridCache.value = next
  }

  function clearCache(keyPrefixes: string[] = []) {
    if (!keyPrefixes.length) {
      dataCache.value = {}
    } else {
      const next: Record<string, any> = {}
      for (const [key, value] of Object.entries(dataCache.value)) {
        if (!keyPrefixes.some((prefix) => key.startsWith(prefix))) next[key] = value
      }
      dataCache.value = next
    }
    clearParsedGridCache(keyPrefixes)
  }

  /**
   * 清除错误
   */
  function clearError() {
    mapRenderData.value.error = null
  }

  // ==================== 初始化 ====================

  /**
   * 初始化时间轴数据
   */
  async function initTimeline(initialLabels: Array<{ dateTime: string; filePath: string }>) {
    setTimelineLabels(initialLabels)
    await refreshMapData()
  }

  function getForecastMapTitle(selectedTime: Dayjs) {
    const start = getForecastStartTime(baseTime.value, currentFactor.value.eleDuration[currentOptionIndex.value] || 'H')
    const durationHours = getDurationHours(currentFactor.value.eleDuration[currentOptionIndex.value] || 'H')
    const end = selectedTime
    const startText = end.subtract(durationHours, 'hour').format('YYYY年MM月DD日HH时')
    const endText = end.format('DD日HH时')
    const durationText = durationHours > 1 ? `${durationHours}小时` : ''
    const factorName = `${durationText}${currentFactor.value.name}预报图`
    return `${startText}-${endText} ${factorName}`
  }

  return {
    // 状态
    scene,
    factors,
    productMode,
    isForecastMode,
    isConvectionForecastOption,
    isConvectionRiskFactor,
    isConvectionMode,
    isConvectionRiskView,
    isConvectionLightningLive,
    isConvectionRadarLive,
    isConvectionRadarForecast,
    isHomeCloudProduct,
    isConvectionImageProduct,
    isConvectionCategoricalProduct,
    isConvectionGradedProduct,
    isConvectionGrbProduct,
    currentGrbProdCode,
    currentFactorType,
    currentSelection,
    currentFactor,
    currentOptionIndex,
    currentOption,
    currentGridEle,
    currentConvectionFrame,
    timelineParams,
    stationTimelineParams,
    timeline,
    baseTime,
    mapRenderData,
    isGridStale,
    hasLoadedOnce,
    refreshState,
    dataCache,
    colorConfigCache,
    maptitle,

    // Actions
    setScene,
    setProductMode,
    setTimelineIndex,
    setTimelineLabels,
    refreshMapData,
    manualRefresh,
    setBoundaryData,
    setColorConfig,
    setConvectionWarningData,
    loadConvectionAlarmTimeline,
    loadConvectionLiveAlarmTimeline,
    loadConvectionLightningTimeline,
    loadConvectionRadarTimeline,
    loadConvectionRadarForecastTimeline,
    prefetchTimelineFrame,
    loadConvectionProductTimeline,
    loadHomeCloudTimeline,
    loadGrbProductTimeline,
    loadCurrentColorConfig,
    clearCache,
    clearError,
    initTimeline,
    setFactorOption,
  }
})

function formatScmocValidTime(ptime: string, validTime: number) {
  if (!/^\d{14}$/.test(ptime)) return ''
  const start = dayjs(
    `${ptime.slice(0, 4)}-${ptime.slice(4, 6)}-${ptime.slice(6, 8)} `
      + `${ptime.slice(8, 10)}:${ptime.slice(10, 12)}:${ptime.slice(12, 14)}`,
  )
  return start.add(Number(validTime) || 0, 'hour').format('YYYY-MM-DD HH:mm:ss')
}

/**
 * 要素预报逐小时刻度里「没有产品」的整点占位键。
 *
 * 暴雨 SCMOC-RAT / 大风 SCMOC-SMG 服务端只有 3 小时间隔，逐小时刻度上必然有
 * 空档；这些帧不进 convectionProductFiles，refreshMapData 据此渲染空图。
 */
function buildEmptyScmocHourKey(ptime: string, validTime: number) {
  return `empty_${ptime}_${validTime}`
}

/** 判断时间轴键是否为「空档占位」（要素预报逐小时刻度专用） */
function isEmptyScmocHourKey(filePath: string) {
  return filePath.startsWith('empty_')
}

/** GRB_BJT_PLUS 实况产品：ptime 即实况观测时间，直接格式化 */
function formatGrbPtime(ptime: string) {
  if (!/^\d{14}$/.test(ptime)) return ''
  return dayjs(
    `${ptime.slice(0, 4)}-${ptime.slice(4, 6)}-${ptime.slice(6, 8)} `
      + `${ptime.slice(8, 10)}:${ptime.slice(10, 12)}:${ptime.slice(12, 14)}`,
  ).format('YYYY-MM-DD HH:mm:ss')
}

function getScmocColorConfig(prodCode: string): MapColorConfig {
  // 概率产品（-PRO）用百分比色标
  if (prodCode.endsWith('-PRO')) {
    return {
      ...SCMOC_PROBABILITY_COLOR_CONFIG,
      fieldName: prodCode,
      stops: SCMOC_PROBABILITY_COLOR_CONFIG.stops.map((stop) => ({ ...stop })),
    }
  }

  // 分类产品兜底：暴雨/大风优先套用实况分级色标（见 loadScmocGradedColorConfig），
  // 色标接口取不到时才退回这里的「出现 / 不出现」两色
  const occurColor = SCMOC_OCCUR_COLOR_DEFAULT
  return {
    unit: '',
    fieldName: prodCode,
    stops: [
      { value: -1, color: SCMOC_ABSENT_COLOR },
      { value: 0, color: occurColor },
    ],
  }
}

function normalizeSebiaoList(source: unknown): SebiaoConfigItem[] {
  const list = Array.isArray(source) ? source : []
  return list
    .map((item: any) => ({
      ...item,
      alias: Array.isArray(item?.alias) ? item.alias.map((alias: unknown) => String(alias)) : [],
      unit: item?.unit ? String(item.unit) : '',
      stops: normalizeColorStops(item?.stops),
    }))
    .filter((item) => item.stops.length > 0)
}

function normalizeColorStops(source: unknown): LegendColorStop[] {
  if (!Array.isArray(source)) return []

  return source
    .map((item: any) => ({
      value: Number(item?.value),
      color: String(item?.color || ''),
    }))
    .filter((item) => Number.isFinite(item.value) && Boolean(item.color))
    .sort((a, b) => a.value - b.value)
}

function pickSebiaoConfig(list: SebiaoConfigItem[], ele: string) {
  if (!list.length) return null
  const target = normalizeAlias(ele)
  const matched = list.find((item) => (item.alias || []).some((alias) => normalizeAlias(alias) === target))
  return matched || list[0]
}

function buildMapColorConfig(item: SebiaoConfigItem | null, ele: string): MapColorConfig | null {
  if (!item?.stops?.length) return null

  return {
    fieldName: ele || item.alias?.[0] || 'value',
    unit: item.unit || '',
    alias: item.alias || [],
    stops: item.stops,
  }
}

function normalizeAlias(value: string) {
  return String(value || '').trim().toUpperCase()
}

function buildConvectionRenderData(
  source: ShortTermWarningData | null | undefined,
  mode: ProductMode = 'live',
  riskType: ConvectionRiskType = 'composite',
): ConvectionRenderData | null {
  const sourceRows = Array.isArray(source?.warning) ? source.warning : []
  if (!sourceRows.length) return null

  const rows = sourceRows.map((row) => ({ ...row, hours: getRiskTypeHours(row, riskType) }))
  const endTime = parseConvectionBaseTime(source?.observeTime || source?.time)
  return mode === 'forecast'
    ? buildConvectionForecastFrames(rows, endTime)
    : buildConvectionLiveFrames(rows, endTime)
}

/** 告警时效帧键：同一要素同一时效唯一，与时间轴 filePath 对齐 */
function buildAlarmFrameKey(ele: ConvectionAlarmEle, validTime: number) {
  return `alarm_${ele}_${validTime}`
}

/** 实况告警帧键：同一要素同一实况时间唯一 */
function buildLiveAlarmFrameKey(ele: ConvectionAlarmEle, ptime: string) {
  return `live_alarm_${ele}_${ptime}`
}

/**
 * 从升序的实况时间列表里挑出 0-2h 窗口内的时次：
 * 取最新时次往前 CONVECTION_LIVE_WINDOW_MINUTES 分钟，最多 CONVECTION_LIVE_MAX_FRAMES 个。
 */
function pickConvectionLivePtimes(ptimeList: string[], latestPtime: string) {
  const latest = parseAlarmPtimeToDayjs(latestPtime)
  if (!latest) return [latestPtime]

  const windowStart = latest.subtract(CONVECTION_LIVE_WINDOW_MINUTES, 'minute')
  const inWindow = ptimeList.filter((ptime) => {
    const time = parseAlarmPtimeToDayjs(ptime)
    return time ? !time.isBefore(windowStart) && !time.isAfter(latest) : false
  })
  if (!inWindow.length) return [latestPtime]
  // 时间列表口径变化（如超过 12 个时次）时只保留最近的若干帧，避免请求过多
  return inWindow.slice(-CONVECTION_LIVE_MAX_FRAMES)
}

/** 起报/实况时间 yyyyMMddHHmmss → dayjs，解析失败返回 null */
function parseAlarmPtimeToDayjs(ptime: string) {
  if (!/^\d{14}$/.test(ptime)) return null
  const time = dayjs(
    `${ptime.slice(0, 4)}-${ptime.slice(4, 6)}-${ptime.slice(6, 8)} `
      + `${ptime.slice(8, 10)}:${ptime.slice(10, 12)}:${ptime.slice(12, 14)}`,
  )
  return time.isValid() ? time : null
}

/** 强对流告警（预报）数据转为渲染帧：每个时效一帧，地区键 → 风险等级 */
function buildConvectionAlarmRenderData(source: ConvectionAlarmSource): ConvectionRenderData | null {
  const timeline = source.validTimes.map((validTime) => ({
    dateTime: formatAlarmValidTime(source.ptime, validTime),
    filePath: buildAlarmFrameKey(source.ele, validTime),
  }))
  if (!timeline.length) return null

  return {
    observeTime: formatAlarmPtime(source.ptime),
    timeline,
    frames: source.frames,
  }
}

/** 强对流告警（实况）数据转为渲染帧：实况时间列表里 0-2h 窗口内的每个时次一帧 */
function buildConvectionLiveAlarmRenderData(source: ConvectionLiveAlarmSource): ConvectionRenderData | null {
  const entries = source.ptimes
    .map((ptime) => ({
      ptime,
      dateTime: formatAlarmPtime(ptime),
      filePath: buildLiveAlarmFrameKey(source.ele, ptime),
    }))
    .filter((item) => Boolean(item.dateTime))
  if (!entries.length) return null

  const timeline = entries.map(({ dateTime, filePath }) => ({ dateTime, filePath }))
  const frames: Record<string, Record<string, ConvectionRiskLevel>> = {}
  entries.forEach(({ ptime, filePath }) => {
    frames[filePath] = source.frames[ptime] ?? {}
  })
  return {
    observeTime: formatAlarmPtime(source.ptime),
    timeline,
    frames,
  }
}

/** 告警地区列表 → 地区键与等级映射；等级 0 也保留，渲染层按低风险（绿色）展示 */
function buildAlarmRiskMap(rows: any[]) {
  const riskMap: Record<string, ConvectionRiskLevel> = {}
  rows.forEach((row) => {
    if (!row || typeof row !== 'object') return
    const risk = normalizeConvectionRisk(pickAlarmRiskValue(row))
    if (!risk) return
    const townKeys = getWarningTownKeys(row as ShortTermWarningTown)
    // 告警接口若只给一个地区名，getWarningTownKeys 也能取到；取不到就忽略这条
    townKeys.forEach((key) => {
      riskMap[key] = risk
    })
  })
  return riskMap
}

/** 告警等级字段：接口约定 1/2，兼容常见的 level / risk / grade / warnLevel 等命名 */
function pickAlarmRiskValue(row: Record<string, any>) {
  const candidates = [
    row.level,
    row.risk,
    row.grade,
    row.warnLevel,
    row.alarmLevel,
    row.warningLevel,
    row.riskLevel,
  ]
  const hit = candidates.find((item) => item !== undefined && item !== null && String(item).trim() !== '')
  return hit
}

/** 起报时间 yyyyMMddHHmmss → 'YYYY-MM-DD HH:mm:ss' */
function formatAlarmPtime(ptime: string) {
  return parseAlarmPtimeToDayjs(ptime)?.format('YYYY-MM-DD HH:mm:ss') ?? ''
}

/** 起报时间 + 时效（分钟）→ 'YYYY-MM-DD HH:mm:ss'，即该时效的预报时刻 */
function formatAlarmValidTime(ptime: string, validTime: number) {
  const start = dayjs(formatAlarmPtime(ptime))
  if (!start.isValid()) return ''
  return start.add(Number(validTime) || 0, 'minute').format('YYYY-MM-DD HH:mm:ss')
}

/**
 * 取指定风险类型的逐时风险：优先读接口约定字段 rainHours / windHours，
 * 接口未提供时退回综合风险，不再伪造数据。
 */
function getRiskTypeHours(row: ShortTermWarningTown, riskType: ConvectionRiskType): ShortTermWarningHour[] {
  const hours = Array.isArray(row.hours) ? row.hours : []
  if (riskType === 'composite') return hours

  const typed = row[`${riskType}Hours`]
  if (Array.isArray(typed) && typed.length) return typed

  return hours
}

/** 0-2h 实况：最近 110 分钟按 10 分钟出 12 帧，取各站当前实况风险 */
function buildConvectionLiveFrames(rows: ShortTermWarningTown[], endTime: Dayjs): ConvectionRenderData {
  const startTime = endTime.subtract(110, 'minute')
  const timeline = Array.from({ length: 12 }, (_, index) => {
    const time = startTime.add(index * 10, 'minute')
    return {
      dateTime: time.format('YYYY-MM-DD HH:mm:ss'),
      filePath: `convection_${time.format('YYYYMMDDHHmm00')}`,
    }
  })
  const baseRiskMap = buildConvectionRiskMap(rows)
  const frames = timeline.reduce<Record<string, Record<string, ConvectionRiskLevel>>>((result, item) => {
    result[item.filePath] = { ...baseRiskMap }
    return result
  }, {})

  return {
    observeTime: endTime.format('YYYY-MM-DD HH:mm:ss'),
    timeline,
    frames,
  }
}

/** 0-24h 预报：按接口 hours[] 的时间逐小时出帧 */
function buildConvectionForecastFrames(rows: ShortTermWarningTown[], endTime: Dayjs): ConvectionRenderData | null {
  const frames: Record<string, Record<string, ConvectionRiskLevel>> = {}
  const frameTimeMap = new Map<string, Dayjs>()
  // 只取当前整点之后的未来 24 小时（逐小时），不含“当前实况”那一档
  const futureStart = endTime.startOf('hour')
  const futureEnd = futureStart.add(24, 'hour')

  rows.forEach((row) => {
    const townKeys = getWarningTownKeys(row)
    const hours = Array.isArray(row.hours) ? row.hours : []
    if (!townKeys.length || !hours.length) return

    hours.forEach((hour) => {
      const time = parseConvectionHourTime(hour.time, endTime)
      if (!time || !time.isAfter(futureStart) || time.isAfter(futureEnd)) return

      const filePath = `convection_${time.format('YYYYMMDDHH0000')}`
      const frame = frames[filePath] ?? (frames[filePath] = {})
      const risk = normalizeConvectionRisk(hour.risk)
      townKeys.forEach((key) => {
        frame[key] = risk
      })
      frameTimeMap.set(filePath, time)
    })
  })

  const timeline = Array.from(frameTimeMap.entries())
    .sort((a, b) => a[1].valueOf() - b[1].valueOf())
    .map(([filePath, time]) => ({
      dateTime: time.format('YYYY-MM-DD HH:mm:ss'),
      filePath,
    }))

  if (!timeline.length) return null

  return {
    observeTime: endTime.format('YYYY-MM-DD HH:mm:ss'),
    timeline,
    frames,
  }
}

/** hours[].time 可能是完整时间，也可能只是 "14:00"，后者按实况日期补全 */
function parseConvectionHourTime(value: unknown, endTime: Dayjs): Dayjs | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null

  const full = dayjs(raw)
  if (full.isValid()) return full

  const shortMatch = raw.match(/^(\d{1,2}):(\d{2})$/)
  if (!shortMatch) return null

  let time = endTime
    .hour(Number(shortMatch[1]))
    .minute(Number(shortMatch[2]))
    .second(0)
    .millisecond(0)
  if (time.isBefore(endTime.subtract(12, 'hour'))) time = time.add(1, 'day')
  return time
}

function parseConvectionBaseTime(value?: string) {
  const parsed = dayjs(value)
  const time = parsed.isValid() ? parsed : dayjs()
  const minute = Math.floor(time.minute() / 10) * 10
  return time.minute(minute).second(0).millisecond(0)
}

function buildConvectionRiskMap(rows: ShortTermWarningTown[]) {
  const riskMap: Record<string, ConvectionRiskLevel> = {}

  rows.forEach((row) => {
    const risk = normalizeConvectionRisk(row.hours?.[0]?.risk ?? row.risk ?? row.level)
    getWarningTownKeys(row).forEach((key) => {
      riskMap[key] = risk
    })
  })

  return riskMap
}

function getWarningTownKeys(row: ShortTermWarningTown) {
  return [
    row.town,
    row.name,
    row.townName,
    row.NAME,
    row.TOWN,
    row.adcode,
    row.adminCode,
    row.townCode,
    row.code,
  ]
    .map(normalizeConvectionKey)
    .filter(Boolean)
}

/**
 * 告警等级归一：接口约定 level 2 = 红色、1 = 黄色。
 * 0 / 低风险 / 未返回统一归一为 0，由渲染层按低风险（绿色）展示。
 */
function normalizeConvectionRisk(value: unknown): ConvectionRiskLevel {
  const text = String(value ?? '').trim()
  if (!text) return 0

  const lower = text.toLowerCase()
  // 兼容 2 / '2' / '2级' / red / 红色 / 高风险 等写法
  if (text.startsWith('2') || lower === 'red' || lower === 'high' || text.includes('高') || text.includes('红')) return 2
  if (text.startsWith('1') || lower === 'yellow' || lower === 'middle' || lower === 'moderate' || text.includes('中') || text.includes('黄')) return 1
  return 0
}

function normalizeConvectionKey(value: unknown) {
  return String(value ?? '').trim()
}

function getForecastTimeRange(time: Dayjs, duration: string) {
  const start = getForecastStartTime(time, duration)
  const durationHours = getDurationHours(duration)
  const end = duration === 'D' || duration === '24H'
    ? start.add(23, 'day')
    : start.add(durationHours * 23, 'hour')

  return {
    startTime: start.format('YYYYMMDDHH0000'),
    endTime: end.format('YYYYMMDDHH0000'),
  }
}

function getForecastStartTime(time: Dayjs, duration: string) {
  if (duration === 'H') return time.startOf('hour')
  if (duration === 'D' || duration === '24H') return time.startOf('hour')

  // 预报产品按最近完成的 3 小时时段作为起报时间：0-2、3-5、6-8...
  // 例如当前 15 时，最近完成时段为 12-14，起报时间取 14 时。
  const completedCycleEnd = time.subtract(1, 'hour')
  const cycleEndHour = Math.floor(completedCycleEnd.hour() / 3) * 3 + 2
  const result = completedCycleEnd.hour(cycleEndHour).minute(0).second(0).millisecond(0)
  // 凌晨 01:00–02:59 时 completedCycleEnd 落到当日 00:xx，算出的 02:00 会晚于当前时间，回退到前一日 23:00
  return result.isAfter(time) ? result.subtract(3, 'hour') : result
}

function getDurationHours(duration: string) {
  if (duration === 'D' || duration === '24H') return 24
  if (duration.endsWith('H')) return Number(duration.replace('H', '')) || 1
  return 1
}
