<template>
  <BasePanel title="短临预报" class-name="short-forecast" body-class="short-body">
    <template #title-extra>
      <span class="update-time">{{ updateTime }}</span>
    </template>
    <p class="forecast-lines">{{ text }}</p>
  </BasePanel>
</template>

<script setup lang="ts">
import BasePanel from '../common/BasePanel.vue'

defineProps<{
  text: string
  updateTime: string
}>()
</script>

<style scoped>
/* 左栏三块高度比 236 : 181 : 377 */
.short-forecast {
  /* flex: 181 1 0; */
  min-height: 0;
}

.update-time {
  color: rgb(178, 213, 249);
  font-size: clamp(0.72rem, 0.78vw, 0.92rem);
  letter-spacing: 0.02em;
}

.forecast-lines {
  flex: 0 0 auto;
  margin: 0;
  color: #fff;
  font-size: clamp(0.62rem, 0.84vw, 1.05rem);
  line-height: 2.05;
  text-align: left;
  white-space: pre-line;
}
</style>

<!-- panel-body 由 BasePanel 渲染，父组件 scoped 样式命中不到，body 相关规则放非 scoped -->
<style>
.short-body {
  display: flex;
  flex-direction: column;
  padding-left: clamp(0.9rem, 1.05vw, 1.2rem);
  padding-right: clamp(0.9rem, 1.05vw, 1.2rem);
  padding-top: clamp(0.6rem, 1.05vh, 0.85rem);
  /* 高度变小时允许纵向滚动，避免正文被裁掉 */
  overflow-x: hidden;
  overflow-y: auto;
}
</style>
