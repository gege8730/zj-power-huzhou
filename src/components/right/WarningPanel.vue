<template>
  <BasePanel title="湖州气象预警" class-name="warning-panel" body-class="warning-body">
    <div class="warn-toolbar">
      <div class="warn-switch-group">
        <span class="warn-switch-label">预警图标</span>
        <button
          type="button"
          class="warn-switch"
          :class="{ 'is-on': warningStore.showNoticeIcons }"
          :aria-pressed="warningStore.showNoticeIcons"
          @click="warningStore.showNoticeIcons = !warningStore.showNoticeIcons"
        >
          <span class="warn-switch-knob"></span>
        </button>
      </div>
      <button type="button" class="warn-list-btn" @click="openDetail()">预警列表</button>
    </div>

    <div class="warn-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="warn-tab"
        :class="[`warn-tab--${tab.key}`, { 'is-active': activeTab === tab.key }]"
        @click="activeTab = tab.key"
      >
        <span class="warn-tab-name">{{ tab.name }}</span>
        <span class="warn-tab-count">({{ tab.count }})</span>
      </button>
    </div>

    <!-- 灾种 × 影响程度 矩阵：每行一个灾种，红/橙/黄/蓝四列分别是该灾种的条数（列含义由上方 tab 表达，不再重复表头） -->
    <div class="warn-table">
      <div class="warn-rows custom-scrollbar">
        <div v-for="row in matrixRows" :key="row.name" class="warn-row">
          <!-- 点灾种名：直接调起该灾种的第一条预警信号详情 -->
          <button
            type="button"
            class="warn-type"
            :disabled="!row.count"
            :title="row.count ? `查看${row.name}预警信号详情` : row.name"
            @click="openDetail(row.name)"
          >
            <img v-if="row.icon" class="warn-row-icon" :src="row.icon" :alt="row.name" />
            <span class="warn-row-name">{{ row.name }}</span>
          </button>
          <span v-for="cell in row.cells" :key="cell.key" class="warn-count-cell">
            <el-popover
              placement="top"
              trigger="hover"
              :width="300"
              :disabled="cell.count <= 0 || !cell.areas.length"
              popper-class="warn-area-popover"
            >
              <template #reference>
                <!-- 点数量：直接调起该「灾种 + 等级」的预警信号详情 -->
                <button
                  type="button"
                  class="warn-count"
                  :class="[`is-${cell.key}`, { 'is-filled': cell.count > 0, 'is-focus': activeTab === cell.key }]"
                  :disabled="cell.count <= 0"
                  :aria-label="`${row.name}${cell.name} ${cell.count} 条，点击查看详情`"
                  @click="openDetail(row.name, cell.key)"
                >
                  {{ cell.count }}
                </button>
              </template>
              <div class="warn-area-title">{{ row.name }}{{ cell.name }}</div>
              <div class="warn-area-table">
                <div class="warn-area-head"><span>市</span><span>区县</span></div>
                <div v-for="group in cell.areas" :key="group.city" class="warn-area-row">
                  <span>{{ group.city }}</span>
                  <span>{{ group.counties.join('、') }}</span>
                </div>
              </div>
            </el-popover>
          </span>
        </div>
        <div v-if="!matrixRows.length" class="warn-empty">{{ emptyText }}</div>
      </div>
    </div>
  </BasePanel>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import BasePanel from '../common/BasePanel.vue'
import type { WarningTab, WarningSummaryRow } from '../../types/dashboard'
import { useWarningStore } from '@/store'
import iconRain from '@/assets/svg/icon-rain.png'
import iconSnow from '@/assets/svg/icon-snow.png'
import iconWind from '@/assets/svg/icon-wind.png'
import iconCold from '@/assets/svg/icon-cold.png'
import iconTyphoon from '@/assets/svg/icon-typhoon.png'
import iconHot from '@/assets/svg/icon-hot.png'
import iconThunderWind from '@/assets/svg/icon-thunder-wind.png'
import iconLightning from '@/assets/svg/icon-lightning.png'
import iconFog from '@/assets/svg/icon-fog.png'

