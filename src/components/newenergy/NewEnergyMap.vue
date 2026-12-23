<template>
  <div ref="mapContainer" class="ne-map"></div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ZJQXOpenLayersMap,
  ZJQXOpenLayersGridFieldLayer,
  normalizeWeatherGrid,
  createColorScale,
  createPaletteTextureData,
  DEFAULT_GRID_FIELD_FILL_OPTIONS,
  DEFAULT_GRID_FIELD_LABEL_OPTIONS,
} from '@zjqx/gridfield'
import type { ColorScaleJson, WeatherGridJson, ZJQXOpenLayersGridFieldLayerOptions } from '@zjqx/gridfield'
import Feature from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import Overlay from 'ol/Overlay.js'
import Style from 'ol/style/Style'
import Stroke from 'ol/style/Stroke'
import Fill from 'ol/style/Fill.js'
import Polygon from 'ol/geom/Polygon.js'
import { fromLonLat } from 'ol/proj'
import type OlMap from 'ol/Map'
import type Geometry from 'ol/geom/Geometry'
import {
  buildRadiationGrid,
  CLOUD_CONTOUR_LEVELS,
  CLOUD_STOPS,
  PERCENT_CONTOUR_LEVELS,
  PERCENT_STOPS,
  RADIATION_STOPS,
  type ColorMode,
  type RegionKey,
} from './newEnergyShared'
import { cropGridToExtent, downsampleGridForRender } from '@/utils/gridDownsample'
import { SCMOC_PNG_MISSING_VALUE, type ScmocPngGrid } from '@/utils/scmocPng'

interface Props {
  hour: number
  dayOffset: number
  regionKey: RegionKey
  showFill: boolean
  showValues: boolean
  showContour: boolean
  showCounty: boolean
  showCountyName: boolean
  showTown: boolean
  showTownName: boolean
  showStations: boolean
  /** 地图裁边：开启后格点填色裁剪到湖州市界内 */
  showClip: boolean
  /** 是否渲染格点层（填色/数值/等值线）；站点辐射只画站点名与数值，需整体关掉 */
  showGrid: boolean
  /** FY-4B 卫星灰度图解析结果（行序南→北）；为空时退回本地生成的示意格点场 */
  parsedGrid?: ScmocPngGrid | null
  /** 辐射站点（站点辐射要素）；有值时替代光伏电站图标渲染 站名 + 数值 */
  stations?: Array<{ name: string; lon: number; lat: number; value: string }> | null
  /** 站点标注：是否显示站名 / 数值 */
  showStationName?: boolean
  showStationValue?: boolean
  /** 左侧浮层宽度（像素）：地图铺满整屏时，湖州要居中在这段留白右侧的可视区 */
  leftInset?: number
  /** 配色模式：辐射（W/m²）或总云量（成） */
  colorMode?: ColorMode
  /** 辐射预报站点（FY-4B 时序标记）：任何要素下都可叠加显示，点击弹窗查时序 */
  forecastStations?: Array<{ id: string; name: string; lon: number; lat: number }> | null
}

const props = defineProps<Props>()
const emit = defineEmits<{
  (e: 'station-click', station: { id: string; name: string; lon: number; lat: number }): void
}>()

const MAP_CENTER: [number, number] = [30.78, 119.86]
const MAP_ZOOM = 9
const BOUNDARY_URL = `${import.meta.env.BASE_URL}sample/huz.geojson`
const COUNTY_URL = `${import.meta.env.BASE_URL}sample/huz_county.geojson`
const TOWN_URL = `${import.meta.env.BASE_URL}sample/town_bounder.geojson`
/** 下钻遮罩颜色：压暗非选中区县，突出当前区县 */
const REGION_MASK_COLOR = 'rgba(1, 12, 28, 0.62)'
const CONTOUR_LEVELS = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]

/** 三套色标：辐射（W/m²）、总云量（成）与百分比（%），切要素时地图配色跟着换 */
const COLOR_PRESETS: Record<ColorMode, { fieldName: string; stops: typeof RADIATION_STOPS; levels: number[] }> = {
  radiation: { fieldName: 'RADIATION', stops: RADIATION_STOPS, levels: CONTOUR_LEVELS },
  cloud: { fieldName: 'CLOUD', stops: CLOUD_STOPS, levels: CLOUD_CONTOUR_LEVELS },
  percent: { fieldName: 'PERCENT', stops: PERCENT_STOPS, levels: PERCENT_CONTOUR_LEVELS },
}

const mapContainer = ref<HTMLDivElement | null>(null)

const geoJsonFormat = new GeoJSON()

const countyStyle = new Style({
  fill: undefined,
  stroke: new Stroke({ color: 'rgba(226, 244, 255, 0.55)', width: 1.2 }),
})
const townStyle = new Style({
  fill: undefined,
  stroke: new Stroke({ color: 'rgba(200, 230, 250, 0.32)', width: 0.8 }),
})
const boundaryStyles = [
  new Style({ stroke: new Stroke({ color: 'rgba(150, 226, 255, 0.28)', width: 8 }) }),
  new Style({ stroke: new Stroke({ color: '#a8e8ff', width: 2.4 }) }),
]

let zjqxMap: InstanceType<typeof ZJQXOpenLayersMap> | null = null
let rawMap: OlMap | null = null
/** 卫星网格按可视范围裁切时向外留的余量（度）：够覆盖市界外的柔化过渡，又不至于带进大片无用格点 */
const GRID_CROP_MARGIN = 0.35
let boundaryGeoJson: any = null
let boundaryFeatures: Feature<Geometry>[] = []
let countyFeatures: Feature<Geometry>[] = []
let gridLayer: InstanceType<typeof ZJQXOpenLayersGridFieldLayer> | null = null
/**
 * 独立的数值标注层：只画格点数值。
 * 标注原来和填色同层会被市界裁掉半边文字，所以拆层；拆层后 clip 不再作用于标注，
 * 又导致界外数值铺满整屏 —— 现在改由 getLabelGridSource 把界外格点置为缺测，
 * 既不裁字，也只显示湖州境内的数值。
 */
