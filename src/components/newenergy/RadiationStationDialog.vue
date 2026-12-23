<template>
  <div v-if="visible" class="fa-overlay rs-overlay" @click="onOverlayClick">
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
          <div class="popup-top-title">{{ station ? `${station.name}（${station.id}）` : '' }} - FY-4B辐射</div>
          <div class="popup-top-close" title="关闭" @click="emit('close')">
            <img :src="closeIcon" width="18" height="18" alt="关闭" />
          </div>
        </div>
      </div>
      <div class="popup-con" v-loading="loading">
        <div class="popup-dom">
          <div class="fa-top">
            <div class="fa-top-date">
              <span class="fa-top-label">统计时间</span>
              <el-date-picker
                class="fa-range"
                type="datetimerange"
                :model-value="rangeValue"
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
              <span class="fa-top-label">统计要素</span>
              <el-select
                class="fa-case-select"
                multiple
                collapse-tags
                :max-collapse-tags="2"
                popper-class="fa-case-popper"
                :model-value="selectedKeys"
                placeholder="请选择"
                @change="onElementChange"
              >
                <el-option-group label="辐射">
                  <el-option :label="ELEMENT_LABEL" value="radiation" />
                </el-option-group>
              </el-select>
            </div>
            <div class="fa-top-button" @click="runStats">
              <img class="fa-top-button-img" :src="statButtonUrl" alt="" />
              <span>统计</span>
            </div>
          </div>

          <div class="fa-echarts">
            <div class="fa-echarts-top">
              <div class="fa-echarts-top-left" />
              <div class="fa-echarts-top-right">
                <div class="fa-download" @click="downloadImage">
                  <img :src="downloadIcon" width="16.6" height="16.6" alt="" />下载图片
                </div>
              </div>
            </div>
            <div class="fa-echarts-dom">
              <EChart ref="chartRef" :option="chartOption" />
            </div>
            <div v-if="selectedKeys.includes('radiation')" class="fa-chart-legend">
              <div class="fa-legend-item">
                <span class="fa-legend-marker" :style="{ backgroundColor: SERIES_COLOR }" />
                <span>{{ SERIES_NAME }}</span>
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
import dayjs from 'dayjs'
import EChart from '@/components/common/EChart.vue'
import topBackUrl from '@/assets/factorAnalysis/popup-top-bac.png'
import closeIcon from '@/assets/factorAnalysis/popup-close.png'
import calendarIcon from '@/assets/factorAnalysis/calendar.png'
import statButtonUrl from '@/assets/factorAnalysis/top-button.png'
import downloadIcon from '@/assets/factorAnalysis/download.png'
import { loadStationSeries, type RadiationSeriesPoint, type RadiationStation } from './fy4bStationSeries'

