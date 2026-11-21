<script setup lang="ts">
import { computed } from 'vue'
import BasePanel from '@/components/common/BasePanel.vue'
import {
  HAZARD_LEVELS,
  getHazardLevelMeta,
  type HazardCountyRisk,
  type HazardRiskLevel,
} from '@/types/geohazard'

interface Props {
  /** 预警日期，展示在面板标题条右侧 */
  date: string
  /** 风险市县列表，空数组表示当前暂无风险 */
  counties: HazardCountyRisk[]
}

const props = defineProps<Props>()

/** 四档等级的数量统计，顺序固定为红 → 橙 → 黄 → 绿 */
const levelStatistics = computed(() =>
  HAZARD_LEVELS.map((level) => ({
    ...level,
    count: props.counties.filter((item) => item.level === level.key).length,
  })),
)

/** 统计条按当前最大数量归一；空数据时全部保持空条，与设计稿的空态一致 */
const maxCount = computed(() => Math.max(1, ...levelStatistics.value.map((item) => item.count)))

/** 列表按红 → 橙 → 黄 → 绿排序，同等级按市县名稳定排序 */
const sortedCounties = computed(() => {
  const order: Record<HazardRiskLevel, number> = { red: 0, orange: 1, yellow: 2, green: 3 }
  return [...props.counties].sort((left, right) => {
    const diff = order[left.level] - order[right.level]
    return diff !== 0 ? diff : left.name.localeCompare(right.name, 'zh-Hans-CN')
  })
})
</script>

<template>
  <!-- 外壳沿用首页侧栏的 BasePanel，标题条与其它大屏面板完全一致 -->
  <BasePanel title="县地质灾害风险统计" class-name="hazard-panel" body-class="hazard-body">
    <template #title-extra>
      <span class="hazard-date">{{ date }}</span>
    </template>

    <!-- 分组一：风险县数量统计 -->
    <div class="sub-title-row hazard-subtitle">风险县数量统计</div>
    <ul class="hazard-stat">
      <li v-for="item in levelStatistics" :key="item.key" class="hazard-stat__row">
        <span class="hazard-stat__label" :style="{ color: item.color }">{{ item.label }}</span>
        <span class="hazard-stat__track">
          <span
            v-if="item.count"
            class="hazard-stat__fill"
            :style="{
              width: (item.count / maxCount) * 100 + '%',
              background: 'linear-gradient(90deg,' + item.deepColor + ',' + item.color + ')',
            }"
          ></span>
          <em v-if="item.count" class="hazard-stat__value" :style="{ color: item.color }">
            {{ item.count }}
          </em>
        </span>
      </li>
    </ul>

    <!-- 分组二：风险县列表 -->
    <div class="sub-title-row hazard-subtitle">风险县列表</div>
    <div class="hazard-table">
      <div class="hazard-table__head">
        <span class="hazard-table__cell hazard-table__cell--index">序号</span>
        <span class="hazard-table__cell hazard-table__cell--name">市县名称</span>
        <span class="hazard-table__cell hazard-table__cell--level">风险等级</span>
      </div>

      <div v-if="sortedCounties.length" class="hazard-table__body custom-scrollbar">
        <div v-for="(item, index) in sortedCounties" :key="item.adcode" class="hazard-table__row">
          <span class="hazard-table__cell hazard-table__cell--index">
            {{ String(index + 1).padStart(2, '0') }}
          </span>
          <span class="hazard-table__cell hazard-table__cell--name">{{ item.name }}</span>
          <span
            class="hazard-table__cell hazard-table__cell--level"
            :style="{ color: getHazardLevelMeta(item.level).color }"
          >
            {{ getHazardLevelMeta(item.level).label }}
          </span>
        </div>
      </div>

      <!-- 空态：蓝云 + 崩塌山体 + 地平弧，下方「当前暂无风险」 -->
      <div v-else class="hazard-empty">
        <svg class="hazard-empty__svg" viewBox="0 0 140 104" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="hazardEmptyFaceLight" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#dcecff" />
              <stop offset="100%" stop-color="#7cb2ff" />
            </linearGradient>
            <linearGradient id="hazardEmptyFaceMain" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#5c9dff" />
              <stop offset="100%" stop-color="#1657c8" />
            </linearGradient>
            <linearGradient id="hazardEmptyCloud" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2a6fd0" />
              <stop offset="100%" stop-color="#0a3d8c" />
            </linearGradient>
            <linearGradient id="hazardEmptyGround" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#15457f" />
              <stop offset="100%" stop-color="#061c3c" />
            </linearGradient>
          </defs>

          <!-- 地平弧 -->
          <ellipse cx="70" cy="85" rx="47" ry="11" fill="url(#hazardEmptyGround)" opacity="0.92" />

          <!-- 主峰：左受光面 + 右主面 + 裂缝 -->
          <path d="M71 26 L54 85 L71 85 Z" fill="url(#hazardEmptyFaceLight)" />
          <path d="M71 26 L98 85 L71 85 Z" fill="url(#hazardEmptyFaceMain)" />
          <path d="M71 30 L72.8 85" stroke="rgba(3, 26, 58, 0.5)" stroke-width="1.6" fill="none" />

          <!-- 崩落碎块 -->
          <path d="M78 44 l5 -3 4 4 -3 5 -5 -1 Z" fill="#6ba7ff" opacity="0.9" />
          <path d="M86 56 l4 -2 3 3 -2 4 -4 -1 Z" fill="#5796f6" opacity="0.85" />
          <path d="M80 66 l4 -2 3 3 -3 3 -4 -1 Z" fill="#4c8bef" opacity="0.8" />

          <!-- 云 -->
          <g fill="url(#hazardEmptyCloud)" opacity="0.85">
            <circle cx="34" cy="50" r="8" />
            <circle cx="45" cy="46" r="10" />
            <circle cx="56" cy="51" r="7" />
            <rect x="30" y="50" width="32" height="8" rx="4" />
          </g>
          <g fill="url(#hazardEmptyCloud)" opacity="0.72">
            <circle cx="94" cy="36" r="6" />
            <circle cx="102" cy="33" r="7" />
            <circle cx="110" cy="37" r="5" />
            <rect x="92" y="36" width="22" height="6" rx="3" />
          </g>
          <circle cx="122" cy="52" r="3.6" fill="#2f74d4" opacity="0.5" />
          <circle cx="20" cy="66" r="3" fill="#2f74d4" opacity="0.42" />
        </svg>
        <p class="hazard-empty__text">当前暂无风险</p>
      </div>
    </div>
  </BasePanel>