let gridLabelLayer: InstanceType<typeof ZJQXOpenLayersGridFieldLayer> | null = null
let countyLayer: VectorLayer<VectorSource> | null = null
let townLayer: VectorLayer<VectorSource> | null = null
let countySource: VectorSource<Feature<Geometry>> | null = null
let townSource: VectorSource<Feature<Geometry>> | null = null
let regionMaskLayer: VectorLayer<VectorSource> | null = null
let regionOutlineLayer: VectorLayer<VectorSource> | null = null
const labelOverlays: Overlay[] = []
const stationOverlays: Overlay[] = []
let resizeObserver: ResizeObserver | null = null

/** 当前色标的配置与预渲染资源：同一套色标只算一次，切时次直接复用 */
const colorPreset = () => COLOR_PRESETS[props.colorMode ?? 'radiation']

const colorConfig = (): ColorScaleJson => {
  const preset = colorPreset()
  return { fieldName: preset.fieldName, stops: preset.stops }
}

const colorResourceCache = new Map<string, {
  colorize: ReturnType<typeof createColorScale>
  palette: ReturnType<typeof createPaletteTextureData>
}>()

const getColorResources = () => {
  const preset = colorPreset()
  const cached = colorResourceCache.get(preset.fieldName)
  if (cached) return cached
  const config = colorConfig()
  // 连续色标：原先 step 模式每 100 W/m² 一档，市域内大片同档硬边色块（用户反馈「很粗」）；
  // 改成连续插值后，配合 fillType=3（单调三次 Hermite）与 LINEAR 纹理过滤得到平滑渐变。
  const created = {
    colorize: createColorScale(config, { mode: 'continuous', stopKey: 'stops' }),
    palette: createPaletteTextureData(config, { mode: 'continuous', stopKey: 'stops' }),
  }
  colorResourceCache.set(preset.fieldName, created)
  return created
}

/** 把解析后的卫星格点压到可渲染规模，返回 gridfield 需要的网格结构 */
const buildParsedGrid = (parsed: ScmocPngGrid) => {
  const { meta, values } = parsed
  const source = {
    nx: meta.width,
    ny: meta.height,
    startLon: meta.sLon,
    startLat: meta.sLat,
    lonStep: meta.lonStep,
    latStep: meta.latStep,
    v: values,
  }
  // 卫星产品原图覆盖范围远大于湖州。裁边开启时先把可视范围以外裁掉：
  // 格点数从几十万降到几百，不必再做步长抽样，等值线与填色都保留原始分辨率。
  const hasBBox = boundaryBBox.east > boundaryBBox.west && boundaryBBox.north > boundaryBBox.south
  const cropped = props.showClip && hasBBox
    ? cropGridToExtent(source, boundaryBBox, GRID_CROP_MARGIN)
    : null
  // 辐射是平滑连续场，按均值抽样；取最大值会把场搓出阶梯块，等值线随之出现棱角
  const sampled = downsampleGridForRender(
    cropped ?? source,
    SCMOC_PNG_MISSING_VALUE,
    undefined,
    'mean',
  )
  return {
    element: 'RAD',
    fileName: '',
    title: '',
    reportTime: '',
    nx: sampled.nx,
    ny: sampled.ny,
    startLon: sampled.startLon,
    endLon: sampled.startLon + (sampled.nx - 1) * sampled.lonStep,
    startLat: sampled.startLat,
    endLat: sampled.startLat + (sampled.ny - 1) * sampled.latStep,
    lonStep: sampled.lonStep,
    latStep: sampled.latStep,
    missingValue: SCMOC_PNG_MISSING_VALUE,
    v: sampled.v,
  }
}

/**
 * 压采样 + 组装格点场开销不小（卫星原图 411×601），
 * 开关切换时会重复取值，这里按来源缓存一份。裁边开关会改变裁切范围，也要参与缓存键。
 */
let gridSourceCache: {
  parsed: ScmocPngGrid | null
  hour: number
  day: number
  clip: boolean
  value: ReturnType<typeof buildRadiationGrid> | ReturnType<typeof buildParsedGrid>
} | null = null

const getGridSource = () => {
  const parsed = props.parsedGrid ?? null
  if (
    gridSourceCache
    && gridSourceCache.parsed === parsed
    && gridSourceCache.clip === props.showClip
    && (parsed || (gridSourceCache.hour === props.hour && gridSourceCache.day === props.dayOffset))
  ) {
    return gridSourceCache.value
  }
  const value = parsed ? buildParsedGrid(parsed) : buildRadiationGrid(props.hour, props.dayOffset)
  gridSourceCache = { parsed, hour: props.hour, day: props.dayOffset, clip: props.showClip, value }
  return value
}

const getFillOptions = () => ({
  ...DEFAULT_GRID_FIELD_FILL_OPTIONS,
  enabled: props.showGrid && props.showFill,
  // 3 = 单调三次 Hermite（双三次）插值；Canvas 等值线在 matchFill 下会复用同一采样
  fillType: 3 as unknown as 0 | 1 | 2,
  opacity: props.showGrid && props.showFill ? 1 : 0,
  colorScaleExtend: { aboveMax: true, belowMin: true },
})

