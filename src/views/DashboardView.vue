<template>
  <div class="screen-root">
    <div class="dashboard">
      <div class="app-layer" :class="{ 'map-fullscreen': layoutStore.isMapFullscreen, 'convection-no-right': store.isConvectionMode }"
        v-if="initData">
        <TopHeader />
        <LeftSidebar :factors="store.factors" :forecast-text="initData.forecastText" :short-forecast-text="initData.shortForecast"
          :medium-forecast-text="mediumForecastText" :short-update-time="shortUpdateTime" :medium-update-time="mediumUpdateTime"
          :days="initData.forecastDays" :convection="store.isConvectionMode" />
        <MapStage :title="initData.mapTitle" :query-placeholder="initData.queryPlaceholder" :toolbar="initData.toolbar"
          :active-toolbar="initData.activeToolbar" :layer-groups="initData.layerGroups" :timeline="initData.timeline"
          :warnings="mapWarnings" />
        <!-- 强对流页面暂时不需要右侧栏，地图横向铺满；v-if 关闭渲染，恢复时去掉 v-if 即可 -->
        <RightSidebar v-if="!store.isConvectionMode" :warning="initData.warning" :similar-days="initData.similarDays"
          :similar-date="similarDate"
          :material-tabs="initData.materialTabs" :material-files="initData.materialFiles"
          :days="initData.forecastDays"
          :important-info-text="initData.importantInfoText"
          :warning-tabs="initData.warningSummary?.tabs"
          :warning-rows="initData.warningSummary?.rows"
          :warning-severity-rows="initData.warningSummary?.severityRows"
          :convection="store.isConvectionMode"
          @preview-material="handlePreviewMaterial" />
        <PdfPreviewDialog
          v-model="pdfPreviewVisible"
          :file="previewFile"
          :files="initData.materialFiles"
          :tabs="initData.materialTabs"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import TopHeader from '../components/common/TopHeader.vue'
