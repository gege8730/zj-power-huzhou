<template>
  <BasePanel title="七天预报" class-name="seven-day" body-class="seven-body">
    <WeeklyForecastPanel :listArray="days" :show-tip="false" :show-wind-level="false" />
  </BasePanel>
</template>

<script setup lang="ts">
import BasePanel from '../common/BasePanel.vue'
import WeeklyForecastPanel from '../left/WeeklyForecastPanel.vue'

defineProps<{
  days: any[]
}>()
</script>

<style scoped>
/* 右栏三块高度比 238 : 134 : 437 */
.seven-day {
  flex: 437 1 0;
  min-height: 0;
}

.seven-day :deep(.dayTempHeaderOfTimeBackBiew) {
  gap: 0.42rem;
}

.seven-day :deep(.weekTitle) {
  font-size: clamp(0.72rem, 0.86vw, 1.02rem);
}

.seven-day :deep(.weekDay) {
  font-size: clamp(0.74rem, 0.9vw, 1.06rem);
}

.seven-day :deep(.home7_temp) {
  font-size: clamp(0.72rem, 0.88vw, 1.04rem);
}

.seven-day :deep(.weatherIcon) {
  width: clamp(1.15rem, 1.5vw, 1.85rem);
  height: clamp(1.15rem, 1.5vw, 1.85rem);
}
</style>

<!-- panel-body 由 BasePanel 渲染，父组件的 scoped 样式无法命中，单独用非 scoped 块 -->
<style>
.seven-body {
  display: flex;
  flex-direction: column;
  padding: clamp(0.55rem, 0.9vh, 0.75rem) clamp(0.55rem, 0.7vw, 0.85rem);
  overflow: hidden;
}

.seven-body .home7dayBackView {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
}

.seven-body .dayTempHeaderBackBiew {
  flex: 0 0 auto;
  margin-bottom: 0.3rem;
}

.seven-body .dayTempBottomBackBiew {
  flex: 0 0 auto;
  margin-top: 0.1rem;
}

.seven-body .dayTempHContentBackBiew {
  flex: 1 1 auto;
  min-height: 5.5rem;
  height: auto;
}

/* 风向是 3 个字，列宽只有三十几像素，禁止断行 */
.seven-body .dayTempBottomBackBiew .home7_temp {
  white-space: nowrap;
  word-break: keep-all;
}
</style>
