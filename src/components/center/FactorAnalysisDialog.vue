<template>
  <div v-if="store.dialogVisible" class="fa-overlay" @click="onOverlayClick">
    <div
      class="popup"
      @click.stop
      :style="{
        '--fa-calendar': `url(${calendarIcon})`,
        transform: `translate(calc(-50% + ${popupOffset.x}px), calc(-50% + ${popupOffset.y}px))`,
      }"
    >
      <div class="popup-top" :class="{ dragging: popupDragging }" @mousedown="beginDrag">
        <img class="popup-top-bac" :src="topBackUrl" alt="" />
        <div class="popup-top-row">
          <div class="popup-top-title">{{ store.coordText }} 湖州市 实况要素分析</div>
          <div class="popup-top-close" title="关闭" @click="store.closeAnalysis()">
            <img :src="closeIcon" width="18" height="18" alt="关闭" />
          </div>
        </div>
      </div>
      <div class="popup-con" v-loading="store.loading">
        <div class="popup-dom">
          <div class="fa-top">
            <div class="fa-top-date">
              <span class="fa-top-label">统计时间</span>
              <el-date-picker
                class="fa-range"
                type="datetimerange"
                :model-value="[store.statsStartText, store.statsEndText]"
                value-format="YYYY-MM-DD HH:mm"
                format="YYYY-MM-DD HH:mm"
                range-separator="至"
                start-placeholder="开始时间"
                end-placeholder="结束时间"
                :clearable="false"
                @update:model-value="onRangeChange"
              />
            </div>
            <div class="fa-top-site">
              <span class="fa-top-label">实况要素</span>
              <el-select
                class="fa-case-select"
                multiple
                collapse-tags
                :max-collapse-tags="2"
                popper-class="fa-case-popper"
                :model-value="store.selectedKeys"
                placeholder="请选择"
                @change="onElementChange"
              >
                <el-option-group
                  v-for="group in store.elementGroups"
                  :key="group.label"
                  :label="group.label"
                >
                  <el-option
                    v-for="item in group.options"
                    :key="item.key"
                    :label="item.label"
                    :value="item.key"
                    :disabled="isOptionDisabled(item)"
                  />
                </el-option-group>
              </el-select>
            </div>
            <div class="fa-top-button" @click="store.runStats()">
              <img class="fa-top-button-img" :src="statButtonUrl" alt="" />
              <span>统计</span>
            </div>
          </div>

          <div class="fa-echarts">
            <div class="fa-echarts-top">
              <div class="fa-echarts-top-left">
                <span class="fa-echarts-top-left1">多源要素融合产品曲线图</span>
                <span class="fa-echarts-top-left2">
                  {{ store.switchMode === 'grid' ? `格点数据（${store.coordText}）` : (store.stationText || '正在定位最近自动站…') }}
                </span>
              </div>
              <div class="fa-echarts-top-right">
                <div class="fa-download" @click="downloadImage">
                  <img :src="downloadIcon" width="16.6" height="16.6" alt="" />下载图片
                </div>
                <div class="fa-select-switch">
                  <div
                    class="fa-select-li"
                    :class="{ active: store.switchMode === 'grid' }"
                    @click="onSwitch('grid')"
                  >格点数据</div>
                  <div
                    class="fa-select-li"
                    :class="{ active: store.switchMode === 'site' }"
                    @click="onSwitch('site')"
                  >站点数据</div>
                </div>
              </div>
            </div>
            <div class="fa-echarts-dom">
              <EChart ref="chartRef" :option="chartOption" />
            </div>
            <div v-if="store.seriesList.length" class="fa-chart-legend">
              <div
                v-for="(item, index) in store.seriesList"
                :key="item.key"
                class="fa-legend-item"
              >
                <span
                  class="fa-legend-marker"
                  :class="{ dot: item.type === 'precipitation' }"
                  :style="{ backgroundColor: seriesColor(item, index) }"
                ></span>
                <span>{{ seriesLegendLabel(item) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import EChart from '@/components/common/EChart.vue'
import { useFactorAnalysisStore } from '@/store'
import type { FactorAnalysisElement, FactorAnalysisSeries } from '@/store'
import topBackUrl from '@/assets/factorAnalysis/popup-top-bac.png'
import closeIcon from '@/assets/factorAnalysis/popup-close.png'
import calendarIcon from '@/assets/factorAnalysis/calendar.png'
import statButtonUrl from '@/assets/factorAnalysis/top-button.png'
import downloadIcon from '@/assets/factorAnalysis/download.png'

const store = useFactorAnalysisStore()
const chartRef = ref<InstanceType<typeof EChart> | null>(null)
const ELEMENT_COLORS: Record<string, string> = {
  temperature: '#f9b32f',
  precipitation: '#38b0ff',
  visibility: '#38d6c4',
  wind: '#7ee081',
  humidity: '#c792ff',
  radiation: '#ff8f6b',
}
const FALLBACK_COLORS = ['#f9b32f', '#38b0ff', '#7ee081', '#38d6c4', '#ff8f6b', '#c792ff']

function seriesColor(item: FactorAnalysisSeries, index: number) {
  return ELEMENT_COLORS[item.type] || FALLBACK_COLORS[index % FALLBACK_COLORS.length]
}

function seriesLegendLabel(item: FactorAnalysisSeries) {
  return store.elements.find((element) => element.key === item.key)?.group || item.label
}

/** 右侧轴要素：能见度、相对湿度、辐射（左侧保留风、降水、气温，与参考图两侧各三轴一致） */
const RIGHT_AXIS_TYPES = new Set(['visibility', 'humidity', 'radiation'])

function axisUnit(item: FactorAnalysisSeries) {
  // 站点的能见度字段单位是米，弹窗按源站习惯以公里展示
  return item.type === 'visibility' ? 'km' : item.unit
}

function displaySeriesValue(item: FactorAnalysisSeries, value: number | null) {
  if (value == null) return null
  if (item.type === 'visibility') return Number((value / 1000).toFixed(1))
  return value
}

/** 横轴刻度：零点带日期前缀（如「14日00:00」），其余只显示 HH:mm */
function fullTimeLabel(fullTime: string) {
  const [date = '', time = ''] = fullTime.split(' ')
  if (time === '00:00') {
    const day = Number(date.slice(8, 10))
    if (Number.isFinite(day)) return `${day}日00:00`
  }
  return time || fullTime
}

/** 拖动整个弹窗的位置偏移（相对居中点） */
const popupOffset = ref({ x: 0, y: 0 })
const popupDragging = ref(false)
let dragOrigin = { x: 0, y: 0, startX: 0, startY: 0 }

function beginDrag(event: MouseEvent) {
  if ((event.target as HTMLElement)?.closest('.popup-top-close')) return
  dragOrigin = {
    x: popupOffset.value.x,
    y: popupOffset.value.y,
    startX: event.clientX,
    startY: event.clientY,
  }
  popupDragging.value = true
  document.addEventListener('mousemove', onDrag)
  document.addEventListener('mouseup', endDrag)
}

function onDrag(event: MouseEvent) {
  if (!popupDragging.value) return
  popupOffset.value = {
    x: dragOrigin.x + event.clientX - dragOrigin.startX,
    y: dragOrigin.y + event.clientY - dragOrigin.startY,
  }
}

function endDrag() {
  popupDragging.value = false
  document.removeEventListener('mousemove', onDrag)
  document.removeEventListener('mouseup', endDrag)
}

// 每次重新打开弹窗时回到居中位置
watch(() => store.dialogVisible, (visible) => {
  if (visible) popupOffset.value = { x: 0, y: 0 }
})

onBeforeUnmount(endDrag)

const chartOption = computed(() => {
  const seriesItems = store.seriesList
  // 多要素共用一个横轴：合并所有要素的时次（去重排序），各要素按完整时间对齐取值
  const allFullTimes = Array.from(
    new Set(seriesItems.flatMap((item) => item.points.map((point) => point.fullTime))),
  ).sort()

  const leftItems = seriesItems.filter((item) => !RIGHT_AXIS_TYPES.has(item.type))
  const rightItems = seriesItems.filter((item) => RIGHT_AXIS_TYPES.has(item.type))
  // 左侧轴按选择的逆序从外向内排（风/气温/降水），右侧轴按选择顺序从内向外排（能见度/相对湿度）
  const leftAxisItems = [...leftItems].reverse()
  const AXIS_STEP = 44
  const AXIS_BASE_SPACE = 38
  const axisByKey = new Map<string, number>()
  const yAxis: any[] = []

  const valueOfSeries = (item: FactorAnalysisSeries, fullTime: string) => {
    const point = item.points.find((entry) => entry.fullTime === fullTime)
    return displaySeriesValue(item, point ? point.value : null)
  }

  /** 每个轴按数据范围均分两段（上/中/下三个刻度），与参考图刻度样式一致 */
  const axisExtent = (item: FactorAnalysisSeries) => {
    const values = allFullTimes
      .map((fullTime) => valueOfSeries(item, fullTime))
      .filter((value): value is number => value != null && Number.isFinite(value))
    if (!values.length) return { min: 0, max: 1 }
    let min = Math.min(...values)
    let max = Math.max(...values)
    if (item.type === 'precipitation') min = Math.min(0, min)
    if (min === max) max = min + 1
    return { min, max }
  }

  const addAxis = (item: FactorAnalysisSeries, position: 'left' | 'right', offset: number, primary: boolean) => {
    axisByKey.set(item.key, yAxis.length)
    const unit = axisUnit(item)
    const extent = axisExtent(item)
    const interval = (extent.max - extent.min) / 2
    const decimals = interval >= 10 ? 0 : interval >= 1 ? 1 : 2
    yAxis.push({
      type: 'value',
      min: extent.min,
      max: extent.max,
      interval,
      splitNumber: 2,
      position,
      offset,
      name: `${seriesLegendLabel(item)}\n(${unit})`,
      nameLocation: 'end',
      nameGap: 8,
      nameTextStyle: { color: '#eaf1f8', fontSize: 10, lineHeight: 13 },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#eaf1f8',
        fontSize: 10,
        formatter: (value: number) => String(Number(value.toFixed(decimals))),
      },
      splitLine: {
        show: primary,
        lineStyle: { color: 'rgba(220, 235, 250, 0.5)', width: 1 },
      },
    })
  }

  leftAxisItems.forEach((item, index) => {
    // 第一个选中的左侧要素排在最外侧
    const offset = (leftAxisItems.length - 1 - index) * AXIS_STEP
    addAxis(item, 'left', offset, index === leftAxisItems.length - 1)
  })
  rightItems.forEach((item, index) => {
    addAxis(item, 'right', index * AXIS_STEP, leftAxisItems.length === 0 && index === 0)
  })
  if (!yAxis.length) yAxis.push({ type: 'value', show: false })

  const gridLeft = AXIS_BASE_SPACE + Math.max(0, leftAxisItems.length - 1) * AXIS_STEP
  const gridRight = AXIS_BASE_SPACE + Math.max(0, rightItems.length - 1) * AXIS_STEP

  const colorBySeriesName = new Map(
    seriesItems.map((item, index) => [seriesLegendLabel(item), seriesColor(item, index)]),
  )
  const xTickInterval = allFullTimes.length > 36 ? 'auto' : 0

  return {
    backgroundColor: 'transparent',
    animation: false,
    grid: { left: gridLeft, right: gridRight, top: 58, bottom: 38 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: 'rgba(220, 235, 250, 0.35)' } },
      backgroundColor: '#ffffff',
      borderColor: '#dfe4ec',
      textStyle: { color: '#333333', fontSize: 12 },
      formatter: (params: any) => {
        const list = Array.isArray(params) ? params : [params]
        if (!list.length) return ''
        const fullTime = allFullTimes[list[0].dataIndex] || list[0].axisValue || ''
        const rows = list.map((entry: any) => {
          const color = colorBySeriesName.get(entry.seriesName)
            || (typeof entry.color === 'string' ? entry.color : '#38b0ff')
          const value = entry.value == null ? '--' : entry.value
          return `<div style="display:flex;align-items:center;gap:6px;line-height:20px;">`
            + `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};"></span>`
            + `<span>${entry.seriesName}: ${value}</span></div>`
        }).join('')
        return `<div style="font-weight:600;margin-bottom:4px;">${fullTime}</div>${rows}`
      },
    },
    xAxis: {
      type: 'category',
      boundaryGap: true,
      data: allFullTimes.map(fullTimeLabel),
      axisLine: { lineStyle: { color: 'rgba(220, 235, 250, 0.75)' } },
      axisTick: { show: false },
      axisLabel: { color: '#eaf1f8', fontSize: 10, interval: xTickInterval, rotate: 45, margin: 10 },
    },
    yAxis,
    series: seriesItems.map((item, index) => {
      const color = seriesColor(item, index)
      const isBar = item.type === 'precipitation'
      return {
        name: seriesLegendLabel(item),
        type: isBar ? 'bar' : 'line',
        yAxisIndex: axisByKey.get(item.key) ?? 0,
        barWidth: isBar ? 6 : undefined,
        barMaxWidth: isBar ? 6 : undefined,
        connectNulls: false,
        showSymbol: false,
        symbol: 'none',
        lineStyle: { width: 2, color },
        itemStyle: { color },
        data: allFullTimes.map((fullTime) => valueOfSeries(item, fullTime)),
      }
    }),
  }
})