const getLabelOptions = () => ({
  ...DEFAULT_GRID_FIELD_LABEL_OPTIONS,
  // 填色与数值标注相互独立：关掉填色时仍可只看格点数值
  enabled: props.showGrid && props.showValues,
  // 与首页 MapCore 的格点标注一致：黑色字、500 字重、同字体栈
  color: '#000',
  fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
  fontWeight: 500,
  // 沿用 gridfield 按缩放级别自适应的标注间距（9-10 级约 58px），
  // 之前固定 130px 把标注压得只剩零星几个，看起来「很粗」
  zoomPresets: [
    { maxZoom: 8, minSpacingPx: 76, fontSize: 12, minVisibleLabelCols: 6, minVisibleLabelRows: 4 },
    { minZoom: 9, maxZoom: 10, minSpacingPx: 58, fontSize: 12, minVisibleLabelCols: 7, minVisibleLabelRows: 5 },
    { minZoom: 11, maxZoom: 12, minSpacingPx: 40, fontSize: 12, minVisibleLabelCols: 7, minVisibleLabelRows: 5 },
    { minZoom: 13, minSpacingPx: 26, fontSize: 12, minVisibleLabelCols: 8, minVisibleLabelRows: 6 },
  ],
})

const getClipOptions = () =>
  props.showClip && boundaryGeoJson ? { geometry: boundaryGeoJson } : null

/** 湖州市界的多边形环（经纬度）：标注层用它把数值限制在市界内 */
type LngLatRing = Array<[number, number]>
let boundaryRings: LngLatRing[] = []
/** 市界边表 [x1, y1, x2, y2, ...]：按行扫描线求交时复用，避免每次都遍历环顶点 */
let boundaryEdges: Float64Array | null = null
let boundaryBBox = { west: 0, east: 0, south: 0, north: 0 }

/** 从市界 GeoJSON 抽出所有环（Polygon / MultiPolygon 都支持），并顺便算出边表与包围盒 */
const collectBoundaryRings = (geojson: any) => {
  const rings: LngLatRing[] = []
  const pushGeometry = (geometry: any) => {
    if (!geometry) return
    if (geometry.type === 'Polygon') {
      const polygons = [geometry.coordinates as any[]]
      polygons.forEach((ring) => rings.push(ring as LngLatRing))
    } else if (geometry.type === 'MultiPolygon') {
      const polygons = geometry.coordinates as any[][]
      polygons.forEach((polygon) => polygon.forEach((ring) => rings.push(ring as LngLatRing)))
    }  }
  const features = Array.isArray(geojson?.features) ? geojson.features : [geojson]
  features.forEach((feature: any) => pushGeometry(feature?.geometry ?? feature))

  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  rings.forEach((ring) => {
    ring.forEach(([lon, lat]) => {
      if (lon < west) west = lon
      if (lon > east) east = lon
      if (lat < south) south = lat
      if (lat > north) north = lat
    })
  })

  let edgeCount = 0
  rings.forEach((ring) => { edgeCount += ring.length })
  const edges = new Float64Array(edgeCount * 4)
  let offset = 0
  rings.forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xj, yj] = ring[j]
      const [xi, yi] = ring[i]
      edges[offset] = xj
      edges[offset + 1] = yj
      edges[offset + 2] = xi
      edges[offset + 3] = yi
      offset += 4
    }
  })

  boundaryRings = rings
  boundaryEdges = edges
  boundaryBBox = Number.isFinite(west) && Number.isFinite(east) && Number.isFinite(south) && Number.isFinite(north)
    ? { west, east, south, north }
    : { west: 0, east: 0, south: 0, north: 0 }
}

/** 市界掩膜只与网格几何有关，按「行列数 + 起止格距」缓存，切时次不用重算 */
let labelMaskCache: { key: string; inside: Uint8Array } | null = null
/** 掩膜后的标注网格按源网格对象缓存，显示开关来回切也不重复拷贝 */
let labelGridCache: { source: WeatherGridJson; value: WeatherGridJson } | null = null
/** 上一次交给标注层的网格对象：裁边开关变化时据此判断要不要重传数据 */
let lastLabelGridSource: WeatherGridJson | null = null

/**
 * 按纬度行做扫描线：每行求出市界边的所有 x 交点，排序后奇偶配对即成「界内区间」，
 * 再把区间映射到该行的列号。复杂度是「行数 × 边数」，比逐格射线判断快两个数量级。
 */
const getLabelMask = (grid: WeatherGridJson) => {
  const key = `${grid.nx}x${grid.ny}:${grid.startLon},${grid.startLat},${grid.lonStep},${grid.latStep}`
  if (labelMaskCache?.key === key) return labelMaskCache.inside

  const cols = grid.nx
  const rows = grid.ny
  const inside = new Uint8Array(cols * rows)
  const edges = boundaryEdges
  if (edges && edges.length) {
    const { west, east, south, north } = boundaryBBox
    const crossings: number[] = []
    for (let row = 0; row < rows; row += 1) {
      const lat = grid.startLat + row * grid.latStep
      if (lat < south || lat > north) continue
      crossings.length = 0
      for (let index = 0; index < edges.length; index += 4) {
        const x1 = edges[index]
        const y1 = edges[index + 1]
        const x2 = edges[index + 2]
        const y2 = edges[index + 3]
        if ((y1 > lat) === (y2 > lat)) continue
        crossings.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1))
      }
      if (crossings.length < 2) continue
      crossings.sort((a, b) => a - b)
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const lo = Math.max(crossings[k], west)
        const hi = Math.min(crossings[k + 1], east)
        if (hi < lo) continue
        const colStart = Math.max(0, Math.ceil((lo - grid.startLon) / grid.lonStep))
        const colEnd = Math.min(cols - 1, Math.floor((hi - grid.startLon) / grid.lonStep))
        for (let col = colStart; col <= colEnd; col += 1) inside[row * cols + col] = 1
      }
    }
  }
  labelMaskCache = { key, inside }
  return inside
}