const props = defineProps<{
  visible: boolean
  station: RadiationStation | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const ELEMENT_LABEL = '总辐射'
const SERIES_NAME = '总辐射辐照度'
const AXIS_NAME = '总辐射辐照度\n(W/m2)'
/** 截图取色：曲线 / 图例橙黄（#f0b106），与首页要素分析辐射配色同色系 */
const SERIES_COLOR = '#f0b106'
const Y_MIN = 0
const Y_BASE_MAX = 320

const chartRef = ref<InstanceType<typeof EChart> | null>(null)
const loading = ref(false)
const selectedKeys = ref<string[]>(['radiation'])
const initialEnd = dayjs().second(0).millisecond(0)
const rangeValue = ref<string[]>([
  initialEnd.subtract(initialEnd.minute() % 15, 'minute').subtract(1, 'day').format('YYYY-MM-DD HH:mm'),
  initialEnd.subtract(initialEnd.minute() % 15, 'minute').format('YYYY-MM-DD HH:mm'),
])
const points = ref<RadiationSeriesPoint[]>([])

/** 纵轴上限：默认按参考截图取 320；实测值超过 320 时按 40 的倍数向上扩展，避免曲线被截断 */
const yMax = computed(() => {
  const maxValue = points.value.reduce((max, point) => {
    const value = Number(point.value)
    return Number.isFinite(value) && value > max ? value : max
  }, 0)
  return Math.max(Y_BASE_MAX, Math.ceil(maxValue / 40) * 40)
})

let requestSerial = 0

function onOverlayClick() {
  emit('close')
}

function onRangeChange(value: string[] | null) {
  if (!value || value.length < 2) return
  rangeValue.value = [value[0], value[1]]
}

function onElementChange(keys: string[]) {
  if (!keys.length) return
  selectedKeys.value = keys.slice(-1)
}

/** 统计：按当前统计时间 + 站点经纬度，取 FY-4B 格点最近点的 15 分钟时序 */
async function runStats() {
  const station = props.station
  if (!station) return
  const [startText, endText] = rangeValue.value
  const start = dayjs(startText)
  const end = dayjs(endText)
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return
  const serial = ++requestSerial
  loading.value = true
  try {
    const list = await loadStationSeries(station, start, end)
    if (serial !== requestSerial) return
    points.value = list
  } catch (error) {
    if (serial !== requestSerial) return
    console.error('[新能源] FY-4B 辐射时序获取失败', error)
    points.value = []
  } finally {
    if (serial === requestSerial) loading.value = false
  }
}

// 站点切换 / 重新打开弹窗：回居中并按默认统计时间（近 24 小时）重新统计
watch(
  () => [props.visible, props.station?.id] as const,
  ([visible, stationId], prev) => {
    if (!visible || !stationId) return
    if (prev && prev[0] === visible && prev[1] === stationId) return
    popupOffset.value = { x: 0, y: 0 }
    const now = dayjs()
    // 默认统计时间：近 24 小时，端点对齐到 FY-4B 15 分钟产品时次（与截图 23:45 至 23:45 一致）
    const end = now.second(0).millisecond(0).subtract(now.minute() % 15, 'minute')
    rangeValue.value = [end.subtract(1, 'day').format('YYYY-MM-DD HH:mm'), end.format('YYYY-MM-DD HH:mm')]
    selectedKeys.value = ['radiation']
    points.value = []
    void runStats()
  },
  { immediate: true },
)

/** 横轴标签：00:00 带日期前缀，其余只显示 HH:mm */
function xLabel(fullTime: string) {
  const [date = '', time = ''] = fullTime.split(' ')
  if (time === '00:00') {
    const day = Number(date.slice(8, 10))
    if (Number.isFinite(day)) return `${day}日00:00`
  }
  return time || fullTime
}

const chartOption = computed(() => {
  const fullTimes = points.value.map((point) => point.fullTime)
  const values = points.value.map((point) => point.value)
  const xs = fullTimes.map(xLabel)
  // 刻度间隔：整段横轴约取 5 个标签（24h / 97 点 → 每 5 小时一个，与参考图 03:00/08:00/13:00/18:00/23:00 的疏密一致）
  const labelInterval = Math.max(0, Math.ceil(xs.length / 5) - 1)
  const hasSelected = selectedKeys.value.includes('radiation')
  return {
    backgroundColor: 'transparent',
    animation: false,
    grid: { left: 64, right: 20, top: 30, bottom: 42 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: 'rgba(220, 235, 250, 0.35)' } },
      backgroundColor: '#ffffff',
      borderColor: '#dfe4ec',
      textStyle: { color: '#333333', fontSize: 12 },
      formatter: (params: any) => {
        const list = Array.isArray(params) ? params : [params]
        if (!list.length) return ''
        const fullTime = fullTimes[list[0].dataIndex] || list[0].axisValue || ''
        const rows = list.map((entry: any) => {
          const value = entry.value == null ? '--' : entry.value
          return `<div style="display:flex;align-items:center;gap:6px;line-height:20px;">`
            + `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${SERIES_COLOR};"></span>`
            + `<span>${SERIES_NAME}: ${value}</span></div>`
        }).join('')
        return `<div style="font-weight:600;margin-bottom:4px;">${fullTime}</div>${rows}`
      },
    },
    xAxis: {
      type: 'category',
      boundaryGap: true,
      data: xs,
      axisLine: { lineStyle: { color: 'rgba(220, 235, 250, 0.75)' } },
      axisTick: { show: false },
      axisLabel: {
        color: '#eaf1f8',
        fontSize: 10,
        interval: labelInterval,
        rotate: 0,
        margin: 10,
      },
    },
    yAxis: [
      {
        type: 'value',
        min: Y_MIN,
        max: yMax.value,
        interval: (yMax.value - Y_MIN) / 2,
        splitNumber: 2,
        name: AXIS_NAME,
        nameLocation: 'end',
        nameGap: 10,
        nameTextStyle: { color: '#eaf1f8', fontSize: 11, lineHeight: 14, align: 'left' },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#eaf1f8', fontSize: 10, formatter: (value: number) => String(value) },
        splitLine: { show: true, lineStyle: { color: 'rgba(220, 235, 250, 0.5)', width: 1 } },
      },
    ],
    series: hasSelected
      ? [{
          name: SERIES_NAME,
          type: 'line',
          yAxisIndex: 0,
          connectNulls: false,
          showSymbol: false,
          symbol: 'none',
          lineStyle: { width: 2, color: SERIES_COLOR },
          itemStyle: { color: SERIES_COLOR },
          data: values,
        }]
      : [],
  }
})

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

