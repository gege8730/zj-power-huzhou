<template>
  <div class="layer-toolbar">
    <div class="layer-fn">
      <div class="layer-fn-head">
        <span class="layer-fn-title">功能选择</span>
        <button
          class="layer-fn-toggle"
          type="button"
          :class="{ collapsed }"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
        >
          <svg viewBox="0 0 12 8" width="100%" height="100%" aria-hidden="true">
            <path d="M1 7 L6 1 L11 7 Z" fill="currentColor" />
          </svg>
        </button>
      </div>

      <div v-show="!collapsed" class="layer-fn-grid">
        <div
          v-for="item in items"
          :key="item"
          class="tool-wrapper"
          @mouseenter="handleToolMouseEnter(item)"
          @mouseleave="handleToolMouseLeave(item)"
        >
          <button
            class="tool-item"
            :class="{ active: layerStore.isToolbarActive(layerStore.resolveToolbarKey(item)), disabled: isDisabledItem(item) }"
            type="button"
            :disabled="isDisabledItem(item)"
            @click="layerStore.handleToolbarClick(item)"
          >
            {{ item.replace(/\s/g, '') }}
          </button>

          <div
            v-if="isElectricLineItem(item) && electricLineMenuVisible"
            class="electric-line-submenu"
            @mouseenter="electricLineMenuVisible = true"
            @click.stop
          >
            <button
              class="electric-line-option tower-option"
              type="button"
              :class="{ checked: layerStore.electricLineTowerChecked }"
              @click.stop="layerStore.toggleElectricLineTower"
            >
              <span class="line-checkbox" :class="{ checked: layerStore.electricLineTowerChecked }"></span>
              <span>杆塔</span>
            </button>
            <div class="electric-line-option-divider"></div>
            <button
              v-for="option in layerStore.electricLineCategoryOptions"
              :key="option.key"
              class="electric-line-option"
              type="button"
              :class="{ checked: layerStore.isElectricLineCategoryChecked(option.key) }"
              @click.stop="layerStore.toggleElectricLineCategory(option.key)"
            >
              <span class="line-checkbox" :class="{ checked: layerStore.isElectricLineCategoryChecked(option.key) }"></span>
              <span>{{ option.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div v-if="hasRadarTime" class="radar-time-switch radar-time layer-time-row-0">
    <button
      class="time-arrow"
      type="button"
      :disabled="layerStore.radarIndex <= 0"
      @click="layerStore.prevRadar"
    >
      <ArrowLeftBold />
    </button>
    <span class="time-label">{{ layerStore.currentRadarLabel }}</span>
    <button
      class="time-arrow"
      type="button"
      :disabled="layerStore.radarIndex >= layerStore.radarImages.length - 1"
      @click="layerStore.nextRadar"
    >
      <ArrowRightBold />
    </button>
  </div>

  <div
    v-if="hasElectricLineTime"
    class="radar-time-switch electric-line-time"
    :class="electricLineTimeClass"
  >
    <span class="time-label">{{ layerStore.currentElectricLineLabel }}</span>
  </div>

  <div
    v-if="hasLightningTime"
    class="radar-time-switch lightning-time"
    :class="lightningTimeClass"
  >
    <span class="time-label">{{ layerStore.currentLightningLabel }}</span>
  </div>

  <div v-if="layerStore.electricLineLegendVisible" class="electric-line-legend">
    <div class="electric-line-legend-title">输电线路图例</div>
    <div class="electric-line-legend-row">
      <span class="legend-swatch icing"></span>
      <span>覆冰</span>
    </div>
    <div class="electric-line-legend-row">
      <span class="legend-swatch normal"></span>
      <span>未覆冰</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeftBold, ArrowRightBold } from '@element-plus/icons-vue'
import { useLayerToolbarStore } from '@/store'

defineProps<{
  items: string[]
  active: string
  queryPlaceholder: string
}>()

const layerStore = useLayerToolbarStore()
const electricLineMenuVisible = ref(false)
/** 「功能选择」面板收起状态（设计稿右上角三角箭头） */
const collapsed = ref(false)

const hasRadarTime = computed(() => layerStore.isRadarActive && layerStore.radarImages.length > 0)
const hasElectricLineTime = computed(() => layerStore.isElectricLineActive && !!layerStore.currentElectricLineLabel)
const hasLightningTime = computed(() => layerStore.isLightningActive && !!layerStore.currentLightningLabel)

const electricLineTimeClass = computed(() => getLayerTimeRowClass(hasRadarTime.value ? 1 : 0))
const lightningTimeClass = computed(() => getLayerTimeRowClass((hasRadarTime.value ? 1 : 0) + (hasElectricLineTime.value ? 1 : 0)))

const isElectricLineItem = (name: string) => layerStore.resolveToolbarKey(name) === 'line'

/**
 * 真实的禁用判定：
 * - 无法识别的工具名与「台风路径」（纯外链跳转）不受限制；
 * - 正在加载中的工具禁用，避免重复点击导致并发请求叠加（对应 radarLoading / lightningLoading /
 *   electricLineLoading 三个状态）；加载结束后自动恢复。
 * 刻意不按 productMode 禁用雷达/地闪/输电线路：它们是独立叠加的实时图层，与底图预报/实况模式无关，
 * 按模式禁用会误伤当前可用的工具。
 */
const isDisabledItem = (name: string) => {
  const key = layerStore.resolveToolbarKey(name)
  if (!key || key === 'typhoon') return false
  if (key === 'radar') return layerStore.radarLoading
  if (key === 'lightning') return layerStore.lightningLoading
  if (key === 'line') return layerStore.electricLineLoading
  return false
}

function getLayerTimeRowClass(rowIndex: number) {
  return `layer-time-row-${Math.min(rowIndex, 2)}`
}

const handleToolMouseEnter = (name: string) => {
  if (isElectricLineItem(name)) {
    electricLineMenuVisible.value = true
  }
}

const handleToolMouseLeave = (name: string) => {
  if (isElectricLineItem(name)) {
    electricLineMenuVisible.value = false
  }
}
</script>

<style scoped>
/* 与图层控制组同处 MapStage 的 .left-stack 纵向流，不再用固定 top 百分比定位。
   position: relative 只为让 z-index 继续生效（不脱离 flex 流）。 */
.layer-toolbar {
  position: relative;
  /* 与上方图层控制组同宽（宽度变量由 MapStage 的 .left-stack 提供），左右边缘才能对齐 */
  width: var(--left-stack-width, clamp(8.5rem, 10.7vw, 10.2rem));
  flex: 0 0 auto;
  z-index: 60;
  pointer-events: auto;
}

/* 「功能选择」浮层：与上方图层控制组（.control-panel / neon-border）完全同款 */
.layer-fn {
  display: flex;
  flex-direction: column;
  gap: clamp(0.42rem, 0.6vh, 0.62rem);
  padding: clamp(0.45rem, 0.85vh, 0.55rem) 0.65rem clamp(0.5rem, 0.9vh, 0.65rem);
  background: rgba(0, 57, 103, .9);
  border-width: 1px 1px 1px 0;
  border-style: solid;
  border-color: #336ec799;
  border-top-left-radius: .37037037vh;
  border-top-right-radius: .37037037vh;
  border-bottom-left-radius: .20833333vw;
  border-bottom-right-radius: .20833333vw;
  box-shadow: inset 1px 0 #67a3ff;
  box-sizing: border-box;
}

.layer-fn-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
}