</template>

<style scoped>
/* 面板本体的底、边、标题条由 BasePanel + 全局 .panel 提供，这里只控制高度分配 */
.hazard-panel {
  width: 100%;
  height: 100%;
  min-height: 0;
  flex: 1 1 0;
}

.hazard-date {
  font-size: clamp(0.72rem, 0.78vw, 0.9rem);
  letter-spacing: 0.04em;
  color: #cfe6fb;
}

/* 分组标题复用全局 .sub-title-row，与首页「短期预报 / 七天预报」同款 */
.hazard-subtitle {
  flex: 0 0 auto;
  font-weight: 700;
  letter-spacing: 0.05em;
}

/* ---------- 数量统计 ---------- */
.hazard-stat {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  gap: clamp(0.22rem, 0.55vh, 0.4rem);
  margin: 0 0 clamp(0.35rem, 0.8vh, 0.6rem);
  padding: 0;
  list-style: none;
}

.hazard-stat__row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  height: clamp(1.3rem, 2.45vh, 1.75rem);
  padding: 0 0.75rem;
  background: rgba(17, 75, 143, 0.65);
}

.hazard-stat__label {
  flex: 0 0 auto;
  font-size: clamp(0.78rem, 0.82vw, 0.98rem);
  letter-spacing: 0.04em;
}

.hazard-stat__track {
  position: relative;
  display: block;
  flex: 1;
  min-width: 0;
  height: 100%;
  margin-right: clamp(0.9rem, 2.4vw, 2.6rem);
  background: rgba(0, 51, 105, 0.55);
  box-shadow: inset 0 0 0.6rem rgba(2, 20, 46, 0.55);
  overflow: hidden;
}

.hazard-stat__fill {
  display: block;
  height: 100%;
  transition: width 0.5s ease;
}

.hazard-stat__value {
  position: absolute;
  right: 0.4rem;
  top: 50%;
  transform: translateY(-50%);
  font-size: clamp(0.72rem, 0.76vw, 0.9rem);
  font-style: italic;
  font-weight: 700;
}

/* ---------- 风险县列表 ---------- */
.hazard-table {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
}

.hazard-table__head {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  height: clamp(1.7rem, 3.1vh, 2.1rem);
  padding: 0 0.75rem;
  font-size: clamp(0.78rem, 0.84vw, 1rem);
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #eaf4ff;
  background: rgba(19, 79, 146, 0.82);
}

.hazard-table__cell--index {
  flex: 0 0 3.2rem;
  letter-spacing: 0.06em;
}

.hazard-table__cell--name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hazard-table__cell--level {
  flex: 0 0 5.4rem;
  text-align: right;
  font-weight: 600;
}

.hazard-table__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.hazard-table__row {
  display: flex;
  align-items: center;
  height: clamp(1.45rem, 2.5vh, 1.85rem);
  padding: 0 0.75rem;
  font-size: clamp(0.76rem, 0.8vw, 0.94rem);
  color: #cfe8fd;
  border-bottom: 1px solid rgba(38, 120, 200, 0.16);
}

.hazard-table__row:nth-child(2n) {
  background: rgba(10, 56, 108, 0.4);
}

/* ---------- 空态 ---------- */
.hazard-empty {
  flex: 1 1 auto;
  min-height: clamp(6.5rem, 15vh, 10rem);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0;
}

/* 空态插画不能被 flex 压扁，否则会缩成一条细线 */
.hazard-empty__svg {
  display: block;
  flex: 0 0 auto;
  width: clamp(6.2rem, 7.4vw, 9rem);
  height: auto;
  filter: drop-shadow(0 0 0.7rem rgba(30, 110, 210, 0.5));
}

.hazard-empty__text {
  margin: 0.1rem 0 0;
  flex: 0 0 auto;
  font-size: clamp(0.72rem, 0.76vw, 0.9rem);
  letter-spacing: 0.14em;
  color: #d3e6f8;
  text-shadow: 0 0 0.5rem rgba(70, 150, 240, 0.55);
}
</style>

<!-- panel-body 由 BasePanel 渲染，父组件 scoped 样式命中不到，body 相关规则放非 scoped -->
<style>
.hazard-body {
  display: flex;
  flex-direction: column;
  gap: clamp(0.1rem, 0.3vh, 0.24rem);
  overflow: hidden;
  padding-left: clamp(0.7rem, 0.85vw, 0.95rem);
  padding-right: clamp(0.7rem, 0.85vw, 0.95rem);
  padding-top: clamp(0.55rem, 0.95vh, 0.8rem);
  padding-bottom: clamp(0.55rem, 0.95vh, 0.8rem);
}
</style>