import LeftSidebar from '../components/left/LeftSidebar.vue'
import MapStage from '../components/center/MapStage.vue'
import RightSidebar from '../components/right/RightSidebar.vue'
import PdfPreviewDialog from '../components/common/PdfPreviewDialog.vue'
import rawMock from '../mock/dashboard.json'
import { computed, onActivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { getTimeList, hzSmailDay, getDqByHz, getLongWeaHz, getShortTermWarning, getTyphoonReportList, getThreeHourWea, getShortWea, getImpWea, getWarningReleaseStatistics, getEffectiveWarningSignals } from '@/api/weather'
import type { DashboardMock, MaterialFile } from '../types/dashboard'
import { summarizeWarningAreas } from '@/utils/warningArea'
import type { WarningAreaSource } from '@/utils/warningArea'
import { toIndustryWarnings, type IndustryWarning } from '@/utils/industryWarnings'
import { ElMessage } from 'element-plus'
import { useLayoutStore, useMapStore, useLayerToolbarStore, useWarningStore, useFactorAnalysisStore } from '@/store'
import dayjs from 'dayjs'
import { useRoute } from 'vue-router'

const store = useMapStore()
const layoutStore = useLayoutStore()
const layerToolbarStore = useLayerToolbarStore()
const warningStore = useWarningStore()
const factorAnalysisStore = useFactorAnalysisStore()
const route = useRoute()
const industryWarnings = ref<IndustryWarning[]>([])

/** 首页地图同时显示气象预警与行业预警信号，按信号标识去重 */
const mapWarnings = computed(() => {
  const seen = new Set<string>()
  return [...warningStore.warnings, ...industryWarnings.value].filter((item) => {
    const identifier = String(item.identifier || '').trim()
    if (!identifier) return true
    if (seen.has(identifier)) return false
    seen.add(identifier)
    return true
  })
})

const loadIndustryWarnings = async () => {
  try {
    const response = await getEffectiveWarningSignals({
      inCludeCancel: true,
      isChildren: true,
      includeExternal: false,
    })
    industryWarnings.value = toIndustryWarnings(response?.DS)
  } catch (error) {
    industryWarnings.value = []
    console.warn('[DashboardView] 行业预警信号加载失败，地图仅显示气象预警', error)
  }
}

const initData = ref(rawMock as unknown as DashboardMock)
const similarDate = ref('相似日')
/** 短期预报正文（接口 getShortWea 组装），为空时 LeftSidebar 回退解析 forecastText */
const mediumForecastText = ref('')
/** 短临/短期两个面板各自接口返回的更新时间 */
const shortUpdateTime = ref('')
const mediumUpdateTime = ref('')
// 长天气现象及降水类型优先，避免被其中的短词或背景天气截获。
const weatherIconCodes: Array<[string, number]> = [
  ['雷阵雨并伴有冰雹', 5],
  ['雷阵雨', 4],
  ['雷', 4],
  ['大暴到特大暴雨', 25],
  ['暴到大暴雨', 24],
  ['大到暴雨', 23],
  ['中到大雨', 22],
  ['小到中雨', 21],
  ['特大暴雨', 12],
  ['大暴雨', 11],
  ['暴雨', 10],
  ['大雨', 9],
  ['中雨', 8],
  ['小雨', 7],
  ['阵雨', 3],
  ['冻雨', 19],
  ['雨夹雪', 6],
  ['雨', 7],
  ['大到暴雪', 28],
  ['中到大雪', 27],
  ['小到中雪', 26],
  ['暴雪', 17],
  ['大雪', 16],
  ['中雪', 15],
  ['小雪', 14],
  ['阵雪', 13],
  ['雪', 14],
  ['强沙尘暴', 31],
  ['沙尘暴', 20],
  ['浮尘', 29],
  ['扬沙', 30],
  ['雾', 18],
  ['霾', 53],
  ['阴', 2],
  ['多云', 1],
  ['晴', 0],
]

function findWeatherIcon(text: string) {
  const t = String(text || '')
  return weatherIconCodes.find(([name]) => t.includes(name))
}

/** 把接口长句（如「阴有时有小雨」「下午到夜里中雨」）归一为短天气现象词，避免面板列内换行挤压 */
function normalizeWeatherText(text: string): string {
  const t = String(text || '')
  const match = findWeatherIcon(t)
  if (match) {
    if (match[0] === '雷') return '雷阵雨'
    if (match[0] === '雨') return '小雨'
    return match[0]
  }
  return t.trim().slice(0, 4) || '多云'
}
/** 风向长句（如「西北风到偏东风」「偏东风转东北风」）归一为单个短风向，避免列内挤压 */
function normalizeWindText(text: string): string {
  const t = String(text || '').trim()
  if (!t) return ''
  const m = t.match(/偏?[东西南北]{1,2}风|[东西南北]{1,2}风/)
  return m ? m[0] : t.split(/[转到，,]/)[0].trim().slice(0, 4)
}
/** 天气文字 -> 中国气象 ww 代码，用于本地生成图标 URL */
function weatherIconCode(text: string): number {
  return findWeatherIcon(text)?.[1] ?? 1
}
/** 按天气文字与时段生成 smart.zj121.com 图标 URL（与 mock 图标体系一致） */
function weatherIconUrl(text: string, period: 'day' | 'night'): string {
  const folder = period === 'day' ? '08' : '20'
  return `https://smart.zj121.com/static/ww_icons/fcst_ruler/type5/${folder}/${weatherIconCode(text)}.png`
}
const pdfPreviewVisible = ref(false)
const previewFile = ref<MaterialFile | null>(null)
let timelineRequestSerial = 0
/** 场景/要素切换 watcher 的请求序号：避免旧 watcher 的异步结果覆盖新选择 */
let watcherRequestSerial = 0

/**
 * 轻量防抖：仓库暂无 src/utils/asyncUtils.ts，按约定在此文件内本地实现。
 * 若后续其他 agent 创建了共享 debounce，可替换为 import { debounce } from '@/utils/asyncUtils'。
 */
function debounce<T extends (...args: any[]) => void>(fn: T, wait: number) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const debounced = (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      fn(...args)
    }, wait)
  }
  debounced.cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  return debounced
}

interface TyphoonReportItem {
  fileName?: string
  typhoonNo?: string
  reportTime?: string
  fileUrl?: string
}

/** 预警接口里不属于气象预警信号的灾种名，右侧「湖州气象预警」列表不展示 */
const EXCLUDED_WARNING_NAMES = ['风险']

/** 灾种名：接口优先给 info.disaName，其次 display_type_name */
const readWarningName = (item: any) =>
  String(item?.info?.disaName || item?.display_type_name || '').trim()

const isExcludedWarning = (name: string) =>
  !!name && EXCLUDED_WARNING_NAMES.some((word) => name.includes(word))

const handlePreviewMaterial = (file: MaterialFile) => {
  if (!file.pdfUrl && !file.filePath) {
    ElMessage.warning('当前材料暂无可预览 PDF')
    return
  }

  previewFile.value = file
  pdfPreviewVisible.value = true
}
// 时间轴获取
const isTimelineRequestCurrent = (serial: number, productMode: string, selection: string) => (
  serial === timelineRequestSerial
  && productMode === store.productMode
  && selection === store.currentSelection
)