const warningStore = useWarningStore()

const emit = defineEmits<{
  (e: 'open-list'): void
}>()

const props = withDefaults(
  defineProps<{
    tabItems?: WarningTab[]
    rowItems?: WarningSummaryRow[]
    /** 按影响程度分组的灾种行：切到红/橙/黄/蓝 tab 时列表只显示该级别下的灾种 */
    severityRows?: Record<string, WarningSummaryRow[]>
  }>(),
  {
    // 预警数据只来自接口，这里不做任何假数据兜底，接口没回来之前一律 0 / 空
    tabItems: () => [
      { key: 'all', name: '全部预警', count: 0 },
      { key: 'red', name: '红色预警', count: 0 },
      { key: 'orange', name: '橙色预警', count: 0 },
      { key: 'yellow', name: '黄色预警', count: 0 },
      { key: 'blue', name: '蓝色预警', count: 0 },
    ],
    rowItems: () => [],
    severityRows: () => ({}),
  },
)
const activeTab = ref('all')

/**
 * 直接调起「预警信号详情」弹窗（与地图上方预警图标同一个弹窗）。
 * 传灾种名 + 等级列 key 时定位到对应那条预警；匹配不到先强制刷新一次数据再试，
 * 仍然没有生效预警才提示并退回"打开预警列表"。
 */
const openDetail = async (name?: string, severity?: string) => {
  if (warningStore.openWarningDetail({ name, severity })) return
  // 面板数据来自首页那一次 warnNow，预警详情用的是 warningStore 自己那份请求，
  // 两者可能不同步（store 还没回来 / 缓存里是空数组）。先强制刷新一次再试，
  // 避免"面板上有数字、点下去却没反应"。
  try {
    await warningStore.refreshWarnings()
  } catch {
    // 刷新失败按"没有生效预警"处理，下面的提示已经能说明状态
  }
  if (warningStore.openWarningDetail({ name, severity })) return
  ElMessage.info('当前暂无生效预警')
  emit('open-list')
}

const tabs = computed(() => props.tabItems)

const activeTabName = computed(() => tabs.value.find((tab) => tab.key === activeTab.value)?.name ?? '预警')

/** 矩阵的四个影响程度列 */
const SEVERITY_COLUMNS = [
  { key: 'red', name: '红色预警' },
  { key: 'orange', name: '橙色预警' },
  { key: 'yellow', name: '黄色预警' },
  { key: 'blue', name: '蓝色预警' },
] as const

/**
 * 灾种兜底图标（取自气象预警信号图）：接口 icon_url 缺失或不可用时按灾种名匹配。
 * 键名与接口 info.disaName 对齐，另留少量同义写法（降温/低温、雷雨大风等）。
 */
const ICON_MAP: Record<string, string> = {
  暴雨: iconRain,
  大暴雨: iconRain,
  特大暴雨: iconRain,
  暴雪: iconSnow,
  大雪: iconSnow,
  中雪: iconSnow,
  小雪: iconSnow,
  大风: iconWind,
  雷雨大风: iconThunderWind,
  雷电: iconLightning,
  高温: iconHot,
  寒潮: iconCold,
  降温: iconCold,
  低温: iconCold,
  // 霜冻/冰冻在气象预警信号里是雪花，不能借用寒潮的 ℃↓（那是降温语义）
  霜冻: iconSnow,
  冰冻: iconSnow,
  台风: iconTyphoon,
  大雾: iconFog,
  浓雾: iconFog,
  雾: iconFog,
}

/**
 * 按灾种名解析图标：先精确匹配，再按关键词兜底（「雷雨大风」先于「大风」，
 * 「暴雪」先于「雪」），都没命中返回空串，由调用方回退接口图标。
 */
const ICON_KEYWORDS: Array<[string, string]> = [
  ['雷雨大风', iconThunderWind],
  ['暴雨', iconRain],
  ['暴雪', iconSnow],
  ['雷电', iconLightning],
  ['大风', iconWind],
  ['雪', iconSnow],
  ['台风', iconTyphoon],
  ['寒潮', iconCold],
  ['降温', iconCold],
  ['低温', iconCold],
  // 霜冻/冰冻用雪花信号图（寒潮的 ℃↓ 是降温语义，放霜冻上会认错）
  ['霜冻', iconSnow],
  ['冰冻', iconSnow],
  ['高温', iconHot],
  ['雾', iconFog],
]

