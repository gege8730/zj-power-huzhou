<template>
  <aside class="left-sidebar fade-in" :class="{ 'is-convection': convection }">
    <WeatherFactorsPanel :factors="factors" />
    <template v-if="!convection">
      <ShortForecastPanel :text="shortText" :update-time="shortUpdateTimeText" />
      <MediumForecastPanel :text="mediumText" :update-time="mediumUpdateTimeText" />
    </template>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ForecastDay } from '../../types/dashboard'
import type { FactorConfig } from '@/store'
import WeatherFactorsPanel from './WeatherFactorsPanel.vue'
import ShortForecastPanel from './ShortForecastPanel.vue'
import MediumForecastPanel from './MediumForecastPanel.vue'

const props = defineProps<{
  factors: FactorConfig[]
  forecastText: string
  shortForecastText?: string
  /** 短期预报正文（接口 getShortWea 组装），为空时回退解析 forecastText */
  mediumForecastText?: string
  shortUpdateTime?: string
  mediumUpdateTime?: string
  days: ForecastDay[]
  convection?: boolean
}>()

/** 分隔线形如 "----------------------" */
const DIVIDER = /^[\s-—–_]{3,}$/

/** 设计稿每行约 16～20 字，后端一整句过长时按中文标点折行，避免行内随机断字 */
const MAX_CHARS = 19
/** 断行只在停顿标点后，问号句号逗号分号顿号，冒号后不拆（否则会把数值孤立到下一行） */
const BREAK_AFTER = /[，。；、！？,.;]/

function wrapLine(line: string, max = MAX_CHARS): string[] {
  const text = line.trim()
  if (text.length <= max) return [text]
  const out: string[] = []
  let rest = text
  while (rest.length > max) {
    let cut = -1
    for (let i = Math.min(rest.length - 1, max); i >= 6; i -= 1) {
      if (BREAK_AFTER.test(rest[i])) {
        cut = i + 1
        break
      }
    }
    if (cut < 0) cut = max
    // 避免把 "13℃。" 这类极短尾巴单独挤到下一行
    if (rest.length - cut < 4) {
      out.push(rest)
      return out
    }
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  if (rest.length) out.push(rest)
  return out
}

/**
 * 后端 /api/getDqByHz 返回的是一整段带「日期行 + 分隔线 + 逐日预报」的混合文本：
 *   2026年11月17日9时(今天夜里到明天)
 *   ------------------------------------------------------
 *   今天下午到夜里阴天，局部有小雨，偏北风3～4级，最高气温：17℃，
 *   ...
 * 设计稿把短临/短期拆成两个面板，这里把日期行与分隔线去掉，正文逐行保留给「短期预报」。
 */
const bodyLines = computed(() => {
  const raw = String(props.forecastText || '')
  if (!raw) return [] as string[]
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !DIVIDER.test(line))
})

/** 首行若是「xxxx年x月x日x时(...)」这样的发布时间，则不作为正文，只用于标题右侧时间 */
const publishLine = computed(() => {
  const first = String(props.forecastText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!first) return ''
  return /^\d{4}年\d{1,2}月\d{1,2}日/.test(first) ? first : ''
})

/** 无接口数据时的占位文案，不再用本地假数据兜底 */
const EMPTY_TEXT = '当前无预报'

const mediumText = computed(() => {
  const fromApi = String(props.mediumForecastText || '').trim()
  if (fromApi) {
    return fromApi
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .flatMap((line) => wrapLine(line))
      .join('\n')
  }
  const lines = bodyLines.value
  const publish = publishLine.value
  const content = publish && lines[0] === publish ? lines.slice(1) : lines
  const text = content.flatMap((line) => wrapLine(line)).join('\n')
  return text || EMPTY_TEXT
})

const shortText = computed(() => {
  const text = String(props.shortForecastText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .flatMap((line) => wrapLine(line))
    .join('\n')
  return text || EMPTY_TEXT
})

/** 从「2026年11月17日9时(今天夜里到明天)」解析成「2026-11-17  09:00更新」 */
const publishUpdateTime = computed(() => {
  const match = publishLine.value.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})?/)
  if (!match) return ''
  const [, year, month, day, hour] = match
  const mm = month.padStart(2, '0')
  const dd = day.padStart(2, '0')
  const hh = String(hour ?? '0').padStart(2, '0')
  return `${year}-${mm}-${dd}  ${hh}:00更新`
})

/** 接口时间形如「2026/11/17 11:14:02」，转成设计稿的「2026-11-17  11:14更新」 */
function formatApiUpdateTime(raw?: string): string {
  const value = String(raw || '').trim()
  if (!value) return ''
  const match = value.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})[\sT]+(\d{1,2}):(\d{2})/)
  if (!match) return ''
  const [, year, month, day, hour, minute] = match
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}  ${hour.padStart(2, '0')}:${minute}更新`
}

const shortUpdateTimeText = computed(
  () => formatApiUpdateTime(props.shortUpdateTime) || publishUpdateTime.value,
)

const mediumUpdateTimeText = computed(
  () => formatApiUpdateTime(props.mediumUpdateTime) || publishUpdateTime.value,
)
</script>

<style scoped>
.left-sidebar {
  grid-column: 1;
  grid-row: 2;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--panel-gap);
  /* 地图的站点/乡镇文字浮签走 ol Overlay，z-index 高到 700+，左栏同样要压上去 */
  position: relative;
  z-index: 800;
}

/* 强对流专题只保留「要素叠加」一块，不能让它按比例铺满整列：
   WeatherFactorsPanel 自身 flex:236 1 0 会把剩余空间全吃掉，这里改成固定高度 */
.left-sidebar.is-convection > :deep(.weather-factors) {
  flex: 0 0 clamp(15rem, 24vh, 19rem);
}
</style>