const fetchData = async () => {
  const requestSerial = ++timelineRequestSerial
  const requestProductMode = store.productMode
  const requestSelection = store.currentSelection
  const lightningLive = store.isConvectionLightningLive
  if (lightningLive) {
    // 雷电实况：时间轴固定为最近 24 小时的逐整点刻度，落点由地图控件层按当前时次渲染
    await store.loadConvectionLightningTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    return
  }
  await layerToolbarStore.setConvectionLightning(false)
  if (store.isConvectionRadarLive) {
    // 雷达实况：拉最近帧列表建时间轴，当前帧的 PNG 由 store 按 extent 交给地图层贴图
    await store.loadConvectionRadarTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    if (!initData.value.timeline.length) ElMessage.warning('雷达实况暂无数据')
    return
  }
  if (store.isConvectionRadarForecast) {
    // 雷达外推：文件列表建时间轴，当前帧的灰度图由 store 解析成格点后按 dBZ 色阶渲染
    await store.loadConvectionRadarForecastTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    if (!initData.value.timeline.length) ElMessage.warning('雷达外推暂无数据')
    return
  }
  if (store.isConvectionGrbProduct) {
    await store.loadGrbProductTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    return
  }
  if (store.isConvectionImageProduct) {
    await store.loadConvectionProductTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    return
  }
  if (store.isHomeCloudProduct) {
    await store.loadHomeCloudTimeline()
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    if (!initData.value.timeline.length) ElMessage.warning('云量预报暂无数据')
    return
  }
  if (store.isConvectionRiskView) {
    // 未接入接口的产品（冰雹 等）先给占位提示
    if (store.timelineParams.ele === '') {
      store.setConvectionWarningData(null)
      ElMessage.warning('该产品开发中')
      initData.value.timeline = []
      initData.value.mapTitle = store.maptitle
      return
    }
    if (store.isConvectionRiskFactor && store.productMode === 'forecast') {
      // 0-24h 预报：起报时间 → 时效 → 告警地区，三个接口一次点完
      await store.loadConvectionAlarmTimeline()
      if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
      initData.value.timeline = store.timeline.labels
      initData.value.mapTitle = store.maptitle
      return
    }
    if (store.isConvectionRiskFactor) {
      // 0-2h 实况：实况时间列表 → 窗口内各实况时间的告警地区，两个接口，每时次一帧
      await store.loadConvectionLiveAlarmTimeline()
      if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
      initData.value.timeline = store.timeline.labels
      initData.value.mapTitle = store.maptitle
      if (!initData.value.timeline.length) ElMessage.warning('当前时次暂无强对流实况告警')
      return
    }
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    initData.value.timeline = store.timeline.labels
    initData.value.mapTitle = store.maptitle
    return
  }
  // 判断 ele 参数是否为空字符串
  if (store.timelineParams.ele === '') {
    console.warn('当前要素参数为空，无法获取时间列表')
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    store.initTimeline([])
    ElMessage.warning('该要素还在开发中')
    return
  }
  await getTimeList(store.timelineParams).then((response) => {
    if (!isTimelineRequestCurrent(requestSerial, requestProductMode, requestSelection)) return
    const duration = store.currentFactor.eleDuration[store.currentOptionIndex]
    let timeline = response.DS
    console.log('原始时间列表:', timeline)
    // 根据当前选择的要素和时间跨度过滤时间列表
    if (store.isForecastMode) {
      timeline = filterForecastTimeline(timeline, duration)
    } else if (duration === 'H') {
      // 只要整点数据
      timeline = timeline.filter((item: any) => dayjs(item.dateTime).minute() === 0)
    } else if (duration === 'D' || duration === '24H') {
      // 按天为跨度，取相同小时点的数据（如每天15时）
      if (timeline.length > 0) {
        // 升序排列时用最后一个元素（最新的）
        const latestItem = timeline[timeline.length - 1]
        const targetHour = dayjs(latestItem.dateTime).hour()
        // 过滤出相同小时点的数据
        timeline = timeline.filter((item: any) => dayjs(item.dateTime).hour() === targetHour)
      }
    }
    // 其他跨度（如15MIN、10MIN）不做处理

    initData.value.timeline = timeline
    store.initTimeline(timeline)
  })
}
//短临告警获取

