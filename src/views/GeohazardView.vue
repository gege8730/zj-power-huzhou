<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import TopHeader from '@/components/common/TopHeader.vue'
import HazardMap from '@/components/center/HazardMap.vue'
import WeatherWarningDialog from '@/components/center/WeatherWarningDialog.vue'
import HazardRiskPanel from '@/components/left/HazardRiskPanel.vue'
import IndustryBasePanel from '@/components/left/IndustryBasePanel.vue'
import { INDUSTRY_BASE_KEYS } from '@/components/left/industryBaseShared'
import HazardLegend from '@/components/right/HazardLegend.vue'
import { getHazardForecast } from '@/api/geohazard'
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

/** 行业底座默认全选 */
const industryKeys = ref<string[]>([...INDUSTRY_BASE_KEYS])

/** 底部胶囊只展示日期（UI 稿无星期） */
const dateLabel = computed(() => dayjs(currentDate.value).format('YYYY-MM-DD'))

const loadForecast = async () => {
  loading.value = true
  try {
    const result = await getHazardForecast(currentDate.value)
    counties.value = result.counties
  } catch (error) {
    counties.value = []
    console.error('[GeohazardView] 风险预警加载失败', error)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadForecast()
  // 预警图标与详情弹窗复用首页的 warningStore，进页面即拉一次
  warningStore.loadWarnings()
})
</script>

<template>
  <div class="screen-root hazard-root">
    <div class="dashboard hazard-dashboard"></div>
    <TopHeader variant="page" />

    <div class="hazard-layer">
      <HazardMap
        class="hazard-layer__map"
        :counties="counties"
        :warnings="warningStore.warnings"
        @select-warning="openWarningDetail"
      />

      <aside class="hazard-layer__left">
        <HazardRiskPanel :date="currentDate" :counties="counties" />
      </aside>

      <div class="hazard-layer__industry">
        <IndustryBasePanel v-model="industryKeys" />
      </div>

      <div class="hazard-layer__right">
        <HazardLegend />
      </div>

      <WeatherWarningDialog />

      <div class="hazard-date-chip">
        <svg class="hazard-date-chip__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect x="3" y="5.5" width="18" height="15" rx="2.4" fill="currentColor" />
          <rect x="5.6" y="10.4" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="10.5" y="10.4" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="15.4" y="10.4" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="5.6" y="14.6" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="10.5" y="14.6" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="15.4" y="14.6" width="3" height="2.6" rx="0.5" fill="#0a2547" />
          <rect x="7.4" y="2.6" width="2.4" height="4" rx="1.2" fill="currentColor" />
          <rect x="14.2" y="2.6" width="2.4" height="4" rx="1.2" fill="currentColor" />
        </svg>
        <span>{{ dateLabel }}</span>
      </div>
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

.hazard-layer__left,
.hazard-layer__right,
.hazard-layer__industry {
  position: absolute;
  bottom: var(--edge-bottom);
  pointer-events: auto;
}

/* 左侧风险统计紧贴顶栏下沿，行业底座贴在它右侧 */
.hazard-layer__left {
  left: var(--edge-x);
  top: calc(var(--header-h) + clamp(0.15rem, 0.5vh, 0.45rem));
  bottom: auto;
  width: clamp(19rem, 20.6vw, 27rem);
  height: clamp(17rem, 42vh, 26rem);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 行业底座：风险面板右邻，图例与地图都不遮挡 */
.hazard-layer__industry {
  left: calc(var(--edge-x) + clamp(19rem, 20.6vw, 27rem) + var(--panel-gap));
  top: calc(var(--header-h) + clamp(0.15rem, 0.5vh, 0.45rem));
  bottom: auto;
  width: clamp(13rem, 14vw, 18rem);
  display: flex;
  flex-direction: column;
  min-height: 0;
  pointer-events: auto;
}

/* 色标整体垂直居中 */
.hazard-layer__right {
  right: var(--edge-x);
  top: 0;
  display: flex;
  align-items: center;
}

.hazard-date-chip {
  position: absolute;
  left: 50%;
  bottom: clamp(0.6rem, 1.6vh, 1.2rem);
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: clamp(0.3rem, 0.42vw, 0.5rem);
  padding: clamp(0.14rem, 0.4vh, 0.26rem) clamp(0.75rem, 1.15vw, 1.25rem);
  font-size: clamp(0.76rem, 0.84vw, 1rem);
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #eaf6ff;
  border: 1px solid rgba(94, 176, 246, 0.72);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(20, 74, 136, 0.92), rgba(9, 38, 78, 0.94));
  box-shadow: 0 0 0.7rem rgba(34, 140, 220, 0.42), inset 0 0 0.7rem rgba(60, 180, 255, 0.22);
  pointer-events: none;
}

.hazard-date-chip__icon {
  width: clamp(0.82rem, 0.92vw, 1.1rem);
  height: clamp(0.82rem, 0.92vw, 1.1rem);
  flex: 0 0 auto;
  color: #35c8ff;
  filter: drop-shadow(0 0 0.3rem rgba(53, 200, 255, 0.75));
}
</style>