/**
 * 标注层专用网格：开启「地图裁边」时把市界外的格点值置为缺测。
 *
 * gridfield 的 clip 只裁填色画布，标注画布不受它影响（所以此前数值会铺到湖州以外）；
 * 直接给标注层加 clip 又会把市界处的数字裁成半个。改为在数据上做掩膜：
 * 界外格点变成缺测后库会跳过该点，整颗数字消失，界内数值保持完整。
 */
const getLabelGridSource = (): WeatherGridJson => {
  const source = getGridSource() as WeatherGridJson
  if (!props.showClip || !boundaryRings.length) return source
  if (labelGridCache && labelGridCache.source === source) return labelGridCache.value

  const mask = getLabelMask(source)
  const missing = typeof source.missingValue === 'number' ? source.missingValue : SCMOC_PNG_MISSING_VALUE
  const values = new Array<number>(mask.length)
  for (let index = 0; index < mask.length; index += 1) {
    const value = Number(source.v[index])
    values[index] = mask[index] && Number.isFinite(value) ? value : missing
  }
  const masked: WeatherGridJson = { ...source, missingValue: missing, v: values }
  labelGridCache = { source, value: masked }
  return masked
}

/**
 * 等值线细分采样步数。
 *
 * matchFill=true 时，每个格点单元会被切成 sampleSteps² 个小格再跑 marching squares，
 * 成本 ≈ 级别数 × sampleSteps² × 单元数。步数太小（2）时单个单元只落到一两段直线，
 * 大格点下就会看到明显的折线棱角；步数一律拉满（12）则在几十万格点上要几秒。
 * 这里按「采样预算 / （级别数 × 单元数）」反推步数，小网格自动用更细的采样把线画圆滑，
 * 大网格退回库默认附近的步数，成本可控。
 */
const CONTOUR_SAMPLE_BUDGET = 600000
const CONTOUR_MIN_STEPS = 2
const CONTOUR_MAX_STEPS = 8
const getContourSampleSteps = (levels: number) => {
  const grid = getGridSource()
  const cells = Math.max(1, (grid.nx - 1) * (grid.ny - 1))
  const budgetPerCell = CONTOUR_SAMPLE_BUDGET / (Math.max(1, levels) * cells)
  const steps = Math.floor(Math.sqrt(budgetPerCell))
  return Math.min(CONTOUR_MAX_STEPS, Math.max(CONTOUR_MIN_STEPS, steps))
}

/**
 * 等值线交给 gridfield 图层自己画（与首页/省平台一致）：
 * - matchFill 让等值线贴合填色的色阶边界（填色是单调三次插值，纯线性 marching squares
 *   在梯度的稀疏格点上会偏出几十像素，肉眼一眼就能看出来，所以必须开）
 * - canvas 模式自带标注（线上一处数值），shader 模式只画线
 * 旧的手写 marching squares 每格产出一段独立 LineString，上万个碎 Feature 又断又慢，已移除。
 */
const getContourOptions = () => {
  const enabled = props.showGrid && props.showContour
  const presetLevels = colorPreset().levels
  // 只保留落在当前数据值域内的级别：越界级别同样要遍历整张网格，纯属白跑
  let levels: number[] = presetLevels
  if (enabled) {
    const grid = getGridSource()
    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    for (let index = 0; index < grid.v.length; index += 1) {
      const value = Number(grid.v[index])
      if (!Number.isFinite(value) || value === SCMOC_PNG_MISSING_VALUE) continue
      if (value < min) min = value
      if (value > max) max = value
    }
    if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
      const inRange = presetLevels.filter((level) => level > min && level < max)
      if (inRange.length) levels = inRange
    }
  }

  return {
    enabled,
    levels,
    // canvas 模式才支持线上数值标注；shader 模式在本项目的 gpu-tiles 底色下不生效
    renderMode: 'canvas' as const,
    matchFill: true,
    // matchFill 会在每个格点单元内做 sampleSteps² 细分采样再跑 marching squares，
    // 成本 ≈ 级别数 × sampleSteps² × 单元数，步数按预算自适应（见 getContourSampleSteps）
    sampleSteps: getContourSampleSteps(levels.length),
    lineJoin: 'round' as const,
    color: 'rgba(8, 42, 78, 0.72)',
    width: 1,
    opacity: 0.95,
    labels: {
      enabled: true,
      color: '#082a4e',
      fontSize: 11,
      fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
      fontWeight: 600,
      formatter: (level: number) => String(Math.round(level)),
      // 不要白底胶囊，参考省平台：只在数字周围描一圈浅色 halo 保证可读
      boxed: false,
      haloColor: 'rgba(233, 248, 255, 0.9)',
      haloWidth: 2.4,
    },
  }
}