const resolveLocalIcon = (name: string) => {
  const key = name.trim()
  if (!key) return ''
  if (ICON_MAP[key]) return ICON_MAP[key]
  const hit = ICON_KEYWORDS.find(([word]) => key.includes(word))
  return hit ? hit[1] : ''
}

/**
 * 灾种 × 影响程度矩阵：
 * 行 = 灾种（接口 info.disaName），列 = 红/橙/黄/蓝，格子是「该灾种该等级」的预警条数。
 * 选中某个等级 tab 时只保留该等级有预警的灾种，并高亮对应列。
 */
const matrixRows = computed(() => {
  const current = activeTab.value
  const severityRows = props.severityRows ?? {}
  const inTab = (name: string) =>
    current === 'all' || (severityRows[current] ?? []).some((item) => item.name === name)
  return props.rowItems.filter((row) => inTab(row.name)).map((row) => {
    const cells = SEVERITY_COLUMNS.map((column) => {
      // 悬浮汇总跟着格子走：悬「霜冻·蓝」只看蓝色霜冻影响的市/区县，而不是该灾种全量
      const hit = (severityRows[column.key] ?? []).find((item) => item.name === row.name)
      return {
        key: column.key,
        name: column.name,
        count: hit?.count ?? 0,
        areas: hit?.areas ?? row.areas ?? [],
      }
    })
    return {
      name: row.name,
      // 本地预警信号图标优先（9 个灾种齐全），未收录的灾种再回退接口返回的图标
      icon: resolveLocalIcon(row.name) || row.icon || '',
      // 行总数 = 该灾种四个等级的条数之和，用于判断灾种名是否可点
      count: cells.reduce((sum, cell) => sum + cell.count, 0),
      cells,
    }
  })
})

const emptyText = computed(() => {
  if (warningStore.loading && activeTab.value === 'all') return '预警数据加载中…'
  return activeTab.value === 'all' ? '当前无生效预警' : `暂无${activeTabName.value}`
})
</script>

<style scoped>
/* 设计稿右栏三块高度 238 : 134 : 437 */
.warning-panel {
  flex: 238 1 0;
  min-height: 0;
}
.warn-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: clamp(1.5rem, 1.9vh, 1.9rem);
  margin-bottom: clamp(0.28rem, 0.4vh, 0.4rem);
}

.warn-switch-group {
  display: flex;
  align-items: center;
  gap: clamp(0.35rem, 0.5vw, 0.6rem);
}

.warn-switch-label {
  color: #fff;
  font-size: clamp(0.78rem, 0.85vw, 1rem);
  letter-spacing: 0.02em;
}

.warn-switch {
  position: relative;
  width: clamp(2.1rem, 2.2vw, 2.6rem);
  height: clamp(1rem, 1.1vw, 1.28rem);
  padding: 0;
  border: none;
  border-radius: 999px;
  background: rgba(10, 42, 84, 0.9);
  box-shadow: inset 0 0 0 1px rgba(70, 150, 230, 0.4);
  cursor: pointer;
  transition: background 0.2s ease;
}