function onOverlayClick() {
  store.closeAnalysis()
}

function onRangeChange(value: string[] | null) {
  if (!value || value.length < 2) return
  store.setRange(value)
}

function onElementChange(keys: string[]) {
  store.setElement(keys)
}

/** 同一类别只能选一个：该类别已有选中项时，同组其余选项置灰 */
function isOptionDisabled(item: FactorAnalysisElement) {
  return store.selectedKeys.some((key) => {
    if (key === item.key) return false
    const selected = store.elements.find((element) => element.key === key)
    return selected?.group === item.group
  })
}

function onSwitch(mode: 'site' | 'grid') {
  store.setSwitch(mode)
}

function downloadImage() {
  const url = chartRef.value?.getDataURL('png', 2)
  if (!url) return
  const link = document.createElement('a')
  link.href = url
  link.download = `实况要素分析_${store.coordText.replace(/[，,]\s*/g, '_')}.png`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
</script>

<style>
/* ==== 浮层外壳（源站无可见遮罩，透明层仅用于点外部关闭） ==== */
.fa-overlay {
  position: fixed;
  inset: 0;
  z-index: 2100;
}

.popup {
  position: absolute;
  left: 50%;
  top: 50%;
  /* 自适应视口：笔记本 1366–1536 宽下约 46vw（≈630–700px），不超过 94vw / 88vh，避免盖住整页 */
  width: clamp(460px, 46vw, 760px);
  max-width: 94vw;
  max-height: 88vh;
  overflow: auto;
  background: linear-gradient(180deg, rgba(0, 38, 85, 0.9) 0%, rgba(0, 51, 114, 0.9) 100%);
  border: 1px solid #5b9dff;
  border-radius: 2px;
  box-shadow: inset 0 0 16px rgba(52, 127, 207, 0.6);
  font-family: Avenir, Helvetica, Arial, sans-serif, "Microsoft YaHei";
  font-size: 10.5px;
  line-height: 12.075px;
  color: #000;
}

/* ==== 标题栏 ==== */
.popup-top {
  position: relative;
  height: 32px;
  padding: 7px 10px;
  background: linear-gradient(90deg, rgba(0, 99, 205, 0.6) 0%, rgba(0, 99, 205, 0) 99%);
  overflow: hidden;
  box-sizing: border-box;
  cursor: move;
  user-select: none;
}

.popup-top.dragging { cursor: grabbing; }

.popup-top-bac {
  position: absolute;
  right: -142px;
  top: 0;
  width: 854px;
  height: 34px;
  z-index: -1;
  pointer-events: none;
}

.popup-top-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.popup-top-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 18px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-right: 8px;
  background: linear-gradient(rgb(210, 241, 255) 0%, rgb(234, 250, 254) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
}

.popup-top-close {
  width: 17.5px;
  height: 17.5px;
  cursor: pointer;
  line-height: 0;
}

/* ==== 内容区 ==== */
.popup-con {
  position: relative;
}

.popup-dom {
  position: relative;
  z-index: 10;
  padding: 7px 7.12px;
}

.fa-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 0;
  padding-bottom: 6px;
  color: #b3d6f9;
}

