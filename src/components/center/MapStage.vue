<template>
  <main class="map-stage fade-in" :class="{ 'is-convection': store.isConvectionMode }" v-loading="store.mapRenderData.loading">
    <h2 class="map-title">{{ title }}</h2>
    <div class="weather-icons">
    </div>

    <!-- 预警信号只在首页显示：强对流专题不渲染顶部预警图标轮播 -->
    <WeatherWarningNotice v-if="!store.isConvectionMode" />
    <!--
      控制组与「功能选择」进同一条纵向流：面板增删、折叠时后者自动让位，不再用固定 top 百分比互相压盖。
      .left-stack 与 .map-stage 完全重合，所以 Fragment 里那三条时间条和输电线路图例
      （仍是 absolute + right/top 定位）的锚点与改造前一致。
    -->
    <div class="left-stack">
      <MapControlGroup :groups="layerGroups" />
      <LayerToolbar v-if="!store.isConvectionMode" :items="toolbar" :active="activeToolbar" :query-placeholder="queryPlaceholder" />
    </div>
    <MapCore class="map-canvas" :warnings="warnings" />
    <FactorAnalysisDialog />
    <TemperatureLegend />
    <!-- 刷新时保留旧网格：整列 v-loading 不触发，这里给一个不遮挡地图的轻提示 -->
    <div v-if="showUpdating" class="map-updating-indicator">更新中…</div>
    <!-- 无数据且非加载/异常态时给出空状态，避免只显示空地图无从判断 -->
    <div v-if="showEmptyState" class="map-empty-state">
      <span>暂无数据</span>
      <small>请选择要素或调整时间后重试</small>
    </div>
    <div v-if="store.isConvectionMode && store.mapRenderData.convectionData" class="convection-risk-legend">
      <div class="convection-risk-title">风险<br>等级</div>
      <div class="convection-risk-item high">红色风险</div>
      <div class="convection-risk-item middle">黄色风险</div>
      <div class="convection-risk-item low">低风险</div>
    </div>

    <div class="map-bottom-tabs">
      <Transition name="tab-fade" mode="out-in">
        <div class="tab-group" :key="store.isConvectionRiskFactor ? 'risk' : 'normal'">
          <template v-if="store.isConvectionRiskFactor">
            <button class="mini-tab" :class="{ active: store.productMode === 'live' }" type="button" @click="store.setProductMode('live')">0-2h（实况）</button>
            <button class="mini-tab" :class="{ active: store.productMode === 'forecast' }" type="button" @click="store.setProductMode('forecast')">0-24h（预报）</button>
          </template>
          <template v-else>
            <button
              class="mini-tab"
              :class="{ active: store.isConvectionMode || store.productMode === 'live' }"
              type="button"
              :disabled="store.isConvectionMode"
              @click="!store.isConvectionMode && store.setProductMode('live')"
            >
              {{ liveTabLabel }}
            </button>
            <button v-if="!store.isConvectionMode" class="mini-tab" :class="{ active: store.productMode === 'forecast' }" type="button" @click="store.setProductMode('forecast')">预报</button>
          </template>
        </div>
      </Transition>
      <!-- <div class="datepicker-wrapper">
        <el-date-picker
          v-model="baseTimeModel"
          type="datetime"
          format="YYYY年MM月DD日 HH时"
          date-format="YYYY年MM月DD日"
          time-format="HH时"
          placeholder="选择时间"
          :clearable="false"
        />
      </div> -->
    </div>
    <TimeAxis :timeline="timeline" />
  </main>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import dayjs from 'dayjs'
import type { LayerGroup } from '../../types/dashboard'
import LayerToolbar from './LayerToolbar.vue'
import MapControlGroup from './MapControlGroup.vue'
import TemperatureLegend from './TemperatureLegend.vue'
import MapCore from './MapCore.vue'
import FactorAnalysisDialog from './FactorAnalysisDialog.vue'
import TimeAxis from './TimeAxis.vue'
import WeatherWarningNotice from './WeatherWarningNotice.vue'
import { useLayerToolbarStore, useMapStore } from '@/store'
import type { WarningItem } from '@/store/warningStore'

const store = useMapStore()
const layerToolbarStore = useLayerToolbarStore()

/** 保留旧网格刷新中的轻提示：整列 v-loading 被 isGridStale 抑制，用这里告诉用户数据正在更新 */
const showUpdating = computed(
  () => !store.mapRenderData.loading
    && (store.isGridStale || layerToolbarStore.anyLayerLoading)
    && !store.mapRenderData.error,
)

/** 无网格/无风险数据且非加载、非错误态时展示空状态。
 *  首次取数完成前不显示，避免冷启动先闪一下「暂无数据」再出图。 */
