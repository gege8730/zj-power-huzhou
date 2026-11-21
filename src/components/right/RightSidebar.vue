<template>
  <aside class="right-sidebar fade-in">
    <template v-if="!convection">
      <WarningPanel
        :tab-items="warningTabs"
        :row-items="warningRows"
        :severity-rows="warningSeverityRows"
        @open-list="emit('open-warning-list')"
      />
      <ImportantWeatherInfoPanel :text="importantInfoText" />
      <SevenDayForecastPanel :days="days" />
    </template>
  </aside>
</template>

<script setup lang="ts">
import type { MaterialFile, SimilarDay, WarningRow, WarningSummaryRow, WarningTab } from '../../types/dashboard'
import WarningPanel from './WarningPanel.vue'
import ImportantWeatherInfoPanel from './ImportantWeatherInfoPanel.vue'
import SevenDayForecastPanel from './SevenDayForecastPanel.vue'

withDefaults(
  defineProps<{
    warning: WarningRow
    similarDays: SimilarDay[]
    similarDate?: string
    materialTabs: string[]
    materialFiles: MaterialFile[]
    days: any[]
    importantInfoText?: string
    warningTabs?: WarningTab[]
    warningRows?: WarningSummaryRow[]
    /** 按影响程度分组的灾种行：红/橙/黄/蓝 tab 下的列表内容 */
    warningSeverityRows?: Record<string, WarningSummaryRow[]>
    convection?: boolean
  }>(),
  {
    importantInfoText: '当前无预报',
  },
)

const emit = defineEmits<{
  (e: 'preview-material', file: MaterialFile): void
  (e: 'open-warning-list'): void
}>()
</script>

<style scoped>
.right-sidebar {
  grid-column: 3;
  grid-row: 2;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--panel-gap);
  /* 地图的站点/乡镇文字浮签走 ol Overlay，z-index 高到 700+，
     右栏必须压到它上面，否则「南浔」这类标签会浮到面板之上。 */
  position: relative;
  z-index: 800;
}
</style>