.warn-switch.is-on {
  background: linear-gradient(90deg, #1c7ce0, #3f9bff);
  box-shadow: 0 0 0.5rem rgba(63, 155, 255, 0.6);
}

.warn-switch-knob {
  position: absolute;
  top: 50%;
  left: 0.14rem;
  width: calc(100% * 0.46);
  aspect-ratio: 1;
  border-radius: 50%;
  background: #eaf7ff;
  transform: translateY(-50%);
  transition: left 0.2s ease;
}

.warn-switch.is-on .warn-switch-knob {
  left: calc(100% - 0.14rem - 46%);
}

.warn-list-btn {
  height: clamp(1.4rem, 1.75vh, 1.75rem);
  padding: 0 clamp(0.5rem, 0.7vw, 0.85rem);
  border: 1px solid rgba(60, 150, 255, 0.85);
  border-radius: 0.18rem;
  background: linear-gradient(180deg, rgba(28, 92, 170, 0.9), rgba(16, 60, 124, 0.9));
  color: #fff;
  font-size: clamp(0.72rem, 0.8vw, 0.95rem);
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: filter 0.15s ease;
}

.warn-list-btn:hover {
  filter: brightness(1.18);
}

.warn-tabs {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: clamp(0.1rem, 0.16vw, 0.18rem);
  height: clamp(2.3rem, 2.7rem, 2.85rem);
  margin-bottom: clamp(0.42rem, 0.62vh, 0.6rem);
}

.warn-tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.1rem;
  padding: 0.1rem 0;
  border: 1px solid rgba(120, 180, 240, 0.35);
  background: rgba(20, 62, 118, 0.8);
  color: #fff;
  cursor: pointer;
  transition: filter 0.15s ease;
}

.warn-tab:hover {
  filter: brightness(1.15);
}

.warn-tab-name,
.warn-tab-count {
  font-size: clamp(0.62rem, 0.74vw, 0.9rem);
  line-height: 1.2;
  white-space: nowrap;
}

.warn-tab--red {
  background: rgba(74, 36, 64, 0.92);
  border-color: rgba(190, 74, 104, 0.55);
}

.warn-tab--orange {
  background: rgba(81, 56, 55, 0.92);
  border-color: rgba(208, 118, 60, 0.55);
}

.warn-tab--yellow {
  background: rgba(93, 98, 86, 0.92);
  border-color: rgba(216, 196, 90, 0.55);
}

.warn-tab--blue {
  background: rgba(30, 74, 140, 0.92);
  border-color: rgba(70, 140, 230, 0.55);
}

.warn-tab.is-active {
  background: rgb(0, 52, 142);
  border-color: rgb(0, 126, 232);
  box-shadow: inset 0 0 0 1px rgba(0, 126, 232, 0.5), 0 0 0.55rem rgba(0, 126, 232, 0.5);
  border-bottom-color: rgb(0, 126, 232);
}

