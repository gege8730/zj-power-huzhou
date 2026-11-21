<template>
  <BasePanel title="重要气象信息" class-name="important-info" body-class="info-body">
    <p class="info-text">{{ text }}</p>
  </BasePanel>
</template>

<script setup lang="ts">
import BasePanel from '../common/BasePanel.vue'

withDefaults(
  defineProps<{
    text?: string
  }>(),
  {
    text: '当前无预报',
  },
)
</script>

<style scoped>
/* 右栏三块高度比 238 : 134 : 437 */
.important-info {
  flex: 134 1 0;
  min-height: 0;
}

.info-text {
  margin: 0;
  color: #fff;
  font-size: clamp(0.88rem, 0.98vw, 1.18rem);
  line-height: 1.7;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}
</style>

<!-- panel-body 由 BasePanel 渲染，父组件 scoped 样式命中不到 -->
<style>
.info-body {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  padding: clamp(0.55rem, 0.95vh, 0.8rem) clamp(0.75rem, 0.85vw, 1rem);
  overflow: hidden;
}
</style>