onBeforeUnmount(endDrag)

function downloadImage() {
  const url = chartRef.value?.getDataURL('png', 2)
  if (!url) return
  const station = props.station
  const link = document.createElement('a')
  link.href = url
  link.download = `FY-4B辐射_${station?.name ?? '站点'}.png`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
</script>

<style>
/* 与首页要素分析弹窗（FactorAnalysisDialog）同一套外壳样式；该弹窗样式是非 scoped 的全局样式，这里为新能源页独立重复一份，避免跨路由懒加载依赖 */
.rs-overlay {
  position: fixed;
  inset: 0;
  z-index: 2100;
}
.rs-overlay .popup {
  position: absolute;
  left: 50%;
  top: 50%;
  /* 与首页要素分析弹窗同步的自适应尺寸：笔记本上约 46vw，不超过 94vw / 88vh */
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
.rs-overlay .popup-top {
  position: relative;
  height: 32px;
  padding: 7px 10px;
  background: linear-gradient(90deg, rgba(0, 99, 205, 0.6) 0%, rgba(0, 99, 205, 0) 99%);
  overflow: hidden;
  box-sizing: border-box;
  cursor: move;
  user-select: none;
}
.rs-overlay .popup-top.dragging { cursor: grabbing; }
.rs-overlay .popup-top-bac {
  position: absolute;
  right: -142px;
  top: 0;
  width: 854px;
  height: 34px;
  z-index: -1;
  pointer-events: none;
}
.rs-overlay .popup-top-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.rs-overlay .popup-top-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 18px;
  background: linear-gradient(rgb(210, 241, 255) 0%, rgb(234, 250, 254) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: calc(100% - 28px);
}
.rs-overlay .popup-top-close {
  width: 17.5px;
  height: 17.5px;
  cursor: pointer;
  line-height: 0;
}
.rs-overlay .popup-con { position: relative; }
.rs-overlay .popup-dom {
  position: relative;
  z-index: 10;
  padding: 7px 7.12px;
}
.rs-overlay .fa-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 0;
  padding-bottom: 6px;
  color: #b3d6f9;
}
.rs-overlay .fa-top-date {
  flex: 0 1 auto;
  display: flex;
  align-items: center;
  margin-right: 7.12px;
  padding: 1px 0;
}
.rs-overlay .fa-top-site {
  flex: 1 1 170px;
  min-width: 0;
  display: flex;
  align-items: center;
  margin-right: 7.12px;
}
.rs-overlay .fa-top-label {
  white-space: nowrap;
  font-size: 13px;
  line-height: 28px;
  margin-right: 7.12px;
  flex-shrink: 0;
}
.rs-overlay .fa-range { width: clamp(190px, 19vw, 292px); box-sizing: border-box; }
.rs-overlay .fa-range .el-range__icon {
  color: #67b6ff;
  background: var(--fa-calendar) no-repeat center / 12px 12px;
}
.rs-overlay .fa-range .el-range__icon svg { display: none; }
.rs-overlay .fa-range .el-range-input {
  background: transparent;
  color: #d5eaff;
  font-size: 13.5px;
  font-family: Avenir, Helvetica, Arial, "Microsoft YaHei", sans-serif;
  text-align: center;
}
.rs-overlay .fa-range .el-range-separator {
  color: #cfe8ff;
  font-size: 13.5px;
}
.rs-overlay .fa-range.el-input__wrapper,
.rs-overlay .fa-range.el-range-editor,
.rs-overlay .fa-range.el-date-editor {
  background: linear-gradient(180deg, rgba(0, 50, 115, 0.9) 0%, rgba(0, 50, 115, 0.6) 100%) !important;
  box-shadow: inset 1px 0 0 rgb(103, 163, 255) !important;
  border-radius: 3.5px;
  padding: 0 6px;
}
.rs-overlay .fa-case-select {
  flex: 1 1 auto;
  width: clamp(120px, 11vw, 240px);
  min-width: 0;
  max-width: 264px;
  margin-left: 7.12px;
}
.rs-overlay .fa-case-select .el-select__wrapper {
  min-height: 28px;
  height: 28px;
  background: linear-gradient(180deg, rgba(0, 50, 115, 0.9) 0%, rgba(0, 50, 115, 0.6) 100%) !important;
  border-radius: 3.5px;
  box-shadow: inset 1px 0 0 rgb(103, 163, 255) !important;
  padding: 3.5px 8.54px;
  gap: 4px;
  color: #b3d6f9;
}
.rs-overlay .fa-case-select .el-select__selection {
  flex-wrap: nowrap;
  gap: 4px;
  overflow: hidden;
}
.rs-overlay .fa-case-select .el-select__placeholder,
.rs-overlay .fa-case-select .el-select__input {
  color: #b3d6f9;
  font-size: 13px;
}
.rs-overlay .fa-case-select .el-tag {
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
.rs-overlay .fa-case-select .el-tag__close {
  color: #cfe8ff;
  margin-left: 3px;
}
.fa-case-popper.el-popper {
  background: #fff !important;
  border: 1px solid #e4e7ed !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12) !important;
}
.fa-case-popper .el-select-dropdown__list { padding: 6px 0; }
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
.fa-case-popper .el-select-dropdown__item.is-selected { color: #409eff; }
.fa-case-popper .el-select-dropdown__item.is-disabled { color: #c0c4cc; }
.rs-overlay .fa-top-button {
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
.rs-overlay .fa-top-button span { position: relative; z-index: 1; }
.rs-overlay .fa-top-button-img {
  position: absolute;
  left: 0;
  top: 0;
  width: 48px;
  height: 28px;
  z-index: -1;
}
.rs-overlay .fa-top-button:hover { filter: brightness(1.12); }
.rs-overlay .fa-echarts { width: 100%; }
.rs-overlay .fa-echarts-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 28px;
  margin: 8.75px 0 0;
}
.rs-overlay .fa-echarts-top-left { flex: 1; min-width: 0; }
.rs-overlay .fa-echarts-top-right {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
.rs-overlay .fa-download {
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
.rs-overlay .fa-download:hover { color: #8fe6ff; }
.rs-overlay .fa-echarts-dom {
  width: 100%;
  height: clamp(200px, 24vh, 300px);
  margin-top: 7px;
}
.rs-overlay .fa-chart-legend {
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
.rs-overlay .fa-legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rs-overlay .fa-legend-marker {
  display: inline-block;
  width: 16px;
  height: 2px;
  border-radius: 1px;
}
</style>