const fetchWaringData = async () => {
  const warningTime = getLatestTenMinuteTime()
  const params = {
    time: warningTime.format('YYYY-MM-DD HH:mm:00'),
    adminCode: '330500'
  }
  try {
    const response = await getShortTermWarning(params)
    const warningData = {
      ...(response.DS || {}),
      observeTime: response.DS?.observeTime || warningTime.format('YYYY-MM-DD HH:mm:00'),
    }
    initData.value.warning = warningData
    store.setConvectionWarningData(warningData)
    if (store.isConvectionRiskView) {
      initData.value.timeline = store.timeline.labels
      initData.value.mapTitle = store.maptitle
    }
    return warningData
  } catch (error) {
    // 内部消化异常：onActivated 等处是 void 调用，避免未处理的 Promise 拒绝
    console.warn('预警接口请求失败:', error)
    return null
  }
}

function getLatestTenMinuteTime() {
  const now = dayjs()
  return now.minute(Math.floor(now.minute() / 10) * 10).second(0).millisecond(0)
}

function mapTyphoonReportFiles(list: TyphoonReportItem[]): MaterialFile[] {
  return list
    .filter((item) => Boolean(item?.fileUrl))
    .map((item) => {
      const reportTime = String(item.reportTime || '')
      const title = item.fileName?.replace(/\.pdf$/i, '') || [item.typhoonNo, reportTime].filter(Boolean).join('_') || '台风报告单'

      return {
        title,
        updateTime: formatTyphoonReportTime(reportTime),
        pdfUrl: item.fileUrl,
        category: '台风报告单',
        type: '台风报告单',
      }
    })
}

function formatTyphoonReportTime(value: string) {
  if (!/^\d{12}$/.test(value)) return value || ''
  return `${value.slice(0, 4)}年${value.slice(4, 6)}月${value.slice(6, 8)}日${value.slice(8, 10)}时${value.slice(10, 12)}分更新`
}
function filterForecastTimeline(timeline: any[], duration: string) {
  const start = parseTimelineParamTime(store.timelineParams.startTime)
  const durationHours = getDurationHours(duration)
  if (!start.isValid()) return timeline

  if (duration === 'D' || duration === '24H') {
    return filterDailyForecastTimeline(timeline, start)
  }

  return timeline
    .filter((item: any) => dayjs(item.dateTime).minute() === 0)
}

function filterDailyForecastTimeline(timeline: any[], start: dayjs.Dayjs) {
  const validTimeline = timeline.filter((item: any) => {
    const current = dayjs(item.dateTime)
    return current.isValid() && current.minute() === 0 && current.isAfter(start)
  })

  if (!validTimeline.length) return []

  const targetHour = dayjs(validTimeline[0].dateTime).hour()
  const dailyMap = new Map<string, any>()

  validTimeline.forEach((item: any) => {
    const current = dayjs(item.dateTime)
    const dayKey = current.format('YYYY-MM-DD')

    if (current.hour() === targetHour && !dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, item)
    }
  })

  return Array.from(dailyMap.values())
}

function parseTimelineParamTime(value: string) {
  const time = String(value || '').replace(/\D/g, '')
  if (time.length < 10) return dayjs('')
  return dayjs(`${time.slice(0, 4)}-${time.slice(4, 6)}-${time.slice(6, 8)} ${time.slice(8, 10)}:${time.slice(10, 12) || '00'}:00`)
}

function getDurationHours(duration: string) {
  if (duration === 'D' || duration === '24H') return 24
  if (duration.endsWith('H')) return Number(duration.replace('H', '')) || 1
  return 1
}

/** 把 Promise 收敛成 allSettled 的单条结果，便于按需补拉时复用同一套分支判断 */
const settle = async <T>(task: Promise<T>) => {
  try {
    return { status: 'fulfilled' as const, value: await task }
  } catch (reason) {
    return { status: 'rejected' as const, reason }
  }
}

