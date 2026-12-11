<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import dayjs from 'dayjs'
import TopHeader from '@/components/common/TopHeader.vue'
import HazardMap from '@/components/center/HazardMap.vue'
import WeatherWarningDialog from '@/components/center/WeatherWarningDialog.vue'
import HazardRiskPanel from '@/components/left/HazardRiskPanel.vue'
import IndustryBasePanel from '@/components/left/IndustryBasePanel.vue'
import { INDUSTRY_BASE_KEYS } from '@/components/left/industryBaseShared'
import HazardLegend from '@/components/right/HazardLegend.vue'
import { getHazardForecast } from '@/api/geohazard'
import { getIndustrySectors, getIndustryWarnPoints } from '@/api/industry'
import { getEffectiveWarningSignals } from '@/api/weather'
import { HUZHOU_REGION_OPTIONS, type HuzhouRegionKey } from '@/constants/huzhouRegions'
import {
  readCachedIndustryRiskPoints,
  toIndustryRiskPoints,
  writeCachedIndustryRiskPoints,
  type IndustryRiskPoint,
} from '@/utils/industryRiskPoints'
import { toIndustryWarnings, type IndustryWarning } from '@/utils/industryWarnings'
import { useWarningStore } from '@/store'
import type { WarningItem } from '@/store/warningStore'
import type { HazardCountyRisk } from '@/types/geohazard'

/** 气象预警与首页同源（/api/warningNow），共用 store 里的同一份数据 */
const warningStore = useWarningStore()

/** 点击地图上的预警图标时，复用首页那套详情弹窗 */
const openWarningDetail = (item: WarningItem) => {
  warningStore.openWarning(item)
}

/** 预警日期：默认取当天，与底部日期胶囊一致 */
const currentDate = ref(dayjs().format('YYYY-MM-DD'))
const counties = ref<HazardCountyRisk[]>([])
const loading = ref(false)
/** 加载失败信息：非空时显示错误态与重试入口，避免页面只剩空白地图 */
const errorMessage = ref('')

/** 行业底座默认全选 */
const industryKeys = ref<string[]>([...INDUSTRY_BASE_KEYS])

/** 地区选择：全市 / 单个区县，地图随之贴合范围并压暗其余区县 */
const regionKey = ref<HuzhouRegionKey>('huzhou')

/** 地图控制组开关（与新能源页同名同义） */
const showCounty = ref(true)
const showCountyName = ref(false)
const showTown = ref(false)
const showTownName = ref(false)
/** 地图裁边：市界以外压暗，只突出湖州范围 */
const showClip = ref(true)

/** 控制面板折叠状态（与设计稿标题条右侧箭头一致） */
const regionCollapsed = ref(false)
const mapCollapsed = ref(false)

const loadForecast = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await getHazardForecast(currentDate.value)
    counties.value = result.counties
  } catch (error) {
    counties.value = []
    errorMessage.value = '风险预警加载失败，请重试'
    console.error('[GeohazardView] 风险预警加载失败', error)
    ElMessage.error(errorMessage.value)
  } finally {
    loading.value = false
  }
}

const retryLoad = () => {
  void loadForecast()
}

/**
 * 行业预警信号（地质 / 山洪 / 内涝 …）：走众创平台签名接口
 * `/WARNING_SIGNAL/getEffectiveWarningSignals`，按 info.area 的经纬度落到地图上。
 */
const industrySignals = ref<IndustryWarning[]>([])

const loadIndustrySignals = async () => {
  try {
    const response = await getEffectiveWarningSignals({
      inCludeCancel: true,
      isChildren: true,
      includeExternal: false,
    })
    industrySignals.value = toIndustryWarnings(response?.DS)
    if (import.meta.env.DEV) {
      console.log('[GeohazardView] 行业预警信号原始数据:', response?.DS)
      console.log('[GeohazardView] 落图行业预警:', industrySignals.value)
    }
  } catch (error) {
    industrySignals.value = []
    // 行业信号是叠加层：接口异常时地图仍显示气象预警，不影响主流程
    console.warn('[GeohazardView] 行业预警信号加载失败，地图仅显示气象预警', error)
  }
}

