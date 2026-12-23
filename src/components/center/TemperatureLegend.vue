<template>
  <div
    v-if="store.isConvectionCategoricalProduct"
    class="deterministic-legend"
    :class="{ 'with-electric-line-legend': layerStore.electricLineLegendVisible }"
  >
    <div class="deterministic-title">风险<br>等级</div>
    <div class="deterministic-item occur" :style="{ backgroundColor: occurColor }">出现</div>
    <div class="deterministic-item none">不出现</div>
  </div>
  <div
    v-else-if="!store.isConvectionRiskView && legendItems.length"
    class="legend-wrap"
    :class="{ 'with-electric-line-legend': layerStore.electricLineLegendVisible }"
  >
    <div class="legend-unit">{{ legendUnit }}</div>
    <div class="legend-body">
      <div class="legend-labels">
        <span v-for="(item, index) in legendItems" :key="index">{{ item.displayValue }}</span>
      </div>
      <div class="legend-bar">
        <span
          v-for="item in legendItems"
          :key="`${item.value}-${item.color}`"
          class="legend-color"
          :style="{ backgroundColor: item.color }"
          v-show="item.value !== -999999"
        ></span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useLayerToolbarStore, useMapStore } from '@/store'

const store = useMapStore()
const layerStore = useLayerToolbarStore()

const legendItems = computed(() => {
  const stops = store.mapRenderData.colorConfig?.stops || []
  return [...stops]
    .filter((item) => item.value !== -999999)
    .sort((a, b) => b.value - a.value)
    .map((item) => ({
      ...item,
      displayValue: item.value === -999999 ? '' : formatValue(item.value),
    }))
})

const legendUnit = computed(() => store.mapRenderData.colorConfig?.unit || '')

/**
 * 「出现」色块跟随色标配置里的出现档，避免图例和地图配色不一致。
 * 色标里 -1 是不出现、0 及以上是出现，取最后一个 stop 的颜色。
 */
const occurColor = computed(() => {
  const stops = store.mapRenderData.colorConfig?.stops || []
  const occurStop = [...stops].sort((a, b) => a.value - b.value).filter((item) => item.value >= 0).pop()
  return occurStop?.color || '#f14b57'
})

const formatValue = (value: number) => Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, '')
</script>

<style scoped>
.deterministic-legend {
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
  font-size: var(--font-label);
  line-height: 1.05;
  text-align: center;
  text-shadow: 0 0 0.32rem rgba(0, 12, 32, 0.86);
  transition: transform 0.22s ease;
}

.deterministic-legend.with-electric-line-legend {
  transform: translateY(calc(-1 * clamp(5.2rem, 10vh, 7.2rem)));
}

.deterministic-title {
  margin-bottom: 0.28rem;
}

.deterministic-item {
  min-height: clamp(3.2rem, 8vh, 4.65rem);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.22rem 0.12rem;
  writing-mode: vertical-rl;
  letter-spacing: 0;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
}

/* 保底色，实际颜色由行内 style 跟随色标配置 */
.deterministic-item.occur {
  background: #f14b57;
}


.deterministic-item.none {
  color: #333;
  background: #fff;
  text-shadow: none;
}

.legend-wrap {
  position: absolute;
  right: 1.2%;
  top: 45%;
  width: clamp(3.35rem, 3.75vw, 4.35rem);
  height: 45%;
  z-index: 6;
  padding: clamp(0.45rem, 0.7vh, 0.7rem) clamp(0.38rem, 0.45vw, 0.55rem);
  /* background: linear-gradient(180deg, rgba(3, 43, 104, 0.92), rgba(4, 31, 82, 0.95));
  border: 1px solid rgba(56, 152, 238, 0.35);
  box-shadow: inset 0 0 1.1rem rgba(44, 132, 226, 0.22), 0 0 0.9rem rgba(0, 18, 45, 0.45); */
  box-sizing: border-box;
  transition: transform 0.22s ease;
}

.legend-wrap.with-electric-line-legend {
  transform: translateY(calc(-1 * clamp(5.2rem, 10vh, 7.2rem)));
}

.legend-unit {
  position: absolute;
  top: clamp(0.15rem, 0.25vh, 0.32rem);
  right: clamp(0.38rem, 0.45vw, 0.55rem);
  font-size: var(--font-small);
  color: #dff7ff;
  font-weight: 800;
  text-shadow: 0 0 0.35rem rgba(52, 187, 255, 0.55);
}

.legend-body {
  height: 100%;
  display: grid;
  grid-template-columns: 1fr clamp(0.55rem, 0.7vw, 0.82rem);
  gap: clamp(0.22rem, 0.32vw, 0.38rem);
  padding-top: clamp(0.7rem, 1.05vh, 0.95rem);
  box-sizing: border-box;
}

.legend-labels {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: right;
  font-size: var(--font-small);
  line-height: 1;
  font-weight: 600;
  color: #f4fbff;
  text-shadow: 0 0 0.25rem #00112c;
}

.legend-bar {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(4, 19, 51, 0.58);
  box-shadow: 0 0 0.42rem rgba(60, 177, 255, 0.16);
}

.legend-color {
  flex: 1 1 0;
  min-height: 0;
  border-bottom: 1px solid rgba(0, 20, 55, 0.48);
}

.legend-color:last-child {
  border-bottom: none;
}
</style>