/** 初始化应用数据：相似日、短期预报、15天预报、当前预警 */
const initAppData = async () => {
  try {
    // 并行请求所有初始化数据。
    // getWarningReleaseStatistics 实测稳定 2s 以上（其余接口 30~500ms），且只在
    // 「当前预警」接口失败时用于兜底统计，因此移出首屏并发，改到下面的失败分支按需补拉，
    // 不再让一个兜底接口拖慢整块面板数据的返回。
    const [similarRes, dqRes, forecastRes, typhoonReportRes, threeHourRes, shortWeaRes, impWeaRes, warnNowRes, _shortWarningRes] = await Promise.allSettled([
      hzSmailDay({ type: 'month' }),
      getDqByHz(),
      getLongWeaHz(),
      getTyphoonReportList(),
      getThreeHourWea({ areaCode: '330500' }),
      getShortWea({ areaCode: '330500' }),
      getImpWea({ areaCode: '330500' }),
      // 与地图上方预警图标同一份数据源（同一 area），保证面板与图标的条数、灾种一致
      warningStore.loadWarnings(),
      fetchWaringData()
    ])
    if (import.meta.env.DEV) {
      console.log('similarRes:', similarRes)
      console.log('dqRes:', dqRes)
      console.log('forecastRes:', forecastRes)
    }

    // 相似日数据（跳过第一条当日数据，取后面3条）
    if (similarRes.status === 'fulfilled' && similarRes.value?.DS) {
      const rawList = similarRes.value.DS as any[]
      console.log('hzSmailDay 原始数据:', rawList)
      // 取第一条的日期作为标题
      const firstDt = String(rawList[0]?.datetime || '')
      if (firstDt.length >= 8) {
        similarDate.value = `${firstDt.slice(4, 6)}月${firstDt.slice(6, 8)}日相似日`
      }
      const mappedList = rawList.slice(1, 4).map((item: any) => {
        const dt = String(item.datetime || '')
        return {
          date: `${dt.slice(4, 6)}月${dt.slice(6, 8)}日`,
          percent: parseInt(String(item.smillar || '0').replace('%', '')),
          high: parseFloat(String(item.tmax ?? '0')) / 10,
          low: parseFloat(String(item.tmin ?? '0')) / 10,
          rain: parseFloat(String(item.r24 ?? '0')),
        }
      })
      console.log('hzSmailDay 映射后数据:', mappedList)
      initData.value.similarDays = mappedList
    } else {
      console.warn('获取相似日失败:', (similarRes as PromiseRejectedResult).reason)
    }

    // 短期预报文本
    if (dqRes.status === 'fulfilled' && dqRes.value?.DS) {
      initData.value.forecastText = dqRes.value.DS
    } else {
      console.warn('获取短期预报失败:', (dqRes as PromiseRejectedResult).reason)
    }

    // 七天预报 getLongWea：接口字段（date/wea/…）与 WeeklyForecastPanel 所需字段不同，需归一化
    if (forecastRes.status === 'fulfilled') {
      const payload = forecastRes.value as any
      const arr = Array.isArray(payload?.DS) ? payload.DS : Array.isArray(payload) ? payload : null
      if (arr?.length) {
        if (import.meta.env.DEV) console.log('getLongWea 原始 DS:', arr)
        initData.value.forecastDays = arr.slice(0, 7).map((item: any) => {
          const rawDate = String(item.date ?? item.time ?? item.datetime ?? '')
          const time = rawDate.replace(/\//g, '-')
          const rawWea = String(item.wea ?? item.weather ?? '')
          const cleanWea = rawWea
            .replace(/^(今天|明天|后天|当日|次日)[,，]?\s*/, '')
            .replace(/^(上午|下午|夜间|晚上|白天|早晨|傍晚)\s*/, '')
          const normSeg = (v: string) => v.replace(/^(上午|下午|夜里|夜间|晚上|白天|早晨|傍晚|下午到夜里|今天|明天|后天|当日|次日)[，,]?\s*/g, '').trim()
          const weaParts = cleanWea.split(/转|，|,/).map(normSeg).filter(Boolean)
          const weaText = weaParts.join('转') || String(item.ww01cn ?? '')
          const dayWeather = item.ww01cn ?? weaParts[0] ?? weaText
          const nightWeather = item.ww02cn ?? weaParts[1] ?? weaParts[0] ?? weaText
          const tempValues: number[] = []
          for (const v of Object.values(item)) {
            if (typeof v !== 'string' && typeof v !== 'number') continue
            const s = String(v)
            for (const m of s.matchAll(/(-?\d+(?:\.\d+)?)\s*[~～\-—/至到]\s*(-?\d+(?:\.\d+)?)\s*(?:℃|度)/g)) {
              tempValues.push(Number(m[1]), Number(m[2]))
            }
            for (const m of s.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:℃|度)/g)) tempValues.push(Number(m[1]))
          }
          const readNum = (...keys: string[]) => {
            for (const key of keys) {
              const v = item[key]
              if (v !== undefined && v !== null && v !== '') return Number(v) || 0
            }
            return 0
          }
          return {
            ...item,
            weekDay: item.weekDay ?? item.week ?? ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dayjs(time).day()],
            time,
            ww01cn: normalizeWeatherText(dayWeather),
            ww02cn: normalizeWeatherText(nightWeather),
            wd02cn: normalizeWindText(item.wd02cn ?? item.windDir ?? weaParts[weaParts.length - 1] ?? ''),
            ws02cn: item.ws02cn ?? item.windSpeed ?? '',
            ww01IconUrl: weatherIconUrl(dayWeather, 'day'),
            ww02IconUrl: weatherIconUrl(nightWeather, 'night'),
            tmax: readNum('tmax', 'TMAX', 'maxTemp', 'tempMax', 'highest', 'high', 'max') || (tempValues.length ? Math.max(...tempValues) : 0),
            tmin: readNum('tmin', 'TMIN', 'minTemp', 'tempMin', 'lowest', 'low', 'min') || (tempValues.length ? Math.min(...tempValues) : 0),
          }
        })
      } else {
        console.warn('getLongWea 返回数据为空或格式不符:', payload)
      }
    } else {
      console.warn('获取七天预报失败:', (forecastRes as PromiseRejectedResult).reason)
    }
    if (typhoonReportRes.status === 'fulfilled' && Array.isArray(typhoonReportRes.value?.DS)) {
      const files = mapTyphoonReportFiles(typhoonReportRes.value.DS as TyphoonReportItem[])
      // 接口成功但列表为空时保留 mock 兜底，避免右侧「重要材料」整块空白
      if (files.length) {
        initData.value.materialTabs = ['台风报告单']
        initData.value.materialFiles = files
      } else {
        console.warn('台风报告单接口返回空列表，保留本地兜底材料')
      }
    } else {
      console.warn('获取台风报告单失败:', (typhoonReportRes as PromiseRejectedResult).reason)
    }

    // 短临预报（未来 3 小时）：优先用众创平台签名接口，失败保留 mock 文案
    if (threeHourRes.status === 'fulfilled' && threeHourRes.value?.DS) {
      const d = threeHourRes.value.DS as any
      const lines: string[] = []
      if (d.weaOld) lines.push(String(d.weaOld))
      if (d.hourStr) {
        const temp = [d.low, d.high].filter((v) => v !== null && v !== undefined && v !== '')
        const tempText = temp.length === 2 ? `，气温：${temp[0]}～${temp[1]}℃` : ''
        lines.push(`预计${d.hourStr}：${d.wea || ''}${tempText}，${d.windDir || ''}${d.windSpeed || ''}。`)
      }
      if (lines.length) initData.value.shortForecast = lines.join('\n')
      shortUpdateTime.value = String(d.updateTime || '')
    } else {
      console.warn('获取短临预报失败:', (threeHourRes as PromiseRejectedResult).reason)
    }

    // 短期预报：优先用众创平台签名接口，失败回退 getDqByHz 文本
    if (shortWeaRes.status === 'fulfilled' && shortWeaRes.value?.DS) {
      const d = shortWeaRes.value.DS as any
      const lines: string[] = []
      if (d.wea) lines.push(`${d.wea}，${d.windDir || ''}${d.windSpeed || ''}，`)
      if (d.rainRate) lines.push(`降水概率：${d.rainRate}，`)
      if (d.hum) lines.push(`相对湿度：${d.hum}，`)
      const low = d.low
      const high = d.high
      lines.push(
        `明天最低温度：${low ?? '--'}℃，今天最高温度：${high ?? '--'}℃。`,
      )
      if (d.wea2) lines.push(`${d.wea2}。`)
      mediumForecastText.value = lines.join('\n')
      mediumUpdateTime.value = String(d.updateTime || '')
    } else {
      console.warn('获取短期预报接口失败，回退 getDqByHz 文本:', (shortWeaRes as PromiseRejectedResult).reason)
    }

    // 重要气象信息：只渲染接口 content 字段；content 为空就显示「当前无预报」
    if (impWeaRes.status === 'fulfilled' && impWeaRes.value?.DS) {
      const ds = impWeaRes.value.DS as any
      const content = String(ds?.content || '').trim()
      const text = content.replace(/\r?\n/g, ' ')
      initData.value.importantInfoText = text || '当前无重要气象信息'
      if (!text) {
        console.warn('重要气象信息接口 content 为空，显示当前无预报')
      }
    } else {
      initData.value.importantInfoText = '当前无预报'
      console.warn('获取重要气象信息失败:', (impWeaRes as PromiseRejectedResult).reason)
    }

    // 湖州气象预警：与地图上方预警图标同源（warningNow，按湖州本地及下属区县取），
    // tab 按影响程度统计，列表按灾种（info.disaName）汇总，红/橙/黄/蓝 tab 下只列该级别的灾种。
    const liveWarnings = warnNowRes.status === 'fulfilled' && !warningStore.loadFailed
      ? (((warnNowRes.value as any) || []) as any[]).map((item) => item?.alert || item).filter(Boolean)
      : []
    // 预警接口会连带下发非气象灾种的「风险」类条目，面板列表与统计都不需要它，这里统一剔除
    const panelWarnings = liveWarnings.filter((item) => !isExcludedWarning(readWarningName(item)))
    if (warnNowRes.status === 'fulfilled' && !warningStore.loadFailed) {
      const severityKey: Record<string, string> = { Red: 'red', Orange: 'orange', Yellow: 'yellow', Blue: 'blue' }
      const severityCount: Record<string, number> = { red: 0, orange: 0, yellow: 0, blue: 0 }
      /** 灾种汇总：all 是全量，其余按影响程度分组 */
      const buckets: Record<string, Record<string, { count: number; icon: string; sources: WarningAreaSource[] }>> = {
        all: {},
        red: {},
        orange: {},
        yellow: {},
        blue: {},
      }
      panelWarnings.forEach((item) => {
        const sev = severityKey[item?.info?.severity || '']
        if (sev) severityCount[sev] += 1
        const name = readWarningName(item)
        if (!name) return
        const icon = String(item?.icon_url2 || item?.icon_url || '')
        // 整条预警的区域信息一起带上：区划描述、行政区码、polygon/circle 都可能是唯一可用来源
        const area = item?.info?.area ?? {}
        const source: WarningAreaSource = {
          areaDesc: area.areaDesc,
          geocode: area.geocode,
          polygon: area.polygon,
          circle: area.circle,
        }
        const targets = sev ? ['all', sev] : ['all']
        targets.forEach((bucketKey) => {
          const bucket = buckets[bucketKey]
          if (!bucket[name]) bucket[name] = { count: 0, icon, sources: [] }
          bucket[name].count += 1
          if (!bucket[name].icon && icon) bucket[name].icon = icon
          bucket[name].sources.push(source)
        })
      })
      const toRows = (bucket: Record<string, { count: number; icon: string; sources: WarningAreaSource[] }>) =>
        Object.entries(bucket)
          .map(([name, info]) => ({
            name,
            count: info.count,
            icon: info.icon || undefined,
            areas: summarizeWarningAreas(info.sources),
          }))
          .sort((a, b) => b.count - a.count)
      initData.value.warningSummary = {
        tabs: [
          { key: 'all', name: '全部预警', count: panelWarnings.length },
          { key: 'red', name: '红色预警', count: severityCount.red },
          { key: 'orange', name: '橙色预警', count: severityCount.orange },
          { key: 'yellow', name: '黄色预警', count: severityCount.yellow },
          { key: 'blue', name: '蓝色预警', count: severityCount.blue },
        ],
        rows: toRows(buckets.all),
        severityRows: {
          red: toRows(buckets.red),
          orange: toRows(buckets.orange),
          yellow: toRows(buckets.yellow),
          blue: toRows(buckets.blue),
        },
      }
    } else {
      // 当前预警接口异常时才回退历史累计发布数兜底（口径不同，仅保证面板不空）
      console.warn('获取当前预警失败，回退历史发布统计:', (warnNowRes as PromiseRejectedResult).reason)
      const warnStatRes = await settle(getWarningReleaseStatistics({ areaCode: '330500' }))
      if (warnStatRes.status === 'fulfilled' && warnStatRes.value?.DS) {
        const list = ((warnStatRes.value.DS as any)?.dataList || []) as any[]
        const city = list.find((item) => String(item?.name || '') === '市级') ?? list[0] ?? {}
        const num = (field: string) => Number(city?.[field]) || 0
        initData.value.warningSummary = {
          tabs: [
            { key: 'all', name: '全部预警', count: num('dataCount') },
            { key: 'red', name: '红色预警', count: num('redCountNum') },
            { key: 'orange', name: '橙色预警', count: num('orangeCountNum') },
            { key: 'yellow', name: '黄色预警', count: num('yellowCountNum') },
            { key: 'blue', name: '蓝色预警', count: num('blueCountNum') },
          ],
          rows: [],
        }
      } else {
        console.warn('获取预警发布统计失败:', warnStatRes.status === 'rejected' ? warnStatRes.reason : '无数据')
      }
    }
  } catch (e) {
    console.error('初始化应用数据失败:', e)
  }
}