/** 行业底座勾选只做前端过滤：取消勾选立即隐藏对应行业的图标，不重复打接口 */
const visibleIndustrySignals = computed(() => {
  const keys = new Set(industryKeys.value)
  return industrySignals.value.filter((item) => keys.has(item.industryKey))
})

/**
 * 行业风险点（行业底座真正的数据源）：
 * 先用 getQJDsectors 拿行业领域列表，用 sectorName 对到行业底座 key，
 * 再用 getQJDwarnPoints 拿风险点，按 industrySectorId 归到对应行业并筛出湖州。
 * 两个接口有先后依赖，只能顺序请求。
 */
const riskPoints = ref<IndustryRiskPoint[]>([])

const loadRiskPoints = async () => {
  // 接口一次返回 8MB / 8 万条、耗时 5–6 秒：同一标签页内先看会话缓存
  const cached = readCachedIndustryRiskPoints()
  if (cached) {
    riskPoints.value = cached
    if (import.meta.env.DEV) {
      console.log(`[GeohazardView] 行业风险点：命中会话缓存 ${cached.length} 条`)
    }
    return
  }

  try {
    const sectorRes = await getIndustrySectors()
    const pointRes = await getIndustryWarnPoints()
    const points = toIndustryRiskPoints(sectorRes?.DS, pointRes?.DS)
    riskPoints.value = points
    writeCachedIndustryRiskPoints(points)
    if (import.meta.env.DEV) {
      const sectorCount = Array.isArray(sectorRes?.DS) ? sectorRes.DS.length : 0
      const pointCount = Array.isArray(pointRes?.DS) ? pointRes.DS.length : 0
      console.log('[GeohazardView] 行业领域列表:', sectorRes?.DS)
      console.log(`[GeohazardView] 行业风险点：接口 ${pointCount} 条，湖州 ${points.length} 条（行业 ${sectorCount} 个）`)
      console.log('[GeohazardView] 湖州行业风险点前 5 条:', points.slice(0, 5))
    }
  } catch (error) {
    riskPoints.value = []
    console.warn('[GeohazardView] 行业风险点加载失败', error)
  }
}

/** 行业底座勾选联动：取消勾选立刻隐藏对应行业的风险点 */
const visibleRiskPoints = computed(() => {
  const keys = new Set(industryKeys.value)
  return riskPoints.value.filter((point) => keys.has(point.industryKey))
})

/**
 * 地图图标：气象预警在前、行业预警在后（后加入的画在上层，点击都能打开详情弹窗）。
 * 两套数据同源自预警发布系统，可能拿到同一条信号，按 identifier 去重避免图标叠两层。
 */
const mapWarnings = computed(() => {
  const seen = new Set<string>()
  const merged: WarningItem[] = []
  const push = (item: WarningItem) => {
    const id = String(item.identifier || '').trim()
    if (id) {
      if (seen.has(id)) return
      seen.add(id)
    }
    merged.push(item)
  }
  warningStore.warnings.forEach(push)
  visibleIndustrySignals.value.forEach(push)
  return merged
})

onMounted(() => {
  loadForecast()
  // 预警图标与详情弹窗复用首页的 warningStore，进页面即拉一次
  warningStore.loadWarnings()
  void loadIndustrySignals()
  void loadRiskPoints()
})
</script>