.layer-fn-title {
  color: #f7fbff;
  font-size: clamp(0.72rem, 0.73vw, 0.9rem);
  font-weight: 800;
  letter-spacing: 0;
  white-space: nowrap;
}

.layer-fn-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: clamp(0.72rem, 0.86vw, 1rem);
  height: clamp(0.5rem, 0.6vw, 0.7rem);
  padding: 0;
  border: 0;
  background: transparent;
  color: #8fd4ff;
  cursor: pointer;
  transition: transform 0.2s ease, color 0.2s ease;
}

.layer-fn-toggle:hover {
  color: #fff;
}

.layer-fn-toggle.collapsed {
  transform: rotate(180deg);
}

.layer-fn-grid {
  display: flex;
  flex-wrap: wrap;
  gap: clamp(0.24rem, 0.34vw, 0.4rem);
}

.tool-wrapper {
  position: relative;
  display: flex;
}

.tool-item {
  min-height: clamp(1.25rem, 2.3vh, 1.6rem);
  padding: 0 0.2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(29, 141, 233, 0.5);
  border-radius: 0.12rem;
  color: #cfeaff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  font-weight: 400;
  font-family: inherit;
  line-height: 1;
  white-space: nowrap;
  background: rgba(3, 52, 104, 0.55);
  cursor: pointer;
  transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease;
}