// 场景由路由决定：/ 为常规要素，/convection 为强对流专题。
// 两个路由复用同一个组件，切换时实例不会重建，这里负责把路由同步到 store。
const currentScene = computed(() => (route.meta.scene === 'convection' ? 'convection' : 'home'))
watch(currentScene, (next) => {
  if (store.scene !== next) store.setScene(next)
}, { immediate: true })

onMounted(async () => {
  // 面板数据（相似日 / 预报 / 预警 / 材料）与地图时间轴互不依赖：
  // 之前等 Promise.all([initAppData(), loadCurrentColorConfig()]) 全部完成才拉时间轴，
  // 地图首帧被最慢的面板接口拖住（实测「预警发布统计」单次 2s 以上）。
  // 现在面板数据先并行跑起来，地图只等色标（渲染前置条件）就先出第一帧。
  const panelData = initAppData()
  const colorConfig = store.loadCurrentColorConfig()
  void loadIndustryWarnings()
  // 强对流「风险·实况」帧缺少数据时会回落到 initAppData 补拉的短临告警源，
  // 只有这一屏需要等它；其他强对流产品不等面板数据，先出地图第一帧
  if (store.isConvectionMode && store.isConvectionRiskView && store.productMode === 'live') await panelData
  try {
    await colorConfig
    await fetchData()
  } finally {
    void panelData
    // 地图时间轴就绪后用空闲回调预取实况要素分析默认数据（气温 24 小时），
    // 不再与地图请求争抢同源并发连接，用户稍后打开弹窗时缓存已就绪
    scheduleIdlePrefetchAnalysis()
  }
  void panelData
})