.fa-top-date {
  flex: 0 1 auto;
  display: flex;
  align-items: center;
  margin-right: 7.12px;
  padding: 1px 0;
}

.fa-top-site {
  flex: 1 1 170px;
  min-width: 0;
  display: flex;
  align-items: center;
  margin-right: 7.12px;
}

.fa-top-label {
  white-space: nowrap;
  font-size: 13px;
  line-height: 28px;
  margin-right: 7.12px;
  flex-shrink: 0;
}

/* 日期控件：源站 el-range-editor 深蓝底 */
.popup .fa-range {
  width: clamp(190px, 19vw, 292px);
  box-sizing: border-box;
}
.popup .fa-range .el-range__icon {
  color: #67b6ff;
  background: var(--fa-calendar) no-repeat center / 12px 12px;
}
.popup .fa-range .el-range__icon svg {
  display: none;
}
.popup .fa-range .el-range-input {
  background: transparent;
  color: #d5eaff;
  font-size: 13.5px;
  font-family: Avenir, Helvetica, Arial, "Microsoft YaHei", sans-serif;
  text-align: center;
}
.popup .fa-range .el-range-separator {
  color: #cfe8ff;
  font-size: 13.5px;
}
/* class 全部 merge 在同一根元素上，必须用 .fa-range.el-* 并列选择器 */
.popup .fa-range.el-input__wrapper,
.popup .fa-range.el-range-editor,
.popup .fa-range.el-date-editor {
  background: linear-gradient(180deg, rgba(0, 50, 115, 0.9) 0%, rgba(0, 50, 115, 0.6) 100%) !important;
  box-shadow: inset 1px 0 0 rgb(103, 163, 255) !important;
  border-radius: 3.5px;
  padding: 0 6px;
}