.tool-item:hover {
  color: #fff;
  border-color: rgba(60, 190, 255, 0.85);
}

.tool-item:focus-visible {
  outline: 1px solid rgba(126, 228, 255, 0.85);
  outline-offset: 1px;
}

.tool-item.active {
  color: #fff;
  font-weight: 700;
  border-color: #7fd0ff;
  background: linear-gradient(180deg, rgba(58, 164, 255, 0.95), rgba(16, 110, 214, 0.95));
  box-shadow: 0 0 0.5rem rgba(49, 200, 255, 0.45);
}

.tool-item.disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.electric-line-submenu {
  position: absolute;
  left: 100%;
  top: 0;
  width: clamp(8.4rem, 9.2vw, 10.8rem);
  padding: clamp(0.45rem, 0.72vh, 0.6rem);
  display: flex;
  flex-direction: column;
  gap: clamp(0.35rem, 0.58vh, 0.5rem);
  background: rgba(0, 57, 103, 0.9);
  border-top-left-radius: .37037037vh;
  border-top-right-radius: .37037037vh;
  border-bottom-left-radius: .20833333vw;
  border-bottom-right-radius: .20833333vw;
  border: 1px solid #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
  box-sizing: border-box;
  z-index: 80;
  pointer-events: auto;
}

.electric-line-option {
  width: 100%;
  min-height: clamp(1.55rem, 2.35vh, 1.9rem);
  padding: 0 clamp(0.35rem, 0.45vw, 0.5rem);
  display: flex;
  align-items: center;
  gap: 0.42rem;
  border: 1px solid rgba(50, 166, 255, 0.24);
  border-radius: 0.16rem;
  color: #d8f2ff;
  background: rgba(0, 40, 86, 0.62);
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  text-align: left;
  cursor: pointer;
}

.electric-line-option-divider {
  height: 1px;
  margin: 0.08rem 0;
  background: rgba(103, 163, 255, 0.26);
}

.electric-line-option:hover,
.electric-line-option.checked {
  color: #fff9c7;
  background: rgba(17, 118, 200, 0.7);
  border-color: rgba(93, 214, 255, 0.62);
}

.line-checkbox {
  position: relative;
  width: 0.78rem;
  height: 0.78rem;
  flex: 0 0 0.78rem;
  border: 1px solid #1dbdff;
  background: rgba(0, 42, 89, 0.8);
}

.line-checkbox.checked {
  background: #1295ff;
}

.line-checkbox.checked::after {
  content: "✓";
  position: absolute;
  left: 0.05rem;
  top: -0.35rem;
  font-size: 0.95rem;
  color: #fff;
}