// 页面被 keep-alive 缓存后重新激活：切换场景时短临告警源会被清空，
// 这里补拉一次，否则强对流「风险·实况」回来时就是空时间轴
onActivated(() => {
  void fetchWaringData()
  scheduleIdlePrefetchAnalysis()
})

/** 实况要素分析预取：空闲时触发，同一时刻只排一次，避免与地图首帧争抢并发连接 */
let idlePrefetchHandle: number | null = null
let idlePrefetchMode: 'idle' | 'timeout' | null = null
function cancelIdlePrefetchAnalysis() {
  if (idlePrefetchHandle === null) return
  if (idlePrefetchMode === 'idle') window.cancelIdleCallback?.(idlePrefetchHandle)
  else window.clearTimeout(idlePrefetchHandle)
  idlePrefetchHandle = null
  idlePrefetchMode = null
}
function scheduleIdlePrefetchAnalysis() {
  if (typeof window === 'undefined') return
  if (idlePrefetchHandle !== null) return
  if (window.requestIdleCallback) {
    idlePrefetchMode = 'idle'
    idlePrefetchHandle = window.requestIdleCallback(() => {
      idlePrefetchHandle = null
      idlePrefetchMode = null
      void factorAnalysisStore.prefetchDefaultAnalysis()
    }, { timeout: 3000 })
  } else {
    idlePrefetchMode = 'timeout'
    idlePrefetchHandle = window.setTimeout(() => {
      idlePrefetchHandle = null
      idlePrefetchMode = null
      void factorAnalysisStore.prefetchDefaultAnalysis()
    }, 1200)
  }
}