const showEmptyState = computed(() => store.hasLoadedOnce
  && !store.mapRenderData.loading
  && !store.mapRenderData.error
  && !store.isGridStale
  && !layerToolbarStore.anyLayerLoading
  && !store.mapRenderData.gridData
  && !store.mapRenderData.convectionData
  && !store.mapRenderData.radarImageUrl)

/** 强对流专题只有一个底部标签：实况类选项显示“实况”，要素/概率/确定性预报选项显示“预报” */
const liveTabLabel = computed(() => (store.isConvectionForecastOption ? '预报' : '实况'))

/** 桥接 Date <-> dayjs，v-model 返回的是 Date 对象 */
const baseTimeModel = computed<Date>({
  get: () => store.baseTime.toDate(),
  set: (val) => {
    if (val) store.baseTime = dayjs(val)
  },
})

const props = defineProps<{
  title: string
  queryPlaceholder: string
  toolbar: string[]
  activeToolbar: string
  layerGroups: LayerGroup[]
  timeline: Array<{ dateTime: string; filePath: string }>
  warnings: WarningItem[]
}>()
</script>

<style scoped>
.map-stage {
  grid-column: 2;
  grid-row: 2;
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  z-index: 1;
  /* 地图画布顶部压到标题背景下方的距离只跟纵向布局有关，不能跟左右栏收缩的横向 gap 绑定 */
  --map-canvas-offset-y: calc(clamp(0.8rem, 1.4vw, 1.7rem) - 1.15vh);
  transition: width var(--layout-transition), transform var(--layout-transition);
}

.map-stage :deep(.control-groups),
.map-stage :deep(.layer-toolbar),
.map-stage :deep(.time-axis),
.map-stage :deep(.map-bottom-tabs),
.map-stage :deep(.radar-time-switch),
.map-stage :deep(.electric-line-legend) {
  transition: left var(--layout-transition), right var(--layout-transition), width var(--layout-transition), transform var(--layout-transition), opacity var(--layout-transition);
}

/* 控制组与「功能选择」共用的纵向流：用 inset:0 让容器与 .map-stage 完全重合，Fragment 里
   right/top 绝对定位的时间条与图例锚点因此和改造前一致；容器自身不接收事件。
   顶部留白（原 .control-groups 的 top: 4.3%）用 ::before 占位：百分比 padding 会按宽度算，
   flex-basis 才是按高度算，和原来的 top 百分比同一基准。 */
.left-stack {
  --left-stack-gap: 0;
  /* 图层控制组与「功能选择」共用同一宽度：两者左边缘由 flex 流对齐，
     宽度一致才能让右边缘也齐平（之前各写一套 clamp，右边会差十几像素） */
  --left-stack-width: clamp(8.5rem, 10.7vw, 10.2rem);
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--left-stack-gap);
  pointer-events: none;
}

/* 顶部留白占位：原 .control-groups 的 top: 4.3% 是按舞台高度算的，这里去掉与下一个 item 的
   gap 后作为 flex-basis（列向时按高度解析），让第一块面板落在原来的位置 */
.left-stack::before {
  content: '';
  flex: 0 0 calc(4.3% - var(--left-stack-gap));
}

.convection-risk-legend {
  position: absolute;
  right: 1.7%;
  top: 36%;
  z-index: 7;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: clamp(1.45rem, 1.5vw, 1.85rem);
  color: #fff;
  font-weight: 800;
  font-size: clamp(0.72rem, 0.78vw, 0.9rem);
  line-height: 1.05;
  text-align: center;
  text-shadow: 0 0 0.32rem rgba(0, 12, 32, 0.86);
}

.convection-risk-title {
  margin-bottom: 0.28rem;
}

.convection-risk-item {
  min-height: clamp(3.2rem, 8vh, 4.65rem);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.22rem 0.12rem;
  writing-mode: vertical-rl;
  letter-spacing: 0;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
}

.convection-risk-item.high {
  background: #f14b57;
}

.convection-risk-item.middle {
  color: #3b3412;
  background: #ffda5a;
  text-shadow: none;
}

.convection-risk-item.low {
  color: #0d2b1c;
  background: #52d195;
  text-shadow: none;
}

.map-title {
  position: absolute;
  top: 0.4%;
  left: 18%;
  right: 13%;
  margin: 0;
  text-align: center;
  color: #fff;
  font-size: var(--font-page-title);
  line-height: 1.35;
  font-weight: 750;
  letter-spacing: 0.05em;
  z-index: 5;
}

.weather-icons {
  position: absolute;
  right: 13%;
  top: 3%;
  display: flex;
  gap: 0.5rem;
  z-index: 7;
}