const buildGridLayer = () => {
  if (!zjqxMap) return
  // 卫星辐射与本地示意场都是「南 → 北」行序，统一按 south-to-north 解析
  const grid = normalizeWeatherGrid(getGridSource(), { rowOrder: 'south-to-north' })
  const resources = getColorResources()

  gridLayer = new ZJQXOpenLayersGridFieldLayer({
    data: grid,
    palette: resources.palette,
    colorize: resources.colorize,
    clip: getClipOptions() ?? undefined,
    fill: getFillOptions(),
    border: { enabled: false },
    // 数值标注交给 gridLabelLayer：填色层只负责填色与等值线，避免标注被裁边切掉一半
    labels: { ...getLabelOptions(), enabled: false },
    contours: getContourOptions(),
    renderCanvasContours: true,
    popup: false,
    zIndex: 30,
    opacity: 1,
    renderResolutionMode: 'integer-zoom',
    interpolate: true,
    ratio: 1.15,
  } as ZJQXOpenLayersGridFieldLayerOptions)

  zjqxMap.addZJQXLayer(gridLayer)

  // 标注层同样按 south-to-north 单独归一化一份：两个图层不共享同一份网格对象，避免互相改写
  // 数值只保留市界内的格点（见 getLabelGridSource），界外数字不再铺满整屏
  const labelGrid = normalizeWeatherGrid(getLabelGridSource(), { rowOrder: 'south-to-north' })
  gridLabelLayer = new ZJQXOpenLayersGridFieldLayer({
    data: labelGrid,
    palette: resources.palette,
    colorize: resources.colorize,
    fill: { ...DEFAULT_GRID_FIELD_FILL_OPTIONS, enabled: false, opacity: 0 },
    border: { enabled: false },
    labels: getLabelOptions(),
    contours: { enabled: false },
    popup: false,
    // 压在填色层(30)之上，乡镇/区县界(39/40)、市界(41)之下
    zIndex: 31,
    opacity: 1,
    renderResolutionMode: 'integer-zoom',
    interpolate: true,
    ratio: 1.15,
  } as ZJQXOpenLayersGridFieldLayerOptions)

  zjqxMap.addZJQXLayer(gridLabelLayer)
}

const removeGridLayer = () => {
  if (!zjqxMap) return
  // 必须用 gridfield 的 removeZJQXLayer：图层是 addZJQXLayer 加进内部容器的，
  // 直接 rawMap.removeLayer 摘不掉，会导致每次切时次都叠一层（填色叠加变糊、数值标注重复堆叠）
  if (gridLayer) {
    zjqxMap.removeZJQXLayer(gridLayer)
    gridLayer = null
  }
  if (gridLabelLayer) {
    zjqxMap.removeZJQXLayer(gridLabelLayer)
    gridLabelLayer = null
  }
  // 图层重建后等值线要重新交给新图层
  lastContourKey = ''
  // 标注层已重建，下次 rebuild 必须重新传一次数据
  lastLabelGridSource = null
}

/** 上一次交给图层的等值线配置签名：值没变就不重传，避免无关开关触发等值线重算 */
let lastContourKey = ''

/**
 * 切时次 / 切开关都走这里。
 * 已有图层时只 update，不 remove + new（重建会重新编译 WebGL 着色器、重新分配纹理，
 * 单帧顶出几百毫秒长任务，切换瞬间还会露出底图）。与首页 MapCore.updateGridLayer 同款做法。
 *
 * withData=false 用于纯显示开关：不重传 data，避免填色跟着一起重算
 * （点「等值线」只该画等值线，不该重绘一遍色斑）。
 */
const rebuildGrid = (withData = true) => {
  if (!zjqxMap || !rawMap) return
  // 站点辐射模式不画格点层：直接摘掉，避免每切一次时次又生成一遍示意格点场
  if (!props.showGrid) {
    removeGridLayer()
    return
  }
  if (!gridLayer) {
    if (props.showFill || props.showContour) buildGridLayer()
    return
  }
  const resources = getColorResources()
  const patch: Record<string, unknown> = {
    palette: resources.palette,
    colorize: resources.colorize,
    fill: getFillOptions(),
    labels: { ...getLabelOptions(), enabled: false },
    clip: getClipOptions(),
  }
  // 等值线是这一层最贵的一步：数据没变、等值线配置也没变时不要重传
  const contourOptions = getContourOptions()
  const contourKey = (contourOptions.enabled ? '1' : '0') + ':' + contourOptions.levels.join(',')
  if (withData || contourKey !== lastContourKey) {
    patch.contours = contourOptions
    lastContourKey = contourKey
  }
  if (withData) {
    patch.data = getGridSource()
    patch.normalize = { rowOrder: 'south-to-north' }
  }
  gridLayer.update(patch as any)

  // 标注层：同步数值开关；裁边开关变化时掩膜网格会换一份，也要重传数据
  if (gridLabelLayer) {
    const labelSource = getLabelGridSource()
    const labelPatch: Record<string, unknown> = {
      palette: resources.palette,
      colorize: resources.colorize,
      labels: getLabelOptions(),
    }
    if (withData || labelSource !== lastLabelGridSource) {
      labelPatch.data = labelSource
      labelPatch.normalize = { rowOrder: 'south-to-north' }
      lastLabelGridSource = labelSource
    }
    gridLabelLayer.update(labelPatch as any)
  }
}

/** 区县名 / 乡镇名标签：在几何中心放一个文本浮层 */
const buildNameOverlays = () => {
  if (!rawMap) return
  labelOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  if (!props.showCountyName && !props.showTownName) return

  const addLabel = (feature: Feature<Geometry>, className: string, text: string) => {
    const extent = feature.getGeometry()?.getExtent()
    if (!extent || !Number.isFinite(extent[0])) return
    const center: [number, number] = [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2]
    const element = document.createElement('div')
    element.className = className
    element.textContent = text
    const overlay = new Overlay({
      element,
      position: center,
      positioning: 'center-center',
      stopEvent: false,
    })
    rawMap?.addOverlay(overlay)
    labelOverlays.push(overlay)
  }

  if (props.showCountyName && countySource) {
    countySource.getFeatures().forEach((feature) => {
      addLabel(feature as Feature<Geometry>, 'ne-county-name', String(feature.get('NAME') || ''))
    })
  }
  if (props.showTownName && townSource) {
    townSource.getFeatures().forEach((feature) => {
      addLabel(feature as Feature<Geometry>, 'ne-town-name', String(feature.get('NAME') || ''))
    })
  }
}

