<template>
  <BasePanel title="要素叠加" class-name="ne-factors">
    <div class="factor-list">
      <div
        v-for="group in groups"
        :key="group.key"
        class="factor-row"
        :class="{ 'is-grid': group.key === 'index' }"
      >
        <span class="factor-name">{{ group.title }}</span>
        <div class="factor-options">
          <span
            v-for="item in group.items"
            :key="item.key"
            class="factor-option"
            :class="{ active: selected[group.key] === item.key }"
            @click="selectItem(group, item)"
          >
            {{ item.name }}
          </span>
        </div>
      </div>
    </div>
  </BasePanel>
</template>

<script setup lang="ts">
import { reactive } from 'vue'
import BasePanel from '@/components/common/BasePanel.vue'

interface FactorItem {
  key: string
  name: string
}

interface FactorGroup {
  key: string
  title: string
  items: FactorItem[]
}

const item = (key: string, name: string): FactorItem => ({ key, name })

const groups: FactorGroup[] = [
  {
    key: 'live',
    title: '辐射实况',
    items: [item('fy4b', 'FY-4B辐射'), item('station', '站点辐射')],
  },
  {
    key: 'forecast',
    title: '辐射预报',
    items: [
      item('ec', '欧洲EC'),
      // item('ecopen', 'ECOpen'),
      // item('ecaifs', 'ECAIFS'),
      item('wsp', '中国WSP'),
      // item('wspAi', 'WSP_AI'),
      // item('stmas', '浙江STMAS'),
      // item('aiRad', 'AI辐射预报'),
      // item('ultraShort', '超短期辐射预报'),
    ],
  },
  {
    key: 'cloud',
    title: '云量预报',
    items: [
      item('scmocTotal', 'SCMOC总云'),
      // item('rulerTotal', 'Ruler总云'),
      // item('ecTotal', 'EC总云'),
      // item('ecMiddle', 'EC中云'),
      // item('ecLow', 'EC低云'),
      // item('ecopenTotal', 'ECOpen总云'),
      item('wspTotal', 'WSP总云'),
      item('wspHigh', 'WSP高云'),
      item('wspMiddle', 'WSP中云'),
      item('wspLow', 'WSP低云'),
    ],
  },
  // {
  //   key: 'index',
  //   title: '新能源指数',
  //   items: [
  //     item('pvWeather', '光伏发电气象条件预报'),
  //     item('windWeather', '风力发电气象条件预报'),
  //     item('pvCapacity', '光伏发电能力指数预报'),
  //     item('newEnergyCapacity', '新能源发电能力指数预报'),
  //   ],
  // },
]

/** 每组单选，默认选中辐射实况 FY-4B */
const selected = reactive<Record<string, string>>({
  live: 'fy4b',
  forecast: '',
  cloud: '',
  index: '',
})

const emit = defineEmits<{
  /** 选中要素变化：group 为分组 key，key/name 为具体要素 */
  change: [payload: { group: string; key: string; name: string }]
}>()

function selectItem(group: FactorGroup, item: FactorItem) {
  // 整个面板只允许一个要素生效：选中新要素时清掉其它组的选中态
  Object.keys(selected).forEach((key) => {
    if (key !== group.key) selected[key] = ''
  })
  selected[group.key] = item.key
  emit('change', { group: group.key, key: item.key, name: item.name })
}
</script>

<style scoped>
/* 与首页「要素叠加」面板（WeatherFactorsPanel）保持同一套样式 */
.ne-factors {
  /* 首页该面板按内容高度显示，不参与纵向拉伸 */
  flex: 0 0 auto;
  min-height: 0;
}

.ne-factors :deep(.panel-body) {
  overflow: visible;
  padding-top: clamp(0.48rem, 0.75vh, 0.7rem);
  padding-bottom: clamp(0.48rem, 0.75vh, 0.7rem);
}

.factor-list {
  height: auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: clamp(0.22rem, 0.52vh, 0.36rem);
}

.factor-row {
  flex: 0 0 auto;
  min-height: clamp(1.3rem, 2.45vh, 1.75rem);
  display: grid;
  grid-template-columns: minmax(7rem, 20%) 1fr;
  align-items: center;
  padding: 0.14rem clamp(0.55rem, 0.65vw, 0.8rem) 0.18rem clamp(0.55rem, 0.65vw, 0.8rem);
  background: rgba(17, 75, 143, 0.65);
}

.factor-name {
  position: relative;
  padding-left: 1.35rem;
  color: #c3e8f8;
  font-size: clamp(0.82rem, 0.84vw, 1rem);
  line-height: 1.4;
  white-space: nowrap;
}

.factor-name::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0.22rem;
  width: 0.7rem;
  height: 0.7rem;
  background: radial-gradient(circle, #89eaff 0 24%, #137bd1 29% 62%, rgba(32, 171, 255, 0.26) 66%);
}

/* 预报/云量条目较多：允许换行，避免撑破左栏 */
.factor-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  row-gap: 1.16rem;
  column-gap: clamp(0.45rem, 1vw, 1.25rem);
}

/* 新能源指数 4 项文字最长：名称独占一行，选项在其下方按 2 行 2 列排列（与设计稿一致） */
.factor-row.is-grid {
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  row-gap: clamp(0.32rem, 0.85vh, 0.55rem);
  padding-top: clamp(0.22rem, 0.55vh, 0.34rem);
  padding-bottom: clamp(0.26rem, 0.65vh, 0.4rem);
}

.factor-row.is-grid .factor-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-left:1rem;
  row-gap: clamp(0.28rem, 1.75vh, 0.5rem);
  column-gap: clamp(0.4rem, 0.8vw, 0.9rem);
  justify-items: start;
}

.factor-row.is-grid .factor-option {
  min-width: 0;
  padding: 0.06rem 0;
  text-align: left;
}

.factor-option {
  min-width: 2rem;
  padding: 0.1rem 0.45rem;
  color: #ffffff;
  font-size: clamp(0.7rem, 0.74vw, 0.9rem);
  line-height: 1.4;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;
}

.factor-option.active {
  background: linear-gradient(90deg, transparent, rgba(39, 119, 245, 0.8), transparent);
  text-shadow: 0 0 0.5rem rgba(96, 213, 255, 0.8);
}
</style>