/* 灾种 × 影响程度 矩阵：类型列自适应，红/橙/黄/蓝四列等宽（列含义看上方 tab，不设表头） */
.warn-table {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.warn-row {
  display: grid;
  /* 类型列要同时装下图标与「雷雨大风」四个字（1024×640 最小尺寸下也不能省略号），
     红/橙/黄/蓝四列仍等宽 */
  grid-template-columns: minmax(7.9rem, 2fr) repeat(4, minmax(0, 1fr));
  align-items: center;
  column-gap: clamp(0.1rem, 0.25vw, 0.3rem);
}

.warn-rows {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(0.24rem, 0.4vh, 0.4rem);
  overflow-y: auto;
}

.warn-row {
  flex: 0 0 auto;
  min-height: clamp(1.7rem, 2rem, 2.2rem);
  padding: 0 clamp(0.3rem, 0.4vw, 0.5rem);
  background: linear-gradient(90deg, rgba(4, 45, 97, 0.92), rgba(5, 47, 103, 0.92));
  border: 1px solid rgba(42, 130, 220, 0.35);
}

/* 灾种名本身是按钮（点击调起预警信号详情），所以要把按钮默认样式全部清掉 */
.warn-type {
  display: flex;
  align-items: center;
  gap: clamp(0.22rem, 0.35vw, 0.42rem);
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.warn-type:disabled {
  cursor: default;
}

.warn-type:not(:disabled):hover .warn-row-name {
  color: #7fd4ff;
  text-decoration: underline;
  text-underline-offset: 0.18rem;
}

.warn-type:focus-visible {
  outline: 1px solid rgba(126, 212, 255, 0.9);
  outline-offset: 0.1rem;
}

.warn-row-icon {
  width: auto;
  height: clamp(1.25rem, 1.45vw, 1.75rem);
  object-fit: contain;
  flex: 0 0 auto;
}

.warn-row-name {
  overflow: hidden;
  color: #fff;
  font-size: clamp(0.78rem, 0.92vw, 1.1rem);
  letter-spacing: 0.03em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 数值格：0 条用浅灰字，有预警的按等级上色块（与设计稿一致） */
.warn-count-cell {
  justify-self: center;
  display: flex;
}

.warn-count {
  min-width: clamp(1.5rem, 1.75vw, 2.05rem);
  padding: 0.05rem 0.2rem;
  border: none;
  background: none;
  color: rgba(223, 248, 255, 0.62);
  font: inherit;
  font-size: clamp(0.8rem, 0.95vw, 1.15rem);
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  border-radius: 0.14rem;
  cursor: pointer;
}

/* 0 条的格子不可点，保持原来的浅灰观感 */
.warn-count:disabled {
  cursor: default;
}

.warn-count.is-filled:hover {
  filter: brightness(1.2);
  box-shadow: 0 0 0.55rem rgba(126, 212, 255, 0.75);
}

.warn-count:focus-visible {
  outline: 1px solid rgba(126, 212, 255, 0.9);
  outline-offset: 0.12rem;
}

.warn-count.is-filled {
  color: #fff;
  font-weight: 700;
}

.warn-count.is-filled.is-red {
  background: #d81e06;
  box-shadow: 0 0 0.4rem rgba(216, 30, 6, 0.55);
}

.warn-count.is-filled.is-orange {
  background: #e8791c;
  box-shadow: 0 0 0.4rem rgba(232, 121, 28, 0.5);
}

.warn-count.is-filled.is-yellow {
  background: #ffe500;
  color: #23303f;
  box-shadow: 0 0 0.4rem rgba(255, 229, 0, 0.55);
}

.warn-count.is-filled.is-blue {
  background: #1c6fd4;
  box-shadow: 0 0 0.4rem rgba(28, 111, 212, 0.55);
}

.warn-empty {
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(223, 248, 255, 0.6);
  font-size: clamp(0.78rem, 0.9vw, 1.05rem);
}

.warn-row-unit {
  font-size: 0.62em;
  font-style: normal;
  font-weight: 400;
}
</style>

<!-- panel-body 由 BasePanel 渲染，父组件 scoped 样式命中不到 -->
<style>
.warning-body {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: clamp(0.4rem, 0.6vh, 0.55rem) clamp(0.62rem, 0.68vw, 0.8rem);
  overflow: hidden;
}

.warn-area-popover.el-popper {
  /* 弹层用 teleport 挂到 body，不在 .warning-body 内，必须显式给不透明背景与可见性 */
  background: linear-gradient(180deg, rgba(6, 32, 70, 1), rgba(4, 22, 52, 1)) !important;
  border: 1px solid rgba(70, 150, 230, 0.6);
  color: #dfeeff;
  opacity: 1 !important;
  box-shadow: 0 0.4rem 1.2rem rgba(0, 0, 0, 0.5);
}

.warn-area-popover.el-popper .el-popper__arrow::before {
  background: rgba(6, 32, 70, 0.98);
  border-color: rgba(70, 150, 230, 0.6);
}

.warn-area-popover .el-popover__title {
  color: #fff;
}

.warn-area-title {
  margin-bottom: 0.4rem;
  color: #fff;
  font-size: clamp(0.8rem, 0.85vw, 0.98rem);
  font-weight: 700;
}

.warn-area-table {
  border-top: 1px solid rgba(90, 160, 230, 0.3);
}

.warn-area-head,
.warn-area-row {
  display: grid;
  grid-template-columns: 4.6rem minmax(0, 1fr);
  gap: 0.3rem;
  padding: 0.28rem 0;
  border-bottom: 1px solid rgba(90, 160, 230, 0.22);
  font-size: clamp(0.72rem, 0.78vw, 0.9rem);
  line-height: 1.4;
}

.warn-area-head {
  color: rgba(160, 210, 255, 0.85);
}

.warn-area-row span:last-child {
  overflow-wrap: anywhere;
}
</style>