.warn-icon {
  width: clamp(2.65rem, 2.5vw, 3.2rem);
  aspect-ratio: 0.88;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid #dbeeff;
  color: #f6ff30;
  font-size: clamp(1.25rem, 1.35vw, 1.75rem);
  background: linear-gradient(180deg, rgba(250, 244, 72, 0.84), rgba(24, 144, 205, 0.76));
  box-shadow: 0 0 0.5rem rgba(254, 246, 85, 0.65);
}

.warn-icon small {
  font-size: 0.62rem;
  color: #fff;
  letter-spacing: 0;
}

.map-canvas {
  position: absolute;
  width: calc(100vw);
  height: calc(100% + var(--edge-bottom) + var(--map-canvas-offset-y));
  left: 0;
  top: calc(-1 * var(--map-canvas-offset-y));
  z-index: 1;
  transition: left var(--layout-transition), top var(--layout-transition), width var(--layout-transition), height var(--layout-transition);
}

.map-stage.is-convection .map-canvas {
  left: calc(0px - var(--layout-side-current) - var(--layout-gap-current) - var(--edge-x));
}

.map-vignette {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, rgba(5, 18, 34, 0.3), transparent 20%, transparent 80%, rgba(5, 18, 34, 0.36)),
    linear-gradient(180deg, rgba(2, 15, 30, 0.28), transparent 36%, rgba(2, 15, 30, 0.24));
  z-index: 3;
}

.changxing {
  left: 45%;
  top: 25%;
}

.huzhou {
  left: 60%;
  top: 42%;
}

.anji {
  left: 31%;
  top: 59%;
}

.deqing {
  left: 55%;
  top: 71%;
}

.map-bottom-tabs {
  position: absolute;
  left: 0;
  bottom: 7.2%;
  display: flex;
  gap: 0.6rem;
  z-index: 7;
}

.tab-group {
  display: flex;
  gap: 0.6rem;
}

.mini-tab:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.mini-tab {
  height: clamp(1.8rem, 2.4vh, 1.8rem);
  min-width: 6.2rem;
  padding: 0 0.75rem;
  border: 1px solid rgba(31, 173, 255, 0.664);
  border-radius: 0.25rem;
  color: #dff8ff;
  font-size: var(--font-small);
  font-weight: 500;
  background-image: url('../../assets/bottom-button.png');
  background-size: 100% 100%;
  background-repeat: no-repeat;
  cursor: pointer;
}

.mini-tab.active {
  color: #ffe343;
  background-image: url('../../assets/bottom-button_active.png');
}

.datepicker-wrapper {
  min-width: 11.8rem;
  background: rgba(0, 57, 103, .9);
  border: 1px solid #336ec799;
  border-radius: 4px;
  padding: 2px;
}

.datepicker-wrapper :deep(*) {
  background: rgba(0, 57, 103, .9) !important;
  background-color: rgba(0, 57, 103, .9) !important;
}

.datepicker-wrapper :deep(.el-input__wrapper) {
  border: none !important;
  box-shadow: none !important;
}

.datepicker-wrapper :deep(.el-input__inner) {
  color: #dff8ff !important;
}

/* 刷新时保留旧网格的轻提示：不遮挡地图、不拦截指针 */
.map-updating-indicator {
  position: absolute;
  left: 50%;
  top: 0.6rem;
  transform: translateX(-50%);
  z-index: 8;
  padding: 0.18rem 0.6rem;
  border: 1px solid rgba(31, 173, 255, 0.55);
  border-radius: 0.9rem;
  background: rgba(0, 30, 60, 0.68);
  color: #dff8ff;
  font-size: var(--font-small);
  letter-spacing: 0.05em;
  pointer-events: none;
}

.map-empty-state {
  position: absolute;
  left: 50%;
  top: 46%;
  transform: translate(-50%, -50%);
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.3rem;
  color: rgba(223, 248, 255, 0.82);
  font-size: var(--font-body);
  text-shadow: 0 0 0.3rem rgba(0, 12, 32, 0.9);
  pointer-events: none;
}

.map-empty-state small {
  font-size: var(--font-small);
  color: rgba(223, 248, 255, 0.58);
}

/* 底部产品模式标签切换淡入淡出：只动透明度，不触发地图重绘 */
.tab-fade-enter-active,
.tab-fade-leave-active {
  transition: opacity 0.18s ease;
}

.tab-fade-enter-from,
.tab-fade-leave-to {
  opacity: 0;
}

/* loading 遮罩半透明 */
:deep(.el-loading-mask) {
  background-color: rgba(0, 30, 60, 0.411) !important;
}
</style>