/* 要素下拉：源站 el-select__wrapper 渐变 + 内阴影，tag 蓝底 */
.popup .fa-case-select {
  flex: 1 1 auto;
  width: clamp(120px, 11vw, 240px);
  min-width: 0;
  max-width: 264px;
  margin-left: 7.12px;
}
.popup .fa-case-select .el-select__wrapper {
  min-height: 28px;
  height: 28px;
  background: linear-gradient(180deg, rgba(0, 50, 115, 0.9) 0%, rgba(0, 50, 115, 0.6) 100%) !important;
  border-radius: 3.5px;
  box-shadow: inset 1px 0 0 rgb(103, 163, 255) !important;
  padding: 3.5px 8.54px;
  gap: 4px;
  color: #b3d6f9;
}
.popup .fa-case-select .el-select__selection {
  flex-wrap: nowrap;
  gap: 4px;
  overflow: hidden;
}
.popup .fa-case-select .el-select__placeholder,
.popup .fa-case-select .el-select__input {
  color: #b3d6f9;
  font-size: 13px;
}
.popup .fa-case-select .el-tag {
  background-color: rgba(0, 148, 255, 0.4) !important;
  border: 1px solid transparent !important;
  border-radius: 4px;
  color: #fff !important;
  font-size: 13px;
  height: 20px;
  line-height: 20px;
  padding: 0 5px;
  gap: 0;
}
.popup .fa-case-select .el-tag__close {
  color: #cfe8ff;
  margin-left: 3px;
}

