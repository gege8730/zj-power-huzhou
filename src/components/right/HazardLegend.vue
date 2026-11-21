<script setup lang="ts">
import { HAZARD_LEVELS } from '@/types/geohazard'

/** 色块内文字颜色：黄色档底色过亮，用深色字，与强对流「不出现」档一致 */
const TEXT_COLOR: Record<string, string> = {
  red: '#ffffff',
  orange: '#ffffff',
  yellow: '#3b3412',
  green: '#0d2b1c',
}
</script>

<template>
  <!-- 与强对流页「风险等级」色标同款：标题在上，下方逐段实心色块内竖排文字 -->
  <div class="hazard-legend">
    <div class="hazard-legend__title">风险<br>等级</div>
    <div
      v-for="item in HAZARD_LEVELS"
      :key="item.key"
      class="hazard-legend__item"
      :class="{ 'is-light': item.key === 'yellow' || item.key === 'green' }"
      :style="{ backgroundColor: item.color, color: TEXT_COLOR[item.key] ?? '#ffffff' }"
    >
      {{ item.label }}
    </div>
  </div>
</template>

<style scoped>
.hazard-legend {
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

.hazard-legend__title {
  margin-bottom: 0.28rem;
}

.hazard-legend__item {
  min-height: clamp(3.2rem, 8vh, 4.65rem);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.22rem 0.12rem;
  writing-mode: vertical-rl;
  letter-spacing: 0;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
}

/* 黄色档底色最亮，去掉深色描边以保证对比度 */
.hazard-legend__item.is-light {
  text-shadow: none;
}
</style>