.radar-time-switch {
  position: absolute;
  right: 0;
  /* 父级 .left-stack 是 pointer-events:none 的整幅定位层，这里必须显式收回事件，否则翻帧按钮点不动 */
  pointer-events: auto;
  width:clamp(17.4rem, 16vw, 16.2rem);
  min-width: 0;
  height: clamp(1.86rem, 2.65vh, 2.18rem);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: clamp(0.12rem, 0.18vw, 0.24rem);
  padding: 0 clamp(0.22rem, 0.32vw, 0.36rem);
  background: linear-gradient(90deg, rgba(0, 57, 103, 0.24), rgba(12, 120, 212, 0.92), rgba(0, 57, 103, 0.24));
  border: 1px solid rgba(49, 200, 255, 0.32);
  box-shadow:
    inset 0 0 0.75rem rgba(49, 200, 255, 0.22),
    0 0 1rem rgba(12, 120, 212, 0.26);
  color: #dff8ff;
  font-size: clamp(0.78rem, 0.78vw, 0.92rem);
  font-weight: 500;
  text-shadow: 0 0 0.45rem rgba(49, 200, 255, 0.72);
  white-space: nowrap;
  z-index: 8;
}

.layer-time-row-0 {
  top: clamp(2.7rem, 4.7vh, 5.1rem);
}

.layer-time-row-1 {
  top: clamp(5.35rem, 8.9vh, 8.35rem);
}

.layer-time-row-2 {
  top: clamp(8rem, 13.1vh, 11.6rem);
}

.electric-line-time {
  color: #fff5c7;
}

.lightning-time {
  color: #fff;
}

.time-arrow {
  display: flex;
  align-items: center;
  justify-content: center;
  width: clamp(1.05rem, 1.3vw, 3.24rem);
  height: 100%;
  border: 0;
  background: transparent;
  color: #fff;
  font-size: clamp(1.12rem, 1.16vw, 1.34rem);
  cursor: pointer;
  text-shadow: 0 0 0.3rem rgba(255, 255, 255, 0.8);
}

.time-arrow:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.time-label {
  flex: 0 1 auto;
  min-width: 0;
  text-align: center;
  letter-spacing: 0.01em;
}

.electric-line-time .time-label,
.lightning-time .time-label {
  flex: 1 1 auto;
}

.electric-line-legend {
  position: absolute;
  right: 1.2%;
  bottom: clamp(3.3rem, 6.9vh, 4.9rem);
  /* 同 .radar-time-switch：父级 .left-stack 不接收事件 */
  pointer-events: auto;
  min-width: clamp(8.2rem, 8.4vw, 10.2rem);
  padding: clamp(0.55rem, 0.85vh, 0.76rem) clamp(0.62rem, 0.78vw, 0.9rem);
  background: rgba(0, 57, 103, 0.9);
  border-top-left-radius: .37037037vh;
  border-top-right-radius: .37037037vh;
  border-bottom-left-radius: .20833333vw;
  border-bottom-right-radius: .20833333vw;
  border: 1px solid #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
  box-sizing: border-box;
  color: #e7f8ff;
  z-index: 8;
}

.electric-line-legend-title {
  margin-bottom: clamp(0.35rem, 0.55vh, 0.5rem);
  color: #fff;
  font-size: clamp(0.72rem, 0.74vw, 0.88rem);
  font-weight: 800;
  letter-spacing: 0.05em;
  text-shadow: none;
}

.electric-line-legend-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  height: clamp(1.35rem, 2vh, 1.6rem);
  font-size: clamp(0.68rem, 0.7vw, 0.86rem);
  white-space: nowrap;
}

.legend-swatch {
  width: clamp(1.45rem, 1.6vw, 1.9rem);
  height: 0.24rem;
  border-radius: 999px;
  box-shadow: none;
}

.legend-swatch.icing {
  color: rgb(255, 0, 0);
  background: rgb(255, 0, 0);
}

.legend-swatch.normal {
  color: rgb(60, 255, 250);
  background: rgb(60, 255, 250);
}
</style>
