<template>
  <div class="screen-root ne-root">
    <div class="dashboard ne-dashboard"></div>

    <div class="ne-layer">
      <TopHeader variant="page" />

      <div class="ne-body" ref="bodyRef">
        <!-- 地图铺满整个内容区（含左侧栏下方），左侧面板浮在地图之上，左栏因此是“透明”的 -->
        <NewEnergyMap
          class="ne-map-canvas"
          :hour="hour"
          :day-offset="dayOffset"
          :region-key="regionKey"
          :show-fill="showFill"
          :show-values="showValues"
          :show-contour="showContour"
          :show-county="showCounty"
          :show-county-name="showCountyName"
          :show-town="showTown"
          :show-town-name="showTownName"
          :show-stations="showStations"
          :show-station-name="showStationName"
          :show-station-value="showStationValue"
          :show-clip="showClip"
          :show-grid="showGridLayer"
          :parsed-grid="isStation ? null : mapGrid"
          :color-mode="colorMode"
          :stations="isStation ? stationPoints : null"
          :forecast-stations="forecastStations"
          :left-inset="mapLeftInset"
          @station-click="openStationDialog"
        />

        <aside class="ne-left">
          <NewEnergyFactorPanel @change="onFactorChange" />
        </aside>

        <section class="ne-stage" ref="stageRef">
          <h2 class="ne-title">{{ title }}</h2>

          <!-- 数据加载提示：首页的 el-loading 遮罩会整屏压暗，切时次时看起来像白屏，这里改成不遮挡地图的小胶囊 -->
          <transition name="ne-hint">
            <div v-if="loadingText" class="ne-loading-hint">
              <i class="ne-spinner" />
              <span>{{ loadingText }}</span>
            </div>
          </transition>

          <!-- 空数据提示：夜间无太阳辐射 / 接口异常时给出明确说明，避免看成“地图没渲染” -->
          <transition name="ne-hint">
            <div v-if="emptyHintText" class="ne-empty-hint" :class="{ 'is-error': Boolean(errorMessage) }">
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.3" />
                <path d="M8 4.6v4.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                <circle cx="8" cy="11.2" r="0.85" fill="currentColor" />
              </svg>
              <span>{{ emptyHintText }}</span>
            </div>
          </transition>

          <!-- 地图控制组：与首页 MapControlGroup 保持同一套样式 -->
          <div class="control-groups">
            <section class="control-panel neon-border">
              <header>地区选择</header>
              <div class="check-grid area-grid">
                <span
                  v-for="option in REGION_OPTIONS"
                  :key="option.key"
                  class="area-item"
                  :class="{ active: regionKey === option.key }"
                  @click="regionKey = option.key"
                >
                  {{ option.name }}
                </span>
              </div>
            </section>

            <!-- 站点辐射：光伏电站（即辐射站点）标记开关 + 标注内容（站名 / 数值） -->
            <section v-if="isStation" class="control-panel neon-border">
              <div class="switch-row">
                <span>光伏电站</span>
                <span class="switch" :class="{ on: showStations }" @click="showStations = !showStations"><i /></span>
              </div>
              <div class="check-col">
                <span class="check-item" @click="showStationValue = !showStationValue">
                  <span class="checkbox" :class="{ checked: showStationValue }"></span>数值
                </span>
                <span class="check-item" @click="showStationName = !showStationName">
                  <span class="checkbox" :class="{ checked: showStationName }"></span>站名
                </span>
              </div>
            </section>

            <section v-if="!isStation" class="control-panel neon-border">
              <header>
                <span>填色</span>
                <span class="switch" :class="{ on: showFill }" @click="showFill = !showFill"><i /></span>
              </header>
              <div class="check-row">
                <span class="check-item" @click="showValues = !showValues">
                  <span class="checkbox" :class="{ checked: showValues }"></span>数值
                </span>
                <span class="check-item" @click="showContour = !showContour">
                  <span class="checkbox" :class="{ checked: showContour }"></span>等值线
                </span>
              </div>
            </section>

            <section class="control-panel neon-border">
              <header>地图</header>
              <div class="check-grid">
                <span class="check-item" @click="showCounty = !showCounty">
                  <span class="checkbox" :class="{ checked: showCounty }"></span>区(县)界
                </span>
                <span class="check-item" @click="showCountyName = !showCountyName">
                  <span class="checkbox" :class="{ checked: showCountyName }"></span>区(县)名
                </span>
                <span class="check-item" @click="showTown = !showTown">
                  <span class="checkbox" :class="{ checked: showTown }"></span>乡镇界
                </span>
                <span class="check-item" @click="showTownName = !showTownName">
                  <span class="checkbox" :class="{ checked: showTownName }"></span>乡镇名
                </span>
                <span v-if="!isStation" class="check-item" @click="showClip = !showClip">
                  <span class="checkbox" :class="{ checked: showClip }"></span>地图裁边
                </span>
              </div>
            </section>
          </div>

          <!-- 色标（站点辐射不画格点填色，无需色标） -->
          <div v-if="!isStation" class="ne-legend">
            <div class="ne-legend-unit">{{ legendUnit }}</div>
            <div class="ne-legend-body">
              <div class="ne-legend-labels">
                <span v-for="(item, index) in legendItems" :key="`${item.label}-${index}`">{{ item.label }}</span>
              </div>
              <div class="ne-legend-bar" :style="{ background: legendGradient }" />
            </div>
          </div>

          <!-- 底部：时间轴（样式对齐强对流页面 MapStage / TimeAxis） -->
          <div class="ne-bottom">
            <div class="ne-bottom-tabs">
              <!-- 更多时间：唤起原生日期选择器，可选最近 30 天内的任意日期 -->
              <button type="button" class="ne-more-time" @click="openDatePicker">
                <svg class="ne-more-time-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h1V3a1 1 0 0 1 1-1Zm12 8H5v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9ZM8 13a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm4 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm4 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm-8 3a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm4 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"
                  />
                </svg>
                <span>更多时间</span>
              </button>
              <!-- 日期胶囊：预报产品按产品窗口铺日期；FY-4B / 站点辐射取最近 7 天 -->
              <div class="ne-date-pills">
                <template v-if="activeForecast">
                  <button
                    v-for="day in activeForecast.dayOptions.value"
                    :key="day.key"
                    type="button"
                    class="ne-date-pill"
                    :class="{ active: activeForecast.selectedDay.value === day.key }"
                    :title="formatForecastDayTitle(day.key)"
                    @click="selectForecastDay(day.key)"
                  >
                    {{ day.label }}
                  </button>
                </template>
                <template v-else>
                  <button
                    v-for="day in dayOptions"
                    :key="day.key"
                    type="button"
                    class="ne-date-pill"
                    :class="{ active: selectedDate === day.key }"
                    :title="day.title"
                    @click="selectDay(day.key)"
                  >
                    {{ day.label }}
                  </button>
                </template>
              </div>
              <!-- 右侧圆形日期按钮：同样唤起日期选择器 -->
              <button type="button" class="ne-date-round" aria-label="选择日期" @click="openDatePicker">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="5" width="5" height="5" rx="1" />
                  <rect x="9.5" y="5" width="5" height="5" rx="1" />
                  <rect x="15" y="5" width="5" height="5" rx="1" />
                  <rect x="4" y="13" width="5" height="5" rx="1" />
                  <rect x="9.5" y="13" width="5" height="5" rx="1" />
                  <rect x="15" y="13" width="5" height="5" rx="1" />
                </svg>
              </button>
              <!-- 原生日期输入：视觉隐藏，仅用于唤起日期选择面板 -->
              <input
                v-if="activeForecast"
                ref="datePickerRef"
                class="ne-date-native"
                type="date"
                :value="forecastDateInputValue"
                :min="forecastDateRange.min"
                :max="forecastDateRange.max"
                aria-label="选择日期"
                @change="onForecastDatePick"
              />
              <input
                v-else
                ref="datePickerRef"
                class="ne-date-native"
                type="date"
                :value="selectedDate"
                :max="todayKey"
                :min="minDateKey"
                aria-label="选择日期"
                @change="onDatePick"
              />
            </div>
            <div class="ne-timeline">
              <button
                class="axis-control axis-prev"
                type="button"
                aria-label="上一个时次"
                :style="{ backgroundImage: `url(${leftBtn})` }"
                :disabled="!hasPrevTick"
                @click="selectTick(tickIndex - 1)"
              ></button>
              <button
                class="axis-control axis-play"
                type="button"
                :aria-label="playing ? '暂停播放' : '播放'"
                :class="{ playing }"
                @click="togglePlay"
              >
                <svg v-if="!playing" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
                <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
              </button>
              <button
                class="axis-control axis-next"
                type="button"
                aria-label="下一个时次"
                :style="{ backgroundImage: `url(${rightBtn})` }"
                :disabled="!hasNextTick"
                @click="selectTick(tickIndex + 1)"
              ></button>

              <div class="ne-axis-scroll">
                <div class="axis-line">
                  <button
                    v-for="(item, index) in ticks"
                    :key="item.key"
                    type="button"
                    class="axis-item"
                    :class="{ active: index === tickIndex, disabled: item.disabled }"
                    :disabled="item.disabled"
                    :data-axis-index="index"
                    @click="selectTick(index)"
                  >
                    <span class="diamond" />
                    <span class="label">{{ item.label }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>

        <RadiationStationDialog
          :visible="stationDialogVisible"
          :station="activeRadiationStation"
          @close="stationDialogVisible = false"
        />
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import dayjs from 'dayjs'
import leftBtn from '@/assets/left_arrow.png'
import rightBtn from '@/assets/right_arrow.png'
import TopHeader from '@/components/common/TopHeader.vue'
import NewEnergyFactorPanel from '@/components/newenergy/NewEnergyFactorPanel.vue'
import NewEnergyMap from '@/components/newenergy/NewEnergyMap.vue'
import RadiationStationDialog from '@/components/newenergy/RadiationStationDialog.vue'
import type { RadiationStation } from '@/components/newenergy/fy4bStationSeries'
import { createForecastProduct, parsePtime, type TimeTick } from '@/components/newenergy/forecastGrid'
import {
  CLOUD_STOPS,
  PERCENT_STOPS,
  RADIATION_STOPS,
  REGION_OPTIONS,
  type ColorMode,
  type RegionKey,
} from '@/components/newenergy/newEnergyShared'
import { downloadFy4bGridFile, getFy4bGridFileList, type Fy4bGridFile } from '@/api/newEnergy'
import {
  downloadEcRadiationFile,
  downloadScmocCloudFile,
  downloadWspProductFile,
  getEcRadiationFileList,
  getScmocCloudFileList,
  getWspProductFileList,
} from '@/api/newEnergy'
import {
  getStaRadiationByTime,
  getStaRadiationTimeList,
  type StaRadiationItem,
} from '@/api/newEnergy'
import { parseScmocPngData, SCMOC_PNG_MISSING_VALUE, type ScmocPngGrid } from '@/utils/scmocPng'
import { HUZHOU_BBOX } from '@/constants/huzhouRegions'

/** FY-4B 辐射产品编码 */
const FY4B_PROD_CODE = 'FY4B_SSR_SSI'
/** 欧洲EC 短波辐射预报产品编码 */
const EC_PROD_CODE = 'FC_SSRD_3H'
/** SCMOC 总云量预报产品编码 */
const SCMOC_CLOUD_PROD_CODE = 'SCMOC-ECT01'
/** WSP 短期预报产品编码：要素 + 步长后缀（15MIN 逐 15 分钟 / 1HOR 逐小时） */
const WSP_PROD_CODES = {
  /** 中国WSP：向下短波辐射，逐 15 分钟 */
  wsp: 'SWDOWN_15MIN',
  /** 总云量 */
  wspTotal: 'TCC_1HOR',
  /** 高云量 */
  wspHigh: 'HCC_1HOR',
  /** 中云量 */
  wspMiddle: 'MCC_1HOR',
  /** 低云量 */
  wspLow: 'LCC_1HOR',
} as const
/** 辐射站点查询用的行政编码：湖州市（含下属区县） */
const HUZHOU_ADMIN_CODE = '330500'

/** 辐射预报站点弹窗：点击地图上的站点标记后按站点经纬度取 FY-4B 格点时序 */
const stationDialogVisible = ref(false)
const activeRadiationStation = ref<RadiationStation | null>(null)

const bodyRef = ref<HTMLElement | null>(null)
const stageRef = ref<HTMLElement | null>(null)
/** 地图铺满整个内容区，湖州要居中在“左栏右侧”的可视区，需要把这部分留白告诉地图 */
const mapLeftInset = ref(0)
let bodyObserver: ResizeObserver | null = null
let todayRefreshTimer: number | null = null

function syncLeftInset() {
  mapLeftInset.value = stageRef.value?.offsetLeft ?? 0
}

const regionKey = ref<RegionKey>('huzhou')
/** 光伏电站（辐射站点）标记总开关 */
const showStations = ref(true)
/** 站点辐射：地图标注里的站名 / 数值是否显示 */
const showStationName = ref(true)
const showStationValue = ref(true)
const showFill = ref(true)
const showValues = ref(true)
const showContour = ref(false)
const showCounty = ref(true)
const showCountyName = ref(false)
const showTown = ref(false)
const showTownName = ref(false)
const showClip = ref(true)
const moreTime = ref(false)

/** 当前选中的要素（左侧面板默认 FY-4B 辐射） */
const factorKey = ref('fy4b')
const isFy4b = computed(() => factorKey.value === 'fy4b')
const isStation = computed(() => factorKey.value === 'station')

/** 各要素的配色：云量类用灰阶（成 / 百分数），其余用辐射色标 */
const COLOR_MODES: Record<string, ColorMode> = {
  scmocTotal: 'cloud',
  wspTotal: 'percent',
  wspHigh: 'percent',
  wspMiddle: 'percent',
  wspLow: 'percent',
}

const colorMode = computed<ColorMode>(() => COLOR_MODES[factorKey.value] ?? 'radiation')

/** 色标自上而下排列，与设计稿一致 */
const legendItems = computed(() => {
  const mode = colorMode.value
  if (mode === 'cloud') {
    // 云量：每格 1 成，自上而下 10 → 1
    return [...CLOUD_STOPS]
      .sort((a, b) => b.value - a.value)
      .map((stop, index) => ({ label: String(10 - index), color: stop.color }))
  }
  if (mode === 'percent') {
    // 百分比：每格 10%，自上而下 100 → 10
    return [...PERCENT_STOPS]
      .sort((a, b) => b.value - a.value)
      .map((stop, index) => ({ label: String(100 - index * 10), color: stop.color }))
  }
  return [...RADIATION_STOPS]
    .sort((a, b) => b.value - a.value)
    .map((stop) => ({ label: String(stop.value), color: stop.color }))
})

const legendUnit = computed(() => {
  const mode = colorMode.value
  if (mode === 'cloud') return '成'
  if (mode === 'percent') return '%'
  return 'W/m^2'
})

/** 连续色条：自上而下与地图 continuous 填色一致（高值在上），辐射模式按色标 value 定位停靠点 */
const legendGradient = computed(() => {
  if (colorMode.value === 'radiation') {
    const stops = [...RADIATION_STOPS].sort((a, b) => b.value - a.value)
    const max = stops[0].value || 1
    const parts = stops.map((stop) => `${stop.color} ${(((max - stop.value) / max) * 100).toFixed(2)}%`)
    return `linear-gradient(180deg, ${parts.join(', ')})`
  }
  const colors = legendItems.value.map((item) => item.color)
  return `linear-gradient(180deg, ${colors.map((color, index) => `${color} ${((index / (colors.length - 1)) * 100).toFixed(2)}%`).join(', ')})`
})

/**
 * 日期维度：卫星与站点资料按天取文件列表，页面上默认取今天；
 * 手选日期后可回看最近 QUICK_DAY_COUNT 天（7 天外走原生日期框）。
 */
const QUICK_DAY_COUNT = 7
/** 产品资料保留天数：再往前接口不会返回文件 */
const MAX_DAYS_BACK = 30

const todayKey = ref(dayjs().format('YYYY-MM-DD'))
const minDateKey = computed(() => dayjs(todayKey.value).subtract(MAX_DAYS_BACK, 'day').format('YYYY-MM-DD'))
/** 当前选中日期（YYYY-MM-DD），FY-4B / 站点辐射共用 */
const selectedDate = ref(todayKey.value)

/** 非预报要素（FY-4B / 站点）：最近 7 天的日期胶囊；从「更多时间」选了更早的日期时把选中日补在最前 */
const dayOptions = computed(() => {
  const days = Array.from({ length: QUICK_DAY_COUNT }, (_, index) => {
    // 读取 todayKey 建立响应式依赖，跨天后胶囊日期随刷新更新
    const date = dayjs(todayKey.value).subtract(index, 'day')
    return { key: date.format('YYYY-MM-DD'), label: date.format('M月D日'), title: date.format('YYYY年M月D日') }
  })
  const key = selectedDate.value
  if (key && !days.some((day) => day.key === key)) {
    const date = dayjs(key)
    days.unshift({ key, label: date.format('M月D日'), title: date.format('YYYY年M月D日') })
  }
  return days
})

/** 隐藏的原生日期输入：点「更多时间」/ 右侧圆形按钮时唤起浏览器日期面板 */
const datePickerRef = ref<HTMLInputElement | null>(null)

function openDatePicker() {
  const input = datePickerRef.value
  if (!input) return
  if (typeof input.showPicker === 'function') {
    try {
      input.showPicker()
      return
    } catch {
      // 个别浏览器要求真实手势，退回 click 唤起
    }
  }
  input.click()
}

/** 预报产品切换日期胶囊：只更新选中日，时间轴自动落到该天最近的时次 */
function selectForecastDay(key: string) {
  const product = activeForecast.value
  if (!product || product.selectedDay.value === key) return
  stopPlay()
  product.selectedDay.value = key
  if (!product.ticks.value.some((tick) => !tick.disabled)) {
    product.grid.value = null
    return
  }
  void selectTick(product.nearestTickIndex(key))
}

const forecastDateInputValue = computed(() => {
  const key = activeForecast.value?.selectedDay.value ?? ''
  return key.length === 8 ? `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}` : ''
})

const forecastDateRange = computed(() => {
  const days = activeForecast.value?.dayOptions.value ?? []
  const toInput = (key: string) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`
  return {
    min: days.length ? toInput(days[0].key) : '',
    max: days.length ? toInput(days[days.length - 1].key) : '',
  }
})

function onForecastDatePick(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (!value) return
  selectForecastDay(value.replace(/-/g, ''))
}

function selectDay(dateKey: string) {
  if (dateKey === selectedDate.value) return
  stopPlay()
  selectedDate.value = dateKey
  tickIndex.value = 0
  if (isStation.value) {
    stationTimes.value = []
    stationPoints.value = []
    void loadStationTimeList()
    return
  }
  fy4bFiles.value = []
  parsedGrid.value = null
  errorMessage.value = ''
  void loadFy4bFileList()
}

function onDatePick(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (!value) return
  selectDay(value)
}

/** 与今天相差的天数（今天 0、昨天 1…），地图示意格点场用它做轻微扰动 */
const dayOffset = computed(() =>
  dayjs(todayKey.value).startOf('day').diff(dayjs(selectedDate.value).startOf('day'), 'day'),
)

const fy4bFiles = ref<Fy4bGridFile[]>([])
const parsedGrid = ref<ScmocPngGrid | null>(null)
const listLoading = ref(false)
const imageLoading = ref(false)
const errorMessage = ref('')
/** 缓存上限：来回切帧够用即可，避免长时间播放后无界增长 */
const GRID_CACHE_LIMIT = 40
const STATION_CACHE_LIMIT = 40

/** 简单容量淘汰：超出上限时按插入顺序移除最旧的条目，并保留仍在使用的 key */
function trimCache<T>(cache: Map<string, T>, limit: number, protectedKeys: string[] = []) {
  while (cache.size > limit) {
    const oldest = [...cache.keys()].find((key) => !protectedKeys.includes(key))
    if (!oldest) break
    cache.delete(oldest)
  }
}

/** 已解析过的灰度图，来回切时次不用重复下载 */
const gridCache = new Map<string, ScmocPngGrid>()

/** 站点辐射：时次列表与当前时次的站点数据 */
const stationTimes = ref<string[]>([])
const stationPoints = ref<Array<{ name: string; lon: number; lat: number; value: string }>>([])
const stationLoading = ref(false)
const stationCache = new Map<string, StaRadiationItem[]>()

/**
 * 预报格点产品都走同一条链路（文件列表 → 灰度图 → SCMOC 解码 → 格点场）：
 * - 欧洲EC：3 小时一档，起报次日开始铺 4 天，一天 8 格
 * - SCMOC 总云：1 小时一档，起报当天就开始有时次，数值由百分数换成「成」
 * - WSP 系列：云量四要素 1 小时一档（百分数），中国WSP 逐 15 分钟（辐照度）
 */
const ecProduct = createForecastProduct({
  label: '欧洲EC',
  tag: 'EC',
  titleSuffix: '辐射预报图',
  loadingText: 'EC 产品图加载中…',
  stepMinutes: 180,
  dayCount: 4,
  dayStart: 'nextDay',
  flipLatitude: true,
  unit: 'W/m²',
  error: errorMessage,
  fetchList: async () => (await getEcRadiationFileList({ prodCode: EC_PROD_CODE, limitCnt: 1000 }))?.DS,
  fetchFile: (file) => downloadEcRadiationFile({ ptime: file.ptime, filePath: file.filePath }),
})

const cloudProduct = createForecastProduct({
  label: 'SCMOC总云',
  tag: 'SCMOC-ECT01',
  titleSuffix: '总云量预报图',
  loadingText: '总云量产品图加载中…',
  stepMinutes: 60,
  dayCount: 4,
  dayStart: 'issue',
  // 接口给的是 0~100 的百分数，除以 10 换成「成」
  valueScale: 0.1,
  unit: '成',
  error: errorMessage,
  fetchList: async () => (await getScmocCloudFileList({ prodCode: SCMOC_CLOUD_PROD_CODE, limitCnt: 1000 }))?.DS,
  fetchFile: (file) => downloadScmocCloudFile({ ptime: file.ptime, filePath: file.filePath }),
})

/** WSP 短期预报产品：同一套接口，按产品编码区分要素 */
function createWspProduct(name: string, prodCode: string, titleSuffix: string, minuteStep: number) {
  return createForecastProduct({
    label: name,
    tag: prodCode,
    titleSuffix,
    loadingText: `${name}产品图加载中…`,
    stepMinutes: minuteStep,
    tickFormat: minuteStep < 60 ? 'HH:mm' : 'HH时',
    dayCount: 3,
    dayStart: 'issue',
    // WSP 元数据同样是「北 → 南」记法（latStep 为负），需翻成南 → 北
    flipLatitude: true,
    unit: minuteStep < 60 ? 'W/m²' : '%',
    error: errorMessage,
    fetchList: async () => (await getWspProductFileList({ prodCode, limitCnt: 1000 }))?.DS,
    fetchFile: (file) => downloadWspProductFile({ ptime: file.ptime, filePath: file.filePath }),
  })
}

const wspProducts = {
  wsp: createWspProduct('中国WSP', WSP_PROD_CODES.wsp, '辐射预报图', 15),
  wspTotal: createWspProduct('WSP总云', WSP_PROD_CODES.wspTotal, '总云量预报图', 60),
  wspHigh: createWspProduct('WSP高云', WSP_PROD_CODES.wspHigh, '高云量预报图', 60),
  wspMiddle: createWspProduct('WSP中云', WSP_PROD_CODES.wspMiddle, '中云量预报图', 60),
  wspLow: createWspProduct('WSP低云', WSP_PROD_CODES.wspLow, '低云量预报图', 60),
}

/** 要素 → 预报产品 */
const forecastProducts = {
  ec: ecProduct,
  scmocTotal: cloudProduct,
  ...wspProducts,
} as Record<string, ReturnType<typeof createForecastProduct>>

/** 当前要素对应的预报产品（非预报要素为 null） */
const activeForecast = computed(() => forecastProducts[factorKey.value] ?? null)

/** 地图上的格点场：预报产品用自己的、FY-4B 用卫星灰度图解析结果 */
const mapGrid = computed(() => activeForecast.value?.grid.value ?? parsedGrid.value)

/** 预报产品还没拿到资料时不要退回示意格点场，直接不画格点层（避免用错色标画出假数据） */
const showGridLayer = computed(
  () => !isStation.value && (!activeForecast.value || Boolean(activeForecast.value.grid.value)),
)

const loadingText = computed(() => {
  if (listLoading.value) return '文件列表加载中…'
  if (imageLoading.value) return '卫星灰度图解析中…'
  if (activeForecast.value?.loading.value) return activeForecast.value.options.loadingText
  if (stationLoading.value) return '站点辐射数据加载中…'
  return ''
})

/**
 * 当前 FY-4B 帧在湖州市域内是否有有效辐射格点。
 * 夜间产品数据区整幅为填充值；也有整幅有值、但湖州市域恰为空白（低太阳高度角）的情况，
 * 两种都要提示，否则用户只看到一张没有填色的地图。
 */
const fy4bAllMissing = computed(() => {
  const grid = parsedGrid.value
  if (!isFy4b.value || !grid) return false
  const { meta, values } = grid
  const west = Math.max(HUZHOU_BBOX.west, meta.sLon)
  const east = Math.min(HUZHOU_BBOX.east, meta.sLon + (meta.width - 1) * meta.lonStep)
  const south = Math.max(HUZHOU_BBOX.south, meta.sLat)
  const north = Math.min(HUZHOU_BBOX.north, meta.sLat + (meta.height - 1) * meta.latStep)
  if (east < west || north < south) return true
  const colStart = Math.max(0, Math.ceil((west - meta.sLon) / meta.lonStep - 1e-6))
  const colEnd = Math.min(meta.width - 1, Math.floor((east - meta.sLon) / meta.lonStep + 1e-6))
  const rowStart = Math.max(0, Math.ceil((south - meta.sLat) / meta.latStep - 1e-6))
  const rowEnd = Math.min(meta.height - 1, Math.floor((north - meta.sLat) / meta.latStep + 1e-6))
  for (let row = rowStart; row <= rowEnd; row += 1) {
    const base = row * meta.width
    for (let col = colStart; col <= colEnd; col += 1) {
      const value = values[base + col]
      if (Number.isFinite(value) && value !== SCMOC_PNG_MISSING_VALUE && value < 9999) return false
    }
  }
  return true
})

/** 预报产品选中日期在该产品窗口内但没有时次 */
const forecastDayEmpty = computed(() => {
  const product = activeForecast.value
  if (!product || !product.selectedDay.value) return false
  if (!product.files.value.length) return false
  return product.ticks.value.every((tick) => tick.disabled)
})

/**
 * 空数据提示：把「接口报错」「夜间无辐射」这几种原本静默的情况说出来，
 * 否则用户只看到一张没有填色的地图，会以为页面没渲染。
 */
const emptyHintText = computed(() => {
  if (errorMessage.value) return errorMessage.value
  if (forecastDayEmpty.value) {
    return `${formatForecastDayTitle(activeForecast.value?.selectedDay.value ?? '')}暂无该要素预报时次`
  }
  // 下面一条是 FY-4B 卫星辐射专属，切到预报要素后不能继续显示
  if (!isFy4b.value) return ''
  if (fy4bAllMissing.value) return '该时次湖州市域内无有效太阳辐射数据（可能为夜间或低太阳高度角），建议切换到 06—18 时的白天时次'
  return ''
})

/** 时间轴：有真实文件时按文件时次排（15 分钟一个），否则退回示意时次 */
const DEFAULT_HOURS = [21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const FULL_HOURS = Array.from({ length: 24 }, (_, index) => index)

const syntheticTicks = computed<TimeTick[]>(() =>
  (moreTime.value ? FULL_HOURS : DEFAULT_HOURS).map((hour) => ({
    key: `h${hour}`,
    label: `${hour}时`,
    hour,
  })),
)

const realTicks = computed<TimeTick[]>(() =>
  fy4bFiles.value.map((file) => ({
    key: file.ptime,
    label: parsePtime(file.ptime).format('HH:mm'),
    hour: parsePtime(file.ptime).hour(),
  })),
)

/**
 * 站点辐射时次：与 FY-4B 一样铺满当天整点，未来的时次置灰不可选
 * （站点资料只到当前时刻，FY-4B 有全天文件所以能选到未来）
 */
const stationTicks = computed<TimeTick[]>(() => {
  const dayStart = dayjs(selectedDate.value).startOf('day')
  const now = dayjs()
  const available = new Set(stationTimes.value)
  return Array.from({ length: 24 }, (_, hour) => {
    const time = dayStart.add(hour, 'hour')
    const ptime = time.format('YYYYMMDDHHmmss')
    return {
      key: ptime,
      label: time.format('HH:mm'),
      hour,
      // 未来时次、以及接口没返回的时次都不可选
      disabled: time.isAfter(now) || (available.size > 0 && !available.has(ptime)),
    }
  })
})

const ticks = computed<TimeTick[]>(() => {
  const product = activeForecast.value
  if (product) return product.ticks.value
  if (isFy4b.value && realTicks.value.length) return realTicks.value
  if (isStation.value) return stationTicks.value
  return syntheticTicks.value
})

const tickIndex = ref(DEFAULT_HOURS.length - 1)
const hour = computed(() => ticks.value[Math.min(tickIndex.value, ticks.value.length - 1)]?.hour ?? 12)

const title = computed(() => {
  const product = activeForecast.value
  if (product) {
    const tick = product.ticks.value[Math.min(tickIndex.value, product.ticks.value.length - 1)]
    const file = tick ? product.fileOf(tick.key) : undefined
    if (file) {
      const start = product.startTime(file)
      const end = product.endTime(file)
      return `${start.format('YYYY年M月D日HH时')} - ${end.format('HH时')} ${product.options.titleSuffix}`
    }
    return `${product.options.label} 暂无预报产品`
  }
  if (isFy4b.value) {
    const file = fy4bFiles.value[tickIndex.value]
    if (file) return `${parsePtime(file.ptime).format('YYYY年M月D日HH:mm')} 辐射分布图`
  }
  if (isStation.value) {
    const tick = stationTicks.value[tickIndex.value]
    if (tick) return `${parsePtime(tick.key).format('YYYY年M月D日HH:mm')} 站点辐射分布图`
  }
  return `${dayjs().format('YYYY年M月D日')}${hour.value}时 整点辐射分布图`
})

/** 选中日期的文件列表时间范围（dateKey 为 YYYY-MM-DD） */
function dayRange(dateKey: string) {
  const date = dayjs(dateKey)
  return {
    startTime: date.startOf('day').format('YYYYMMDDHHmmss'),
    endTime: date.endOf('day').format('YYYYMMDDHHmmss'),
  }
}

/**
 * 辐射实况默认取当前时刻的时次：例如 14:35 取 14:30 那一帧、23:00 取 23:00 那一帧。
 * 不再为了避开夜间缺测而改取正午或往前找日期——当前时次没有有效辐射就如实留空。
 */
function pickDefaultFy4bTick(list: Fy4bGridFile[]) {
  if (!list.length) return 0
  const now = dayjs()
  const targetMinute = now.hour() * 60 + now.minute()
  let best = 0
  let bestDistance = Infinity
  list.forEach((file, index) => {
    const time = parsePtime(file.ptime)
    if (!time.isValid()) return
    const distance = Math.abs(time.hour() * 60 + time.minute() - targetMinute)
    if (distance < bestDistance) {
      bestDistance = distance
      best = index
    }
  })
  return best
}

/** 拉某一天的 FY-4B 文件列表（已按 ptime 升序） */
async function fetchFy4bList(dateKey: string) {
  const res = await getFy4bGridFileList({
    prodCode: FY4B_PROD_CODE,
    ...dayRange(dateKey),
    limitCnt: 200,
    dataType: 'png',
    dataFormat: 'json',
  })
  const list = Array.isArray(res?.DS) ? res.DS : []
  return [...list].sort((a, b) => String(a.ptime).localeCompare(String(b.ptime)))
}

async function loadFy4bFileList() {
  listLoading.value = true
  errorMessage.value = ''
  try {
    const list = await fetchFy4bList(selectedDate.value)
    fy4bFiles.value = list
    if (!fy4bFiles.value.length) {
      parsedGrid.value = null
      errorMessage.value = '暂无 FY-4B 辐射产品'
      return
    }
    // 默认落在当前时刻最近的时次（当前时次没有数据就显示空图，不跨日期兜底）
    tickIndex.value = pickDefaultFy4bTick(fy4bFiles.value)
    scrollTickIntoView(tickIndex.value)
    await loadFy4bFileAt(tickIndex.value)
  } catch (error) {
    console.error('[新能源] FY-4B 文件列表获取失败', error)
    fy4bFiles.value = []
    parsedGrid.value = null
    errorMessage.value = 'FY-4B 文件列表获取失败'
  } finally {
    listLoading.value = false
  }
}

/** 图像请求序号：快速切换时次时丢弃过期结果，避免旧帧覆盖新帧 */
let imageSerial = 0

/** 打印当前选中时次的 FY-4B 灰度图信息，便于核对接口数据与渲染结果（仅开发环境） */
function logFy4bFrame(file: Fy4bGridFile, grid: ScmocPngGrid, source: string) {
  if (!import.meta.env.DEV) return
  const meta = grid.meta
  const values = grid.values
  let min = Infinity
  let max = -Infinity
  let missing = 0
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i]
    if (!Number.isFinite(value) || value === 999999) {
      missing += 1
    } else {
      if (value < min) min = value
      if (value > max) max = value
    }
  }

  const apiBase = import.meta.env.PROD ? '/sph-main/zjcloud-gw' : '/zjcloud-gw'
  const fileApi = apiBase + '/SJFW20261119001824/getSateFy4bAgriL2GlbOfGetFile'
    + '?ptime=' + file.ptime + '&filePath=' + encodeURIComponent(file.filePath)

  console.log('[FY-4B] 当前选中时次', {
    ptime: file.ptime,
    filePath: file.filePath,
    api: fileApi,
    from: source,
    grid: meta.width + ' x ' + meta.height,
    lon: meta.sLon + ' ~ ' + meta.eLon,
    lat: meta.sLat + ' ~ ' + meta.eLat,
    step: meta.lonStep,
    valueRange: Number.isFinite(min) ? min.toFixed(1) + ' ~ ' + max.toFixed(1) : 'all missing',
    missing: missing + '/' + values.length,
  })
}

/** 正在预取的帧，避免同一帧被重复下载 */
const prefetching = new Set<string>()

/**
 * 后台预取相邻时次：命中缓存后切帧只剩一次图层 update，
 * 播放和来回拖动时间轴都不会卡在「等网络 → 白一下」上。
 */
async function prefetchFy4b(index: number) {
  const file = fy4bFiles.value[index]
  if (!file) return
  if (gridCache.has(file.filePath) || prefetching.has(file.filePath)) return
  prefetching.add(file.filePath)
  try {
    const blob = await downloadFy4bGridFile({ ptime: file.ptime, filePath: file.filePath })
    const grid = await parseScmocPngData(blob)
    gridCache.set(file.filePath, grid)
    trimCache(gridCache, GRID_CACHE_LIMIT, [fy4bFiles.value[tickIndex.value]?.filePath].filter(Boolean) as string[])
  } catch {
    // 预取失败不提示：真正切到该帧时会重新请求并给出错误信息
  } finally {
    prefetching.delete(file.filePath)
  }
}

/** 缓存命中后顺带预取后一帧（播放方向），让连续切帧尽量只剩本地更新 */
function prefetchNeighbors(index: number) {
  void prefetchFy4b(index + 1)
}

async function loadFy4bFileAt(index: number) {
  const file = fy4bFiles.value[index]
  if (!file) {
    parsedGrid.value = null
    return
  }
  const serial = ++imageSerial
  const cached = gridCache.get(file.filePath)
  if (cached) {
    // 上一次网络请求已被这次切换作废，它的 finally 不会再清这个标志，这里补一次
    imageLoading.value = false
    parsedGrid.value = cached
    logFy4bFrame(file, cached, 'cache')
    prefetchNeighbors(index)
    return
  }

  imageLoading.value = true
  errorMessage.value = ''
  try {
    const blob = await downloadFy4bGridFile({ ptime: file.ptime, filePath: file.filePath })
    const grid = await parseScmocPngData(blob)
    if (serial !== imageSerial) return
    gridCache.set(file.filePath, grid)
    trimCache(gridCache, GRID_CACHE_LIMIT, [file.filePath])
    parsedGrid.value = grid
    logFy4bFrame(file, grid, 'network')
    prefetchNeighbors(index)
  } catch (error) {
    if (serial !== imageSerial) return
    console.error('[新能源] FY-4B 灰度图解析失败', error)
    parsedGrid.value = null
    errorMessage.value = '卫星灰度图解析失败'
  } finally {
    if (serial === imageSerial) imageLoading.value = false
  }
}

/** 切时次：预报产品按文件 key 取图，FY-4B 按下标取帧，站点按时次取观测 */
async function selectTick(index: number, fromPlay = false) {
  if (!fromPlay) stopPlay()
  const target = Math.min(Math.max(0, index), ticks.value.length - 1)
  // 未来时次（或没有资料的时次）不可选
  if (ticks.value[target]?.disabled) return
  tickIndex.value = target
  scrollTickIntoView(target)
  const product = activeForecast.value
  if (product) {
    const tick = product.ticks.value[target]
    if (tick) await product.loadFile(tick.key)
    return
  }
  if (isFy4b.value && fy4bFiles.value.length) {
    await loadFy4bFileAt(target)
    return
  }
  if (isStation.value) {
    await loadStationAt(target)
  }
}

/** 时间轴左右按钮是否还有可选时次（站点模式末尾是灰态的未来时次） */
const hasPrevTick = computed(() => ticks.value.some((tick, index) => index < tickIndex.value && !tick.disabled))
const hasNextTick = computed(() => ticks.value.some((tick, index) => index > tickIndex.value && !tick.disabled))

/* ---------- 预报产品（欧洲EC / SCMOC 总云） ---------- */

/** 日期文案（key 为 yyyyMMdd），空数据提示里说明是哪一天没有时次 */
function formatForecastDayTitle(key: string) {
  return dayjs(key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8)).format('YYYY年M月D日')
}

/** 默认落点：离当前时刻最近的那一天 + 该天离当前时刻最近的时次 */
async function loadForecastDefault(product: NonNullable<typeof activeForecast.value>) {
  const index = product.applyDefault()
  tickIndex.value = index
  scrollTickIntoView(index)
  const tick = product.ticks.value[index]
  if (tick) await product.loadFile(tick.key)
}

/** 播放控制：逐帧自动前进，最后一帧回到第一帧 */
const playing = ref(false)
/** 单帧停留时间；下一帧要等当前帧渲染完才排，实际节奏 = 加载耗时 + 这个间隔 */
const PLAY_INTERVAL = 400
let playTimer: ReturnType<typeof window.setTimeout> | null = null

function stopPlay() {
  playing.value = false
  if (playTimer) {
    window.clearTimeout(playTimer)
    playTimer = null
  }
}

/** 排下一帧：等当前帧数据与图层更新完成，网络慢时不会堆积请求，也不会跳帧 */
async function playNext() {
  if (!playing.value) return
  const list = ticks.value
  let next = -1
  for (let step = 1; step < list.length; step += 1) {
    const candidate = (tickIndex.value + step) % list.length
    if (!list[candidate]?.disabled) {
      next = candidate
      break
    }
  }
  if (next < 0) {
    stopPlay()
    return
  }
  await selectTick(next, true)
  if (!playing.value) return
  playTimer = window.setTimeout(() => {
    void playNext()
  }, PLAY_INTERVAL)
}

async function togglePlay() {
  if (playing.value) {
    stopPlay()
    return
  }
  if (!hasNextTick.value) return
  playing.value = true
  await playNext()
}

/** 把当前时次滚动到可视区域中间，和强对流时间轴的表现一致 */
function scrollTickIntoView(index: number) {
  requestAnimationFrame(() => {
    const wrap = document.querySelector('.ne-axis-scroll') as HTMLElement | null
    const item = wrap?.querySelector(`[data-axis-index="${index}"]`) as HTMLElement | null
    if (!wrap || !item) return
    const target = item.offsetLeft - wrap.clientWidth / 2 + item.offsetWidth / 2
    wrap.scrollTo({ left: Math.max(0, target), behavior: 'smooth' })
  })
}

/** 站点辐射：拉取当天的整点时次列表 */
async function loadStationTimeList() {
  listLoading.value = true
  errorMessage.value = ''
  try {
    const res = await getStaRadiationTimeList(dayRange(selectedDate.value))
    const list = Array.isArray(res?.DS) ? res.DS : []
    stationTimes.value = [...list].map(String).sort()
    if (!stationTimes.value.length) {
      stationPoints.value = []
      errorMessage.value = '该日期暂无辐射站点资料'
      return
    }
    tickIndex.value = currentStationTick()
    await loadStationAt(tickIndex.value)
  } catch (error) {
    console.error('[新能源] 辐射站点时次获取失败', error)
    stationTimes.value = []
    stationPoints.value = []
    errorMessage.value = '辐射站点时次获取失败'
  } finally {
    listLoading.value = false
  }
}

/** 站点实况默认取当前整点时次；当前整点没有观测值就保持空白（不退回更早时次） */
function currentStationTick() {
  return dayjs().hour()
}

let stationSerial = 0

/** 站点辐射：按时次 + 湖州市编码取站点数据 */
async function loadStationAt(index: number) {
  const tick = stationTicks.value[index]
  if (!tick || tick.disabled) {
    stationPoints.value = []
    return
  }
  const ptime = tick.key
  const serial = ++stationSerial
  const cached = stationCache.get(ptime)
  if (cached) {
    // 上一次请求已被这次切换作废，它的 finally 不会再清这个标志，这里补一次
    stationLoading.value = false
    stationPoints.value = toStationPoints(cached)
    return
  }

  stationLoading.value = true
  errorMessage.value = ''
  try {
    const res = await getStaRadiationByTime({ ptime, adminCode: HUZHOU_ADMIN_CODE })
    const list = Array.isArray(res?.DS) ? res.DS : []
    if (serial !== stationSerial) return
    // 空数组可能只是该时次尚未到达，不缓存以便再次查询时重新拉取
    if (list.length) {
      stationCache.set(ptime, list)
      trimCache(stationCache, STATION_CACHE_LIMIT, [ptime])
    }
    stationPoints.value = toStationPoints(list)
    // 该时次可能还没有观测值（接口返回空数组）：补一次站点位置，地图上仍有标记点
    if (!stationPoints.value.length) {
      await warmStationMeta()
      if (serial !== stationSerial) return
      stationPoints.value = toStationPoints([])
    }
  } catch (error) {
    if (serial !== stationSerial) return
    console.error('[新能源] 辐射站点数据获取失败', error)
    stationPoints.value = []
    errorMessage.value = '辐射站点数据获取失败'
  } finally {
    if (serial === stationSerial) stationLoading.value = false
  }
}

/**
 * 光伏电站点位字典：站点（光伏电站）位置不随时次变，
 * 某个时次没有观测值时用它占位，保证空地图上也能看到标记点。
 */
const stationMeta = reactive(new Map<string, { name: string; lon: number; lat: number }>())
/** 地图上的辐射预报站点：只在辐射/云量预报要素下叠加，辐射实况（FY-4B / 站点）不显示预报站点 */
const forecastStations = computed<RadiationStation[]>(() => {
  if (!activeForecast.value) return []
  return Array.from(stationMeta.entries()).map(([id, meta]) => ({ id, name: meta.name, lon: meta.lon, lat: meta.lat }))
})

function readStationNumber(value: unknown): number {
  if (value === null || value === undefined) return NaN
  const text = String(value).trim()
  return text === '' ? NaN : Number(text)
}

function rememberStation(item: StaRadiationItem) {
  const id = String(item.Station_Id_C || item.Station_Name || '').trim()
  const lon = readStationNumber(item.Lon)
  const lat = readStationNumber(item.Lat)
  if (!id) return
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return
  if (lon === 0 && lat === 0) return
  stationMeta.set(id, { name: String(item.Station_Name || item.Station_Id_C || '').trim(), lon, lat })
}

/** 站点接口字段转地图标注所需的经纬度 + 一位小数值（缺测补 --） */
function toStationPoints(list: StaRadiationItem[]) {
  const valueById = new Map<string, string>()
  list.forEach((item) => {
    rememberStation(item)
    const id = String(item.Station_Id_C || item.Station_Name || '').trim()
    if (!id) return
    const raw = readStationNumber(item.V14311)
    valueById.set(id, Number.isFinite(raw) ? raw.toFixed(1) : '--')
  })

  return [...stationMeta.entries()].map(([id, meta]) => ({
    ...meta,
    value: valueById.get(id) ?? '--',
  }))
}

/** 首个时次就没有观测值时，从最近的时次往回找一次，把站点位置抓回来（只做一次） */
let metaWarmStarted = false

async function warmStationMeta() {
  if (metaWarmStarted || stationMeta.size) return
  metaWarmStarted = true
  const total = stationTimes.value.length
  const limit = Math.min(total, 10)
  for (let offset = 1; offset <= limit; offset += 1) {
    const ptime = stationTimes.value[total - offset]
    if (!ptime) continue
    const cached = stationCache.get(ptime)
    if (cached?.length) {
      cached.forEach(rememberStation)
      return
    }
    try {
      const res = await getStaRadiationByTime({ ptime, adminCode: HUZHOU_ADMIN_CODE })
      const list = Array.isArray(res?.DS) ? res.DS : []
      if (list.length) {
        stationCache.set(ptime, list)
        trimCache(stationCache, STATION_CACHE_LIMIT, [ptime])
        list.forEach(rememberStation)
        return
      }
    } catch {
      // 失败后允许下次再试，避免会话内永久放弃站点位置
      metaWarmStarted = false
      return
    }
  }
  if (!stationMeta.size) metaWarmStarted = false
}

/** 左侧要素切换：FY-4B 走卫星灰度图，站点辐射走站点接口，欧洲EC / SCMOC总云走预报产品图，其余保持示意格点场 */
async function onFactorChange(payload: { group: string; key: string; name: string }) {
  stopPlay()
  factorKey.value = payload.key
  if (activeForecast.value) void ensureForecastStations()
  if (!isFy4b.value) {
    parsedGrid.value = null
  }
  const product = activeForecast.value
  if (product) {
    if (!product.files.value.length) {
      if (!(await product.loadList())) return
    }
    await loadForecastDefault(product)
    return
  }
  if (isFy4b.value) {
    if (!fy4bFiles.value.length) {
      await loadFy4bFileList()
      return
    }
    // 重新进 FY-4B：默认回到当前时刻时次
    tickIndex.value = pickDefaultFy4bTick(fy4bFiles.value)
    await loadFy4bFileAt(tickIndex.value)
    return
  }
  if (isStation.value) {
    if (!stationTimes.value.length) {
      await loadStationTimeList()
      return
    }
    tickIndex.value = currentStationTick()
    await loadStationAt(tickIndex.value)
    return
  }
  stationPoints.value = []
}

function openStationDialog(station: RadiationStation) {
  activeRadiationStation.value = station
  stationDialogVisible.value = true
}

/** 预报产品（EC / WSP / 云量）下也展示辐射站点标记：站点元数据取自辐射站点接口最近有数的时次 */
let forecastStationLoaded = false
async function ensureForecastStations() {
  if (forecastStationLoaded || stationMeta.size) return
  forecastStationLoaded = true
  try {
    // 当前选中日可能没有站点资料（例如未来日期）：依次向前找几天，直到拿到站点位置
    const windows = [dayRange(selectedDate.value)]
    for (let offset = 1; offset <= 3; offset += 1) {
      const key = dayjs(selectedDate.value).subtract(offset, 'day').format('YYYY-MM-DD')
      windows.push(dayRange(key))
    }
    for (const range of windows) {
      let times: string[] = []
      try {
        const res = await getStaRadiationTimeList(range)
        times = (Array.isArray(res?.DS) ? res.DS : []).map(String).sort().reverse()
      } catch {
        continue
      }
      for (const ptime of times.slice(0, 6)) {
        try {
          const rows = await getStaRadiationByTime({ ptime, adminCode: HUZHOU_ADMIN_CODE })
          const rowList = Array.isArray(rows?.DS) ? rows.DS : []
          if (rowList.length) {
            rowList.forEach(rememberStation)
            return
          }
        } catch {
          // 该时次可能无数据（接口 500），继续尝试下一个时次
        }
      }
      if (stationMeta.size) return
    }
  } catch (error) {
    console.warn('[新能源] 辐射站点元数据获取失败', error)
  }
  // 没取到任何站点时允许下次切换要素再试
  if (!stationMeta.size) forecastStationLoaded = false
}

onMounted(() => {
  const refreshToday = () => {
    const nextToday = dayjs().format('YYYY-MM-DD')
    if (nextToday === todayKey.value) return
    const wasToday = selectedDate.value === todayKey.value
    todayKey.value = nextToday
    if (wasToday) selectedDate.value = nextToday
  }
  todayRefreshTimer = window.setInterval(refreshToday, 60 * 1000)
  refreshToday()
  // 左侧面板默认选中 FY-4B 辐射，进页面即加载真实卫星数据；其它要素按各自数据源初始化
  const product = activeForecast.value
  if (product) {
    void ensureForecastStations()
    void product.loadList().then((hasData) => (hasData ? loadForecastDefault(product) : undefined))
  } else if (isStation.value) {
    void loadStationTimeList()
  } else {
    // 辐射实况默认取当前时刻的数据，无数据时保持空白
    void loadFy4bFileList()
  }

  nextTick(() => {
    syncLeftInset()
    // 侧栏宽度随视口变化（--side-w 是 clamp），窗口缩放后要重新量
    if (typeof ResizeObserver !== 'undefined' && bodyRef.value) {
      bodyObserver = new ResizeObserver(syncLeftInset)
      bodyObserver.observe(bodyRef.value)
    }
  })
})

onBeforeUnmount(() => {
  if (todayRefreshTimer !== null) {
    window.clearInterval(todayRefreshTimer)
    todayRefreshTimer = null
  }
  stopPlay()
  bodyObserver?.disconnect()
  bodyObserver = null
})
</script>

<style scoped>
.ne-root {
  overflow: hidden;
}

.ne-dashboard {
  pointer-events: none;
  /* 地图 canvas 只覆盖中间舞台，左栏透出的就是这一层。
     全局 .dashboard 的遮罩接近纯黑，这里换成与地图外围接近的深蓝，
     左栏看起来才是“透明连着地图”，而不是一块黑底 */
  background:
    radial-gradient(circle at 24% 34%, rgba(0, 106, 178, 0.22), transparent 48%),
    linear-gradient(180deg, #0a2140 0%, #071827 100%);
}

/* 全局 .dashboard::after 的左右压暗会在左栏再叠一层黑，直接去掉 */
.ne-dashboard::after {
  display: none;
}

.ne-layer {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.ne-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  gap: var(--layout-gap);
  /* 与首页 .app-layer 的边距一致 */
  padding: 0 var(--edge-x) var(--edge-bottom);
}

.ne-left {
  /* 与首页左侧栏同宽（--side-w） */
  position: relative;
  z-index: 2;
  flex: 0 0 var(--side-w);
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  /* 首页左栏从 header 下一行开始，且与 header 之间有 row-gap；新能源地图从 header 下沿开始，这里把面板下移到与首页同高 */
  transform: translateY(clamp(0.55rem, 1.15vh, 1rem));
  /* 面板高度贴合内容（与首页一致），不随列高拉伸 */
  max-height: 100%;
  /* 空白处不拦事件，鼠标可以直接拖动下面的地图 */
  pointer-events: none;
}

.ne-left > * {
  pointer-events: auto;
}

/* 舞台只承载控件与浮层，本身透明：鼠标事件要穿透到下面的地图上 */
.ne-stage {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  min-height: 0;
  pointer-events: none;
}

/* 控件组与底部时间轴是唯一需要接收事件的区域 */
.control-groups,
.ne-bottom {
  pointer-events: auto;
}

/* 地图铺满整个内容区（含左侧栏下方），左栏因此是真正“透明”的 */
.ne-map-canvas {
  position: absolute;
  inset: 0;
  z-index: 0;
}

.ne-title {
  position: absolute;
  top: 2.1rem;
  left: 50%;
  z-index: 12;
  margin: 0;
  transform: translateX(-50%);
  color: #fff;
  font-size: clamp(0.95rem, 1.25vw, 1.4rem);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-shadow: 0 0 0.7rem rgba(90, 190, 255, 0.6);
  white-space: nowrap;
}

/* 加载提示：贴标题下方的小胶囊，不再整屏压暗 */
.ne-loading-hint {
  position: absolute;
  top: 3.45rem;
  left: 50%;
  z-index: 13;
  display: flex;
  align-items: center;
  gap: 0.42rem;
  padding: 0.22rem 0.72rem;
  border: 1px solid rgba(83, 176, 255, 0.5);
  border-radius: 1rem;
  background: rgba(6, 34, 66, 0.76);
  color: #cfeaff;
  font-size: clamp(0.66rem, 0.7vw, 0.82rem);
  letter-spacing: 0.02em;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
  box-shadow: 0 0 0.6rem rgba(24, 110, 200, 0.4);
}

.ne-spinner {
  width: 0.66rem;
  height: 0.66rem;
  border: 2px solid rgba(120, 200, 255, 0.32);
  border-top-color: #6fd4ff;
  border-radius: 50%;
  animation: ne-spin 0.72s linear infinite;
}

/* 空数据提示：与加载胶囊同一位置，改成琥珀色，和“正在加载”区分开 */
.ne-empty-hint {
  position: absolute;
  /* 在标题（top 2.1rem）下方留出距离，避免压住标题文字 */
  top: 4.55rem;
  left: 50%;
  transform: translateX(-50%);
  z-index: 13;
  display: flex;
  align-items: center;
  gap: 0.42rem;
  max-width: min(34rem, 72vw);
  padding: 0.22rem 0.72rem;
  border: 1px solid rgba(255, 196, 92, 0.55);
  border-radius: 1rem;
  background: rgba(62, 42, 6, 0.82);
  color: #ffe2ad;
  font-size: clamp(0.66rem, 0.7vw, 0.82rem);
  line-height: 1.35;
  pointer-events: none;
  transform: translateX(-50%);
  box-shadow: 0 0 0.6rem rgba(190, 130, 20, 0.4);
}

.ne-empty-hint svg {
  flex: 0 0 auto;
  width: 0.82rem;
  height: 0.82rem;
}

.ne-empty-hint.is-error {
  border-color: rgba(255, 120, 120, 0.6);
  background: rgba(66, 16, 16, 0.82);
  color: #ffd5d5;
  box-shadow: 0 0 0.6rem rgba(190, 40, 40, 0.36);
}

@keyframes ne-spin {
  to {
    transform: rotate(360deg);
  }
}

.ne-hint-enter-active,
.ne-hint-leave-active {
  transition: opacity 0.2s ease;
}

.ne-hint-enter-from,
.ne-hint-leave-to {
  opacity: 0;
}

/* ---------- 地图控制组（样式对齐首页 MapControlGroup） ---------- */
.control-groups {
  position: absolute;
  top: 3.2rem;
  left: 0.3rem;
  z-index: 11;
  width: clamp(8.5rem, 10.7vw, 10.2rem);
  display: flex;
  flex-direction: column;
  gap: clamp(0.5rem, 1.7vh, 1.05rem);
  pointer-events: auto;
}

.control-panel {
  overflow: hidden;
  transition: padding 0.18s ease, opacity 0.18s ease;
  padding: clamp(0.45rem, 0.85vh, 0.55rem) 0.65rem clamp(0.5rem, 0.9vh, 0.65rem);
  background: rgba(0, 57, 103, 0.9);
  border-top-left-radius: 0.37037037vh;
  border-top-right-radius: 0.37037037vh;
  border-bottom-left-radius: 0.20833333vw;
  border-bottom-right-radius: 0.20833333vw;
  box-sizing: border-box;
  border-width: 1px 1px 1px 0;
  border-style: solid;
  border-color: #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
}

.control-panel header {
  min-height: 1.25rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  color: #f7fbff;
  font-size: clamp(0.72rem, 0.73vw, 0.9rem);
  font-weight: 800;
  white-space: nowrap;
}

.switch {
  position: relative;
  flex: 0 0 auto;
  width: 2.1rem;
  height: 1rem;
  border-radius: 999rem;
  background: rgba(35, 95, 164, 0.9);
  cursor: pointer;
  transition: background 0.18s ease;
}

.switch i {
  position: absolute;
  top: 12%;
  left: 6%;
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  background: #bfefff;
  transition: left 0.18s ease;
}

.switch.on {
  background: #238cff;
}

.switch.on i {
  left: 59%;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  color: #d8f2ff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  line-height: 2;
}

.check-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.check-row {
  display: flex;
  align-items: center;
  gap: clamp(0.7rem, 1.4vw, 1.5rem);
}

/* 纵向排列的勾选项（站点辐射的「数值 / 站名」） */
.check-col {
  display: flex;
  flex-direction: column;
  gap: clamp(0.26rem, 0.7vh, 0.46rem);
  margin-top: clamp(0.3rem, 0.8vh, 0.5rem);
}

.check-item {
  display: flex;
  align-items: center;
  gap: 0.38rem;
  color: #d8f2ff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.check-item:hover {
  color: #ffffff;
}

.checkbox {
  position: relative;
  width: 0.82rem;
  height: 0.82rem;
  flex: 0 0 0.82rem;
  border: 1px solid #1dbdff;
  background: rgba(0, 42, 89, 0.8);
}

.checkbox.checked {
  background: #1295ff;
}

.checkbox.checked::after {
  content: "✓";
  position: absolute;
  left: 0.06rem;
  top: -0.34rem;
  font-size: 0.95rem;
  color: #fff;
}

.area-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.area-item {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: clamp(1.25rem, 2.3vh, 1.6rem);
  padding: 0 0.2rem;
  border: 1px solid rgba(29, 141, 233, 0.5);
  border-radius: 0.12rem;
  color: #cfeaff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  white-space: nowrap;
  background: rgba(3, 52, 104, 0.55);
  cursor: pointer;
  user-select: none;
  transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease;
}

.area-item:hover {
  color: #fff;
  border-color: rgba(60, 190, 255, 0.85);
}

.area-item.active {
  color: #fff;
  font-weight: 700;
  border-color: #7fd0ff;
  background: linear-gradient(180deg, rgba(58, 164, 255, 0.95), rgba(16, 110, 214, 0.95));
  box-shadow: 0 0 0.5rem rgba(49, 200, 255, 0.45);
}

/* ---------- 色标 ---------- */
.ne-legend {
  position: absolute;
  right: 1.6%;
  top: 26%;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
}

.ne-legend-unit {
  margin-right: 0.15rem;
  padding-bottom: 0.15rem;
  color: #eaf6ff;
  font-size: clamp(0.7rem, 0.82vw, 0.95rem);
  font-weight: 700;
}

.ne-legend-body {
  display: flex;
  align-items: stretch;
  gap: 0.4rem;
}

.ne-legend-labels {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #eaf6ff;
  font-size: clamp(0.6rem, 0.7vw, 0.82rem);
  line-height: 1;
  text-align: right;
}

.ne-legend-bar {
  width: 0.75rem;
  height: clamp(13rem, 44vh, 22rem);
  overflow: hidden;
  border: 1px solid rgba(180, 220, 250, 0.45);
  border-radius: 0.08rem;
}

/* ---------- 底部：时间轴（样式对齐强对流页面 MapStage / TimeAxis） ---------- */
.ne-bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 11;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.4rem;
}

/* 日期选择条：左侧「更多时间」胶囊 + 日期胶囊 + 右侧圆形日历按钮（1:1 复刻参考图） */
.ne-bottom-tabs {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0 0.6rem;
  min-height: 2.3rem;
}

.ne-more-time {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  height: 2.3rem;
  padding: 0 1.15rem 0 0.85rem;
  border: 1px solid rgba(56, 118, 210, 0.55);
  border-radius: 1.15rem;
  background: linear-gradient(180deg, rgba(0, 54, 124, 0.94) 0%, rgba(0, 34, 92, 0.94) 100%);
  color: rgba(163, 167, 175, 0.96);
  font-family: inherit;
  font-size: 0.92rem;
  letter-spacing: 0.08em;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
}

.ne-more-time:hover {
  border-color: rgba(64, 190, 255, 0.9);
  color: #eaf6ff;
  box-shadow: 0 0 0.6rem rgba(40, 150, 240, 0.45);
}

.ne-more-time-icon {
  flex: 0 0 auto;
  width: 1.12rem;
  height: 1.12rem;
  color: #19c6ff;
  filter: drop-shadow(0 0 0.32rem rgba(25, 198, 255, 0.6));
}

.ne-date-pills {
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  padding: 0.1rem 0.1rem 0.2rem;
}

.ne-date-pills::-webkit-scrollbar {
  display: none;
}

.ne-date-pill {
  flex: 0 0 auto;
  height: 2.3rem;
  min-width: 5.1rem;
  padding: 0 1.05rem;
  border: 1px solid rgba(33, 76, 133, 0.9);
  border-radius: 1.15rem;
  background: linear-gradient(180deg, rgba(0, 40, 100, 0.94) 0%, rgba(0, 30, 84, 0.94) 100%);
  color: #d5eaff;
  font-family: inherit;
  font-size: 0.95rem;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.18s ease, color 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
}

.ne-date-pill:hover {
  border-color: rgba(74, 158, 250, 0.95);
  color: #f2f9ff;
}

.ne-date-pill.active {
  border-color: rgba(104, 185, 255, 0.95);
  background: linear-gradient(180deg, #5a9dfb 0%, #2a88f5 55%, #0a78ee 100%);
  color: #fff;
  font-weight: 700;
  box-shadow: 0 0.18rem 0.75rem rgba(15, 118, 238, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.32);
}

.ne-date-round {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.3rem;
  height: 2.3rem;
  margin-left: -0.35rem;
  padding: 0;
  border: 1px solid rgba(126, 232, 255, 0.9);
  border-radius: 50%;
  background: linear-gradient(180deg, #1c8fe8 0%, #0fb4f2 58%, #00d6f4 100%);
  color: #fff;
  cursor: pointer;
  box-shadow: 0 0 0.62rem rgba(31, 209, 242, 0.5), inset 0 0.08rem 0.2rem rgba(255, 255, 255, 0.4);
  transition: filter 0.18s ease, transform 0.18s ease;
}

.ne-date-round:hover {
  filter: brightness(1.12);
  transform: translateY(-0.04rem);
}

.ne-date-round:active {
  transform: scale(0.95);
}

.ne-date-round svg {
  width: 1.2rem;
  height: 1.2rem;
  fill: #fff;
  filter: drop-shadow(0 0 0.18rem rgba(255, 255, 255, 0.55));
}

/* 原生日期输入：视觉隐藏，仅用于唤起系统日期面板 */
.ne-date-native {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 1px;
  height: 1px;
  padding: 0;
  border: 0;
  opacity: 0;
  pointer-events: none;
}

/* 欧洲EC 起报时间：蓝色胶囊，贴在日期胶囊右侧 */
.ne-ec-issue {
  display: inline-flex;
  align-items: center;
  gap: 0.36rem;
  height: clamp(1.8rem, 2.4vh, 1.8rem);
  margin-left: clamp(0.4rem, 1vw, 1.2rem);
  padding: 0 0.72rem;
  border: 1px solid rgba(96, 190, 255, 0.75);
  border-radius: 0.25rem;
  background: linear-gradient(180deg, rgba(38, 132, 226, 0.95), rgba(20, 92, 178, 0.95));
  color: #eaf8ff;
  font-size: clamp(0.66rem, 0.7vw, 0.82rem);
  white-space: nowrap;
  box-shadow: 0 0 0.5rem rgba(45, 150, 240, 0.45);
}

.ne-ec-issue-icon {
  width: 0.7rem;
  height: 0.7rem;
  border: 1px solid rgba(226, 246, 255, 0.9);
  border-radius: 1px;
  background:
    linear-gradient(180deg, rgba(226, 246, 255, 0.9) 0 28%, transparent 28%),
    rgba(255, 255, 255, 0.18);
}

/* 与 TimeAxis 的 .time-axis 一致：整条时间轴贴底、半透明蓝底 + 顶部渐变描边 */
.ne-timeline {
  width: 100%;
  height: clamp(2rem, 4.5vh, 3rem);
  display: flex;
  align-items: center;
  padding: 0 0.5rem;
  border-width: 0.09259259vh 0.05208333vw 0 0.05208333vw;
  border-style: solid;
  border-image: linear-gradient(180deg, rgba(55, 159, 255, 0.2435) 0%, rgba(0, 0, 0, 0) 100%) 1 1 0 1;
  background: linear-gradient(180deg, rgba(0, 50, 115, 0.7) 0%, rgba(0, 50, 115, 0.4) 100%);
}

.axis-control {
  flex: 0 0 auto;
  width: clamp(1.5rem, 1.45vw, 1.8rem);
  height: clamp(1.5rem, 1.45vw, 1.8rem);
  margin-right: 0.5rem;
  padding: 0;
  border: 0;
  background-color: transparent;
  background-repeat: no-repeat;
  background-position: center;
  background-size: 100% 100%;
  cursor: pointer;
  transition: transform 0.18s ease, filter 0.18s ease, opacity 0.18s ease;
}

.axis-control:not(:disabled):hover {
  filter: drop-shadow(0 0 0.42rem rgba(91, 227, 255, 0.65)) brightness(1.16);
  transform: translateY(-0.06rem);
}

.axis-control:not(:disabled):active {
  transform: translateY(0) scale(0.94);
}

.axis-control:disabled {
  opacity: 0.36;
  cursor: not-allowed;
  filter: grayscale(0.65);
}

.axis-play {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.3rem;
  background-image: linear-gradient(180deg, #2b8cf0 0%, #1459c4 100%);
  box-shadow: inset 0 0 0 1px rgba(140, 205, 255, 0.55);
}

.axis-play svg {
  width: 62%;
  height: 62%;
  fill: #f2fbff;
}

.axis-play.playing {
  box-shadow: inset 0 0 0 1px rgba(255, 227, 62, 0.85), 0 0 0.45rem rgba(255, 227, 62, 0.4);
}

/* 时间轴主体：可横向滚动，滚动条做成细蓝色进度条 */
.ne-axis-scroll {
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgba(56, 165, 255, 0.9) rgba(6, 42, 84, 0.7);
}

.ne-axis-scroll::-webkit-scrollbar {
  height: 0.28rem;
}

.ne-axis-scroll::-webkit-scrollbar-track {
  background: rgba(6, 42, 84, 0.7);
  border-radius: 999px;
}

.ne-axis-scroll::-webkit-scrollbar-thumb {
  background: linear-gradient(90deg, rgba(24, 116, 208, 0.9), rgba(86, 196, 255, 0.95));
  border-radius: 999px;
}

.axis-line {
  position: relative;
  height: 1.95rem;
  display: flex;
  align-items: flex-start;
  padding-top: 0.05rem;
  width: 100%;
  min-width: max-content;
}

/* 与 TimeAxis 一致的横向轨道 */
.axis-line::before {
  content: "";
  position: absolute;
  left: 0.25rem;
  right: 0.25rem;
  top: 0.43rem;
  height: 0.2rem;
  background: linear-gradient(90deg, rgba(4, 73, 144, 0.52), rgba(32, 156, 255, 0.72), rgba(4, 73, 144, 0.52));
  box-shadow: inset 0 0 0.32rem rgba(91, 227, 255, 0.18), 0 0 0.3rem rgba(12, 120, 212, 0.22);
}

.axis-item {
  position: relative;
  /* 稀疏时（EC 一天 8 格）平分铺满整条时间轴，密集时（FY-4B 84 格）保持 3.4rem 并横向滚动 */
  flex: 1 0 3.4rem;
  height: 1.9rem;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: center;
  font-family: inherit;
  font-size: clamp(0.58rem, 1.1vw, 0.82rem);
  font-weight: 500;
  color: #e5f8ff;
  cursor: pointer;
  transition: color 0.18s ease, transform 0.18s ease, text-shadow 0.18s ease;
}

.axis-item:hover,
.axis-item:focus-visible {
  color: #fff;
  transform: translateY(-0.08rem);
}

.axis-item:focus-visible {
  outline: none;
}

.axis-item:active {
  transform: translateY(0) scale(0.96);
}

/* 未来的时次（站点辐射没有资料）：灰态且不可点 */
.axis-item.disabled {
  cursor: not-allowed;
  opacity: 0.32;
}

.axis-item.disabled:hover {
  color: inherit;
  transform: none;
}

.axis-item.disabled:hover .diamond {
  background: inherit;
  box-shadow: none;
}

.axis-item.disabled:hover .label {
  color: inherit;
  text-shadow: none;
}

.diamond {
  position: relative;
  display: block;
  width: 0.37rem;
  height: 0.37rem;
  margin: 0.24rem auto 0.24rem;
  transform: rotate(45deg);
  background: #c9edff;
  box-shadow: 0 0 0.5rem rgba(92, 213, 255, 0.9);
  transition: width 0.18s ease, height 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
}

.diamond::before,
.diamond::after {
  content: "";
  position: absolute;
  inset: -0.18rem;
  border: 1px solid rgba(91, 227, 255, 0.24);
  opacity: 0.12;
  pointer-events: none;
}

.diamond::after {
  inset: -0.32rem;
  border-color: rgba(91, 227, 255, 0.12);
}

.axis-item:hover .diamond {
  background: #f5fbff;
  box-shadow: 0 0 0.85rem rgba(91, 227, 255, 0.95), 0 0 0.35rem rgba(255, 255, 255, 0.52);
}

.axis-item:hover .label {
  color: #fff;
  text-shadow: 0 0 0.48rem rgba(91, 227, 255, 0.78);
}

.axis-item.active .diamond {
  width: 0.48rem;
  height: 0.48rem;
  margin-top: 0.21rem;
  background: #ffe33e;
  box-shadow: 0 0 1rem rgba(255, 215, 42, 1), 0 0 0.42rem rgba(255, 255, 255, 0.62);
}

.axis-item.active .diamond::before {
  opacity: 1;
  border-color: rgba(255, 227, 62, 0.55);
}

.axis-item.active .label {
  color: #ffe33e;
  text-shadow: 0 0 0.5rem rgba(255, 215, 42, 0.75);
}

.label {
  position: relative;
  z-index: 1;
  display: block;
  color: inherit;
  white-space: nowrap;
}
</style>