onUnmounted(() => {
  cancelIdlePrefetchAnalysis()
})

/**
 * 场景切换 / 要素切换都会触发色标 + 时间轴重载。两类 watch 用同一条防抖链，
 * 避免快速连续切换时重复请求；watcherRequestSerial 保证过期异步结果不覆盖当前选择。
 * 保留 fetchData 内部的 requestSerial / isTimelineRequestCurrent 双重守卫。
 *
 * 时序：色标与时间轴并行（色标已缓存时同帧命中）；短临告警只在「回到强对流」时补拉，
 * 且仅「风险·实况」需要等它，其他强对流产品不等告警直接出图，避免被慢接口拖住。
 */
const debouncedReloadMapData = debounce(() => {
  const serial = ++watcherRequestSerial
  const sceneAtStart = store.scene
  void (async () => {
    initData.value.mapTitle = store.maptitle
    // 离开强对流时短临告警源会被清空（setScene），回到强对流要先补回来
    const warningTask = sceneAtStart === 'convection' ? fetchWaringData() : Promise.resolve(null)
    // 场景切换会清空色标，必须重新拉一次；与时间轴请求并行，不阻塞出图
    const colorTask = store.loadCurrentColorConfig()
    if (store.isConvectionRiskView && store.productMode === 'live') {
      // 风险·实况：告警源是建帧依据，需要等告警返回后再拉时间轴
      await warningTask
      if (serial !== watcherRequestSerial) return
    }
    await fetchData()
    if (serial !== watcherRequestSerial) return
    // 其余分支：告警与色标在后台补齐，不阻塞时间轴
    void warningTask
    void colorTask
  })()
}, 120)

watch(() => store.scene, () => {
  debouncedReloadMapData()
})
watch(() => [store.currentSelection, store.productMode], (newLabel) => {
  if (import.meta.env.DEV) { console.log('当前选择的标签:', newLabel, store.timelineParams) }
  debouncedReloadMapData()
})
watch(() => store.maptitle, async (newLabel) => {
  initData.value.mapTitle = newLabel
}, { immediate: true });
</script>