<template>
  <div class="screen-root hazard-root">
    <div class="dashboard hazard-dashboard"></div>
    <TopHeader variant="page" />

    <!-- 加载 / 失败状态覆盖在地图上，不再让页面永久空白 -->
    <div v-if="loading" class="hazard-state">
      <i class="hazard-spinner" />
      <span>风险预警加载中…</span>
    </div>
    <div v-else-if="errorMessage" class="hazard-state hazard-state--error">
      <span>{{ errorMessage }}</span>
      <button type="button" class="hazard-retry-btn" @click="retryLoad">重试</button>
    </div>

    <div class="hazard-layer">
      <HazardMap
        class="hazard-layer__map"
        :counties="counties"
        :warnings="mapWarnings"
        :risk-points="visibleRiskPoints"
        :region-key="regionKey"
        :show-county="showCounty"
        :show-county-name="showCountyName"
        :show-town="showTown"
        :show-town-name="showTownName"
        :show-clip="showClip"
        @select-warning="openWarningDetail"
      />

      <!-- 左侧风险面板与控制列同处一行：flex 拉伸使两者高度一致，底边对齐 -->
      <div class="hazard-layer__columns">
        <aside class="hazard-layer__left">
          <HazardRiskPanel :date="currentDate" :counties="counties" />
        </aside>

        <!-- 控制列：地区选择 → 地图 → 行业底座（与新能源页同一套控制组样式） -->
        <div class="hazard-layer__side">
          <div class="control-groups">
            <section class="control-panel neon-border">
              <header>
                <span>地区选择</span>
                <button
                  class="panel-collapse"
                  type="button"
                  :aria-expanded="!regionCollapsed"
                  :aria-label="regionCollapsed ? '展开地区选择' : '收起地区选择'"
                  @click="regionCollapsed = !regionCollapsed"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" :class="{ 'is-collapsed': regionCollapsed }">
                    <path
                      d="M3.6 10.2 8 5.8l4.4 4.4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </header>
              <div v-show="!regionCollapsed" class="check-grid area-grid">
                <span
                  v-for="option in HUZHOU_REGION_OPTIONS"
                  :key="option.key"
                  class="area-item"
                  :class="{ active: regionKey === option.key }"
                  @click="regionKey = option.key"
                >
                  {{ option.name }}
                </span>
              </div>
            </section>

            <section class="control-panel neon-border">
              <header>
                <span>地图</span>
                <button
                  class="panel-collapse"
                  type="button"
                  :aria-expanded="!mapCollapsed"
                  :aria-label="mapCollapsed ? '展开地图开关' : '收起地图开关'"
                  @click="mapCollapsed = !mapCollapsed"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" :class="{ 'is-collapsed': mapCollapsed }">
                    <path
                      d="M3.6 10.2 8 5.8l4.4 4.4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </header>
              <div v-show="!mapCollapsed">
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
                </div>
                <div class="check-row">
                  <span class="check-item" @click="showClip = !showClip">
                    <span class="checkbox" :class="{ checked: showClip }"></span>地图裁边
                  </span>
                </div>
              </div>
            </section>
          </div>

          <IndustryBasePanel v-model="industryKeys" />
        </div>
      </div>

      <div class="hazard-layer__right">
        <HazardLegend />
      </div>

      <WeatherWarningDialog />
    </div>
  </div>
</template>

<style scoped>
.hazard-root {
  position: relative;
  overflow: hidden;
}

/* UI 稿的地图底色是纯色 #1a315b：去掉全局 dashborad 的渐变、网格和左右压暗 */
.hazard-dashboard {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: #1a315b;
}

.hazard-dashboard::before,
.hazard-dashboard::after {
  display: none;
}

.hazard-layer {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  pointer-events: none;
}

.hazard-layer__map {
  position: absolute;
  inset: 0;
  pointer-events: auto;
}

/* 左侧风险面板与控制列同处一个 flex 行：行高取两者内容较大值，
   align-items: stretch 让两侧等高、底边自然对齐；超出可用高度时在面板内部滚动 */
.hazard-layer__columns {
  position: absolute;
  left: var(--edge-x);
  top: calc(var(--header-h) + clamp(0.15rem, 0.5vh, 0.45rem));
  display: flex;
  align-items: stretch;
  gap: var(--panel-gap);
  max-height: calc(100% - var(--header-h) - clamp(0.15rem, 0.5vh, 0.45rem) - var(--edge-bottom));
  pointer-events: none;
}