/* 下拉面板：源站白底、分组灰标题、选中项蓝字+对勾 */
.fa-case-popper.el-popper {
  background: #fff !important;
  border: 1px solid #e4e7ed !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12) !important;
}
.fa-case-popper .el-select-dropdown__list {
  padding: 6px 0;
}
.fa-case-popper .el-select-group__title {
  padding-left: 12px;
  font-size: 12px;
  line-height: 28px;
  color: #909399;
}
.fa-case-popper .el-select-dropdown__item {
  height: 30px;
  line-height: 30px;
  padding: 0 24px 0 28px;
  font-size: 13px;
  color: #555;
}
.fa-case-popper .el-select-dropdown__item.is-selected {
  color: #409eff;
}
.fa-case-popper .el-select-dropdown__item.is-disabled {
  color: #c0c4cc;
}

/* 统计按钮：源站 48x28 背景图按钮 */
.fa-top-button {
  position: relative;
  flex: 0 0 48px;
  height: 28px;
  line-height: 28px;
  text-align: center;
  color: #fff;
  font-size: 13px;
  cursor: pointer;
  border: 0;
  user-select: none;
}
.fa-top-button span { position: relative; z-index: 1; }
.fa-top-button-img {
  position: absolute;
  left: 0;
  top: 0;
  width: 48px;
  height: 28px;
  z-index: -1;
}
.fa-top-button:hover { filter: brightness(1.12); }