const buildStationOverlays = () => {
  if (!rawMap) return
  stationOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))

  // 站点辐射：点位标记 + 站名 / 数值（都受「光伏电站」总开关控制）
  if (!props.stations || !props.showStations) return

  const showName = props.showStationName !== false
  const showValue = props.showStationValue !== false
  props.stations.forEach((station) => {
    const element = document.createElement('div')
    element.className = 'ne-station-label'
    const textParts: string[] = []
    if (showName) textParts.push(`<span class="ne-station-name">${station.name}</span>`)
    if (showValue) textParts.push(`<span class="ne-station-value">${station.value}</span>`)
    element.innerHTML = (textParts.length ? `<span class="ne-station-text">${textParts.join('')}</span>` : '')
      + '<span class="ne-station-pin"></span>'
    const overlay = new Overlay({
      element,
      position: fromLonLat([station.lon, station.lat]),
      positioning: 'bottom-center',
      // 让标记点圆心正好落在站点坐标上
      offset: [0, -4.5],
      stopEvent: false,
    })
    rawMap?.addOverlay(overlay)
    stationOverlays.push(overlay)
  })
}

/** 辐射预报站点标记：与站点辐射同一套金橙点位；可点击（stopEvent 让 DOM 收到 click） */
const forecastStationOverlays: Overlay[] = []
const buildForecastStationOverlays = () => {
  if (!rawMap) return
  forecastStationOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  const stations = props.forecastStations
  if (!stations || !stations.length) return
  stations.forEach((station) => {
    const element = document.createElement('div')
    element.className = 'ne-forecast-station'
    element.title = `${station.name} - 点击查看 FY-4B 辐射时序`
    element.innerHTML = '<span class="ne-station-pin"></span>'
    element.addEventListener('click', (event) => {
      event.stopPropagation()
      emit('station-click', station)
    })
    const overlay = new Overlay({
      element,
      position: fromLonLat([station.lon, station.lat]),
      positioning: 'bottom-center',
      offset: [0, -4.5],
      stopEvent: true,
    })
    rawMap?.addOverlay(overlay)
    forecastStationOverlays.push(overlay)
  })
}

/** 下钻高亮：压暗非选中区县 + 描边选中区县，与首页下钻观感一致 */
const updateRegionHighlight = (targetName: string) => {
  const map = rawMap
  if (!map) return
  const matched = targetName && countySource
    ? countySource.getFeatures().filter((feature) => String(feature.get('NAME') || '').includes(targetName))
    : []
  if (!matched.length) {
    if (regionMaskLayer && map.getLayers().getArray().includes(regionMaskLayer)) map.removeLayer(regionMaskLayer)
    if (regionOutlineLayer && map.getLayers().getArray().includes(regionOutlineLayer)) map.removeLayer(regionOutlineLayer)
    regionMaskLayer = null
    regionOutlineLayer = null
    return
  }
  const rings: number[][][] = []
  matched.forEach((feature) => {
    const g = feature.getGeometry() as any
    if (!g) return
    if (g.getType() === 'MultiPolygon') {
      g.getCoordinates().forEach((poly: number[][][]) => poly.forEach((ring: number[][]) => rings.push(ring)))
    } else if (g.getType() === 'Polygon') {
      g.getCoordinates().forEach((ring: number[][]) => rings.push(ring))
    }
  })
  if (!rings.length) return
  // 外环取整个湖州市界范围再外扩，保证遮罩覆盖全屏；内环挖空选中区县
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  boundaryFeatures.forEach((feature) => {
    const e = feature.getGeometry()?.getExtent()
    if (!e) return
    minX = Math.min(minX, e[0])
    minY = Math.min(minY, e[1])
    maxX = Math.max(maxX, e[2])
    maxY = Math.max(maxY, e[3])
  })
  if (!Number.isFinite(minX)) return
  const spanX = maxX - minX
  const spanY = maxY - minY
  const outer = [
    [minX - spanX, minY - spanY],
    [maxX + spanX, minY - spanY],
    [maxX + spanX, maxY + spanY],
    [minX - spanX, maxY + spanY],
    [minX - spanX, minY - spanY],
  ]
  const maskFeature = new Feature(new Polygon([outer, ...rings]))
  if (!regionMaskLayer) {
    regionMaskLayer = new VectorLayer({
      source: new VectorSource({ features: [maskFeature] }),
      style: new Style({ fill: new Fill({ color: REGION_MASK_COLOR }) }),
      zIndex: 42,
    })
    map.addLayer(regionMaskLayer)
  } else {
    regionMaskLayer.setSource(new VectorSource({ features: [maskFeature] }))
    if (!map.getLayers().getArray().includes(regionMaskLayer)) map.addLayer(regionMaskLayer)
  }
  const outlineFeature = new Feature({ geometry: matched[0].getGeometry() })
  if (!regionOutlineLayer) {
    regionOutlineLayer = new VectorLayer({
      source: new VectorSource({ features: [outlineFeature] }),
      style: new Style({
        stroke: new Stroke({ color: 'rgba(120, 236, 255, 0.95)', width: 2.6 }),
        fill: new Fill({ color: 'rgba(120, 236, 255, 0.10)' }),
      }),
      zIndex: 43,
    })
    map.addLayer(regionOutlineLayer)
  } else {
    regionOutlineLayer.setSource(new VectorSource({ features: [outlineFeature] }))
    if (!map.getLayers().getArray().includes(regionOutlineLayer)) map.addLayer(regionOutlineLayer)
  }
}
/** 按地区定位：市本级回到全市视角，区县贴合对应区县范围 */
const fitRegion = (animate = true) => {
  if (!rawMap) return
  const view = rawMap.getView()
  const size = rawMap.getSize()
  if (!size) return

  const countyNameMap: Record<RegionKey, string> = {
    huzhou: '',
    changxing: '长兴县',
    anji: '安吉县',
    wuxing: '吴兴区',
    nanxun: '南浔区',
    deqing: '德清县',
  }
  const targetName = countyNameMap[props.regionKey]
  updateRegionHighlight(targetName)

  const extentOf = (features: Feature<Geometry>[]): [number, number, number, number] | null => {
    let merged: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
    features.forEach((feature) => {
      const geometryExtent = feature.getGeometry()?.getExtent()
      if (!geometryExtent) return
      merged = [
        Math.min(merged[0], geometryExtent[0]),
        Math.min(merged[1], geometryExtent[1]),
        Math.max(merged[2], geometryExtent[2]),
        Math.max(merged[3], geometryExtent[3]),
      ]
    })
    return Number.isFinite(merged[0]) ? merged : null
  }

  let extent = extentOf(boundaryFeatures)
  if (targetName && countySource) {
    const matched = countySource
      .getFeatures()
      .filter((feature) => String(feature.get('NAME') || '').includes(targetName))
    if (matched.length) {
      extent = extentOf(matched as unknown as Feature<Geometry>[]) ?? extent
    }
  }
  if (!extent || !Number.isFinite(extent[0])) return

  const width = extent[2] - extent[0]
  const height = extent[3] - extent[1]
  view.fit(extent, {
    // padding 单位是像素：左栏是被浮层遮住的区域，留出 leftInset 才能让湖州落在可视区中央
    padding: [
      size[1] * 0.1,
      size[0] * 0.08,
      size[1] * 0.14,
      (props.leftInset ?? 0) + size[0] * 0.08,
    ],
    maxZoom: targetName ? 11.5 : 9.6,
    duration: animate ? 420 : 0,
  })
}