.hazard-layer__left,
.hazard-layer__side {
  pointer-events: auto;
}

/* 左侧风险统计紧贴顶栏下沿，高度跟随同行控制列 */
.hazard-layer__left {
  width: clamp(19rem, 20.6vw, 27rem);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 控制列：风险面板右邻，自上而下 地区选择 → 地图 → 行业底座 */
.hazard-layer__side {
  width: clamp(13rem, 14vw, 18rem);
  display: flex;
  flex-direction: column;
  gap: var(--panel-gap);
  min-height: 0;
}

/* 行业底座随内容高度，超出可用高度时在面板内部滚动 */
.hazard-layer__side :deep(.industry-panel) {
  flex: 0 1 auto;
}

/* 色标整体垂直居中 */
.hazard-layer__right {
  position: absolute;
  right: var(--edge-x);
  top: 0;
  bottom: var(--edge-bottom);
  display: flex;
  align-items: center;
  pointer-events: auto;
}

.hazard-state {
  position: absolute;
  top: calc(var(--header-h) + clamp(0.2rem, 1vh, 0.8rem));
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: clamp(0.3rem, 0.8vh, 0.6rem) clamp(0.8rem, 1.2vw, 1.4rem);
  color: #eaf6ff;
  font-size: clamp(0.76rem, 0.84vw, 1rem);
  background: linear-gradient(180deg, rgba(20, 74, 136, 0.94), rgba(9, 38, 78, 0.96));
  border: 1px solid rgba(94, 176, 246, 0.72);
  border-radius: 999px;
  box-shadow: 0 0 0.8rem rgba(34, 140, 220, 0.4);
  pointer-events: auto;
}

.hazard-state--error {
  color: #ffb4b4;
  border-color: rgba(255, 145, 145, 0.7);
}

.hazard-spinner {
  width: 0.9em;
  height: 0.9em;
  border: 2px solid rgba(120, 210, 255, 0.35);
  border-top-color: #7fdcff;
  border-radius: 50%;
  animation: hazard-spin 0.8s linear infinite;
}

.hazard-retry-btn {
  padding: 0.15rem 0.7rem;
  color: #eaf6ff;
  font-size: inherit;
  background: rgba(0, 90, 160, 0.9);
  border: 1px solid rgba(86, 200, 255, 0.75);
  border-radius: 0.3rem;
  cursor: pointer;
}

.hazard-retry-btn:hover {
  background: rgba(10, 110, 190, 0.95);
}

@keyframes hazard-spin {
  to { transform: rotate(360deg); }
}

/* ---------- 地图控制组：地区选择 / 地图（样式对齐新能源页 / 首页 MapControlGroup） ---------- */
.control-groups {
  display: flex;
  flex-direction: column;
  gap: var(--panel-gap);
  flex: 0 0 auto;
}

.control-panel {
  overflow: hidden;
  box-sizing: border-box;
  padding: clamp(0.45rem, 0.85vh, 0.55rem) 0.65rem clamp(0.5rem, 0.9vh, 0.65rem);
  background: rgba(0, 57, 103, 0.9);
  border-width: 1px 1px 1px 0;
  border-style: solid;
  border-color: #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
  border-radius: 0.37vh 0.37vh 0.21vw 0.21vw;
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

/* 标题条右侧的折叠箭头 */
.panel-collapse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: clamp(0.9rem, 0.95vw, 1.15rem);
  height: clamp(0.9rem, 0.95vw, 1.15rem);
  padding: 0;
  color: #9fd8ff;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.panel-collapse svg {
  width: 100%;
  height: 100%;
  transition: transform 0.2s ease;
}

.panel-collapse svg.is-collapsed {
  transform: rotate(180deg);
}

.check-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.area-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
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

.check-row {
  display: flex;
  align-items: center;
  margin-top: clamp(0.3rem, 0.8vh, 0.5rem);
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
</style>