/* ==== 图表区 ==== */
.fa-echarts {
  width: 100%;
}

.fa-echarts-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 28px;
  margin: 8.75px 0 0;
}

.fa-echarts-top-left {
  display: flex;
  align-items: center;
  min-width: 0;
}

.fa-echarts-top-left1 {
  color: #fff;
  font-size: 14px;
  line-height: 28px;
  margin-right: 7.12px;
  white-space: nowrap;
}

.fa-echarts-top-left2 {
  color: #b3d6f9;
  font-size: 13px;
  line-height: 28px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fa-echarts-top-right {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

.fa-download {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #13c6ff;
  font-size: 13px;
  line-height: 16.6px;
  margin-right: 7.12px;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}
.fa-download:hover {
  color: #8fe6ff;
}

.fa-select-switch {
  display: flex;
  align-items: center;
  height: 36px;
  background: rgba(0, 67, 117, 0.8);
  border: 1px solid rgb(5, 73, 124);
  border-radius: 3.5px;
  padding: 1.75px 1.42px;
  box-sizing: border-box;
}

.fa-select-li {
  width: 54px;
  height: 28px;
  line-height: 28px;
  text-align: center;
  color: #b3d6f9;
  font-size: 13px;
  cursor: pointer;
  border-radius: 3px;
  user-select: none;
}
.fa-select-li.active {
  background: linear-gradient(180deg, rgba(0, 44, 109, 0.7) 0%, rgba(17, 148, 255, 0.7) 100%);
  border: 1px solid #fff;
  color: #fff;
}

.fa-echarts-dom {
  width: 100%;
  height: clamp(200px, 24vh, 300px);
  margin-top: 7px;
}

.fa-chart-legend {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 18px;
  padding: 6px 0 2px;
  color: #bfe7ff;
  font-size: 12px;
  line-height: 16px;
}

.fa-legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.fa-legend-marker {
  display: inline-block;
  width: 16px;
  height: 2px;
  border-radius: 1px;
}

.fa-legend-marker.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
</style>