const createMap = async () => {
  if (!mapContainer.value || zjqxMap) return

  zjqxMap = ZJQXOpenLayersMap.initMap(mapContainer.value, {
    center: MAP_CENTER,
    zoom: MAP_ZOOM,
    minZoom: 7,
    maxZoom: 13,
    controls: false,
    baseLayer: {
      url: `https://t5.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${import.meta.env.VITE_APP_TDT_TK}`,
      sourceOptions: { crossOrigin: 'anonymous', maxZoom: 18, transition: 0, wrapX: true },
      layerOptions: { className: 'ne-base-tile-layer', zIndex: 0, preload: 3 },
    },
  })

  rawMap = zjqxMap.getRawMap()
  const map = rawMap
  const readOptions = {
    dataProjection: 'EPSG:4326',
    featureProjection: map.getView().getProjection(),
  }

  const [boundaryData, countyData, townData] = await Promise.all([
    fetch(BOUNDARY_URL).then((res) => {
      if (!res.ok) throw new Error(`边界数据加载失败: ${res.status}`)
      return res.json()
    }),
    fetch(COUNTY_URL).then((res) => {
      if (!res.ok) throw new Error(`区县边界加载失败: ${res.status}`)
      return res.json()
    }),
    fetch(TOWN_URL).then((res) => {
      if (!res.ok) throw new Error(`乡镇边界加载失败: ${res.status}`)
      return res.json()
    }),
  ])

  // 加载期间组件可能已卸载（切路由 / HMR），此时地图已销毁，不能再往上加图层
  if (!zjqxMap) return

  boundaryGeoJson = boundaryData
  // 标注层掩膜要用原始经纬度多边形（不是投影后的 OL 要素），这里单独抽一份环
  collectBoundaryRings(boundaryData)
  boundaryFeatures = geoJsonFormat.readFeatures(boundaryData, readOptions) as Feature<Geometry>[]
  countyFeatures = geoJsonFormat.readFeatures(countyData, readOptions) as Feature<Geometry>[]
  const townFeatures = geoJsonFormat.readFeatures(townData, readOptions) as Feature<Geometry>[]

  countySource = new VectorSource({ features: countyFeatures })
  townSource = new VectorSource({ features: townFeatures })

  // 矢量边界要压在格点填色之上，否则会被不透明填色盖住
  countyLayer = new VectorLayer({ source: countySource, style: countyStyle, zIndex: 40 })
  townLayer = new VectorLayer({ source: townSource, style: townStyle, zIndex: 39, visible: props.showTown })
  const boundaryLayer = new VectorLayer({
    source: new VectorSource({ features: boundaryFeatures }),
    style: boundaryStyles,
    zIndex: 41,
  })

  rawMap.addLayer(townLayer)
  rawMap.addLayer(countyLayer)
  rawMap.addLayer(boundaryLayer)
  countyLayer.setVisible(props.showCounty)

  fitRegion(false)
  rebuildGrid()
  buildNameOverlays()
  buildStationOverlays()
  buildForecastStationOverlays()

  resizeObserver = new ResizeObserver(() => {
    zjqxMap?.updateSize()
    rawMap?.render()
  })
  resizeObserver.observe(mapContainer.value)
}

onMounted(() => {
  void createMap().catch((error) => {
    console.error('[新能源] 地图初始化失败', error)
  })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  labelOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  stationOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  forecastStationOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  removeGridLayer()
  regionMaskLayer = null
  regionOutlineLayer = null
  if (zjqxMap) {
    zjqxMap.remove()
    zjqxMap = null
    rawMap = null
  }
})

// 格点数据变化：真实卫星格点、示意场时次，需要重传 data
watch(() => props.parsedGrid, () => rebuildGrid(true))

// 时次只在没有真实卫星格点（本地示意场）时才影响格点，避免真实数据下切时次重复刷新一次
watch(
  () => [props.hour, props.dayOffset],
  () => {
    if (!props.parsedGrid) rebuildGrid(true)
  },
)

// 纯显示开关：不重传 data，点「等值线」不会连带重绘色斑。
// 例外是裁边开关：它决定卫星网格要不要按可视范围裁切，需要重传数据。
watch(
  () => [props.showFill, props.showValues, props.showClip, props.showGrid, props.showContour],
  (next, prev) => rebuildGrid(!prev || next[2] !== prev[2]),
)

// 色标模式切换（辐射 ↔ 总云量）：只换配色与等值线级别，数据不变
watch(() => props.colorMode, () => rebuildGrid(false))

watch(() => [props.showCountyName, props.showTownName], buildNameOverlays)
watch(() => [props.showStations, props.showStationName, props.showStationValue], buildStationOverlays)
watch(() => props.stations, buildStationOverlays)
watch(() => props.forecastStations, buildForecastStationOverlays)
watch(
  () => props.showCounty,
  (visible) => countyLayer?.setVisible(visible),
)
watch(
  () => props.showTown,
  (visible) => townLayer?.setVisible(visible),
)
watch(
  () => props.regionKey,
  () => fitRegion(true),
)

watch(
  () => props.leftInset,
  () => fitRegion(false),
)

/**
 * 把当前地图合成成一张 PNG（dataURL）。
 * 各图层是独立的 canvas，按 OL 官方 export 示例把它们按 CSS 位置/透明度依次叠加。
 */
async function exportImage(): Promise<string> {
  const map = rawMap
  if (!map) throw new Error('地图未初始化')
  const size = map.getSize()
  if (!size || !size[0] || !size[1]) throw new Error('地图尺寸无效')

  // 等一帧渲染完成，确保所有 canvas 内容是最新的；瓦片没加载完也不能一直等，最多 3s
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 3000)
    map.once('rendercomplete', () => {
      window.clearTimeout(timer)
      resolve()
    })
    map.renderSync()
  })

  const target = document.createElement('canvas')
  target.width = size[0]
  target.height = size[1]
  const ctx = target.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  const nodes = map.getViewport().querySelectorAll('.ol-layer canvas, canvas.ol-layer')
  nodes.forEach((node) => {
    const canvas = node as HTMLCanvasElement
    if (!canvas.width || !canvas.height) return

    const parentStyle = (canvas.parentElement as HTMLElement | null)?.style
    const opacity = parentStyle?.opacity || canvas.style.opacity
    ctx.globalAlpha = opacity === '' || opacity === undefined ? 1 : Number(opacity) || 1

    const transform = canvas.style.transform
    if (transform && transform.indexOf('matrix') === 0) {
      const nums = transform.slice(transform.indexOf('(') + 1, transform.indexOf(')')).split(',').map(Number)
      ctx.setTransform(nums[0], nums[1], nums[2], nums[3], nums[4], nums[5])
      ctx.drawImage(canvas, 0, 0)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    const left = Number.parseFloat(canvas.style.left || '0') || 0
    const top = Number.parseFloat(canvas.style.top || '0') || 0
    const w = canvas.clientWidth || canvas.width
    const h = canvas.clientHeight || canvas.height
    ctx.drawImage(canvas, left, top, w, h)
  })
  ctx.globalAlpha = 1

  return target.toDataURL('image/png')
}

defineExpose({ exportImage })
</script>

<style scoped>
.ne-map {
  position: absolute;
  inset: 0;
}
</style>

<style>
/* 与首页同一套暗色滤镜：MapCore 里的 .zjqx-base-tile-layer 只在首页加载时才注入 */
.ne-base-tile-layer {
  filter: grayscale(100%) sepia(30%) invert(100%) saturate(270%);
}

.ne-county-name,
.ne-town-name {
  position: relative;
  z-index: 710;
  display: inline-block;
  width: max-content;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
  line-height: 1.2;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.75);
}

.ne-county-name {
  color: #d6f1ff;
  font-size: 13px;
  letter-spacing: 0.04em;
}

.ne-town-name {
  color: rgba(198, 226, 247, 0.85);
  font-size: 11px;
}

/* 站点辐射：点位标记 + 站名 + 数值（配色与首页自动站标注一致） */
.ne-station-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
  transform: translateZ(0);
}

.ne-station-label .ne-station-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.ne-station-label .ne-station-pin {
  display: block;
  width: 9px;
  height: 9px;
  border: 1px solid rgba(198, 242, 255, 0.95);
  border-radius: 50%;
  background: radial-gradient(circle, #fff8b0 0 26%, #ffb524 58%, rgba(255, 132, 0, 0.7) 100%);
  box-shadow: 0 0 7px rgba(255, 190, 60, 0.9);
}

.ne-station-label .ne-station-name {
  color: #e9fbff;
  font-size: 12px;
  line-height: 1.2;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.8), 0 0 6px rgba(0, 0, 0, 0.5);
}

.ne-station-label .ne-station-value {
  color: #ffbb00;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.8), 0 0 6px rgba(0, 0, 0, 0.5);
}

/* 辐射预报站点：金橙可点击点位（与站点辐射统一标识） */
.ne-forecast-station {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  pointer-events: auto;
}
.ne-forecast-station .ne-station-pin {
  display: block;
  width: 9px;
  height: 9px;
  border: 1px solid rgba(198, 242, 255, 0.95);
  border-radius: 50%;
  background: radial-gradient(circle, #fff8b0 0 26%, #ffb524 58%, rgba(255, 132, 0, 0.7) 100%);
  box-shadow: 0 0 7px rgba(255, 190, 60, 0.9);
  transition: transform 0.15s ease;
}
.ne-forecast-station:hover .ne-station-pin {
  transform: scale(1.35);
}
</style>
