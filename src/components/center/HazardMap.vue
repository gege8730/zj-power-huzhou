<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ZJQXOpenLayersMap } from '@zjqx/gridfield'
import Feature from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import Overlay from 'ol/Overlay.js'
import Style from 'ol/style/Style'
import Fill from 'ol/style/Fill'
import Stroke from 'ol/style/Stroke'
import Icon from 'ol/style/Icon'
import CircleStyle from 'ol/style/Circle'
import Point from 'ol/geom/Point'
import { fromLonLat, toLonLat } from 'ol/proj'
import type OlMap from 'ol/Map'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import type Geometry from 'ol/geom/Geometry'
import { getHazardLevelMeta, type HazardCountyRisk } from '@/types/geohazard'
import type { WarningItem } from '@/store/warningStore'
import { parseCircleCenter, parsePolygonCenter, readAdcodes } from '@/utils/warningLocation'

interface Props {
  /** 有风险的市县，空数组表示当前暂无风险 */
  counties: HazardCountyRisk[]
  /** 当前生效的气象预警，按 info.area 的经纬度挂到地图上 */
  warnings?: WarningItem[]
}

const props = defineProps<Props>()

/** 地图初始化视角：湖州全市居中（fitBoundary 会按实际尺寸重算，这里只兜底首帧） */
const MAP_CENTER: [number, number] = [30.78, 119.86]
const MAP_ZOOM = 9
const MAP_MIN_ZOOM = 7
const MAP_MAX_ZOOM = 13

/** 静态边界数据：湖州市界与 6 个区县（含南太湖新区） */
const BOUNDARY_URL = `${import.meta.env.BASE_URL}sample/huz.geojson`
const COUNTY_URL = `${import.meta.env.BASE_URL}sample/huz_county.geojson`

/** 「无风险」浮签挂载的经纬度：湖州几何中心 */
const EMPTY_TIP_POSITION: [number, number] = [119.86, 30.79]

const mapContainer = ref<HTMLDivElement | null>(null)
const emptyTipRef = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const failed = ref(false)

const riskCount = computed(() => props.counties.length)

const geoJsonFormat = new GeoJSON()
const rgba = (hex: string, alpha: number) => {
  const value = hex.replace('#', '')
  const red = parseInt(value.slice(0, 2), 16)
  const green = parseInt(value.slice(2, 4), 16)
  const blue = parseInt(value.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

/** UI 稿以 1920 宽出图：省界白边约占屏宽 0.42%，地市界约 0.18%，区县细线约 0.06% */
const DESIGN_WIDTH = 1920

/** 线宽跟着渲染尺寸走，避免小屏上省界细得看不出轮廓 */
const lineScale = () => {
  const width = rawMap?.getSize()?.[0]
  if (!width) return 1
  return Math.min(1.4, Math.max(0.62, width / DESIGN_WIDTH))
}

let cachedScale = -1
let cachedBoundaryStyle: Style[] = []
let cachedCountyStyle: Style[] = []

/**
 * 边界线统一用亮蓝色 #76d8ff。
 * 市内外都不加填充，保持底图滤波后的基础深蓝。
 */
const BORDER_COLOR = '#76d8ff'

/** 湖州市界：亮蓝描边 + 一层外发光，不加填充 */
const buildBoundaryStyle = (scale: number): Style[] => [
  new Style({ stroke: new Stroke({ color: rgba(BORDER_COLOR, 0.22), width: 7 * scale }) }),
  new Style({
    fill: new Fill({ color: 'rgba(0, 0, 0, 0)' }),
    stroke: new Stroke({ color: BORDER_COLOR, width: 4.2 * scale }),
  }),
]

/** 区县界：同色系细线，透明度压一档形成次一级网格 */
const buildCountyStyle = (scale: number): Style[] => [
  new Style({
    fill: new Fill({ color: 'rgba(0, 0, 0, 0)' }),
    stroke: new Stroke({ color: rgba(BORDER_COLOR, 0.62), width: 1.1 * scale }),
  }),
]

/** 尺寸变化后重新生成样式，供图层每次绘制时取用 */
const refreshLineStyles = () => {
  const scale = Math.round(lineScale() * 100) / 100
  if (scale === cachedScale) return
  cachedScale = scale
  cachedBoundaryStyle = buildBoundaryStyle(scale)
  cachedCountyStyle = buildCountyStyle(scale)
}

const boundaryStyle = () => {
  refreshLineStyles()
  return cachedBoundaryStyle
}

const countyStyle = () => {
  refreshLineStyles()
  return cachedCountyStyle
}

/** 风险县：等级色填充 + 亮边 + 外发光，远看也能一眼认出 */
const createRiskStyle = (level: string) => {
  const meta = getHazardLevelMeta(level)
  return [
    new Style({ stroke: new Stroke({ color: rgba(meta.color, 0.22), width: 9 }) }),
    new Style({
      fill: new Fill({ color: rgba(meta.color, 0.55) }),
      stroke: new Stroke({ color: meta.color, width: 2.2 }),
    }),
  ]
}

let zjqxMap: ZJQXOpenLayersMap | null = null
let rawMap: OlMap | null = null
let boundaryFeatures: Feature<Geometry>[] = []
let countyFeatures: Feature<Geometry>[] = []
let riskSource: VectorSource<Feature<Geometry>> | null = null
let warningSource: VectorSource<Feature<Geometry>> | null = null
let warningLayer: VectorLayer<VectorSource<Feature<Geometry>>> | null = null
let emptyTipOverlay: Overlay | null = null
let resizeObserver: ResizeObserver | null = null
/** 区县 adcode → 自带几何的风险要素，用于按等级反复换色而不重复解析 GeoJSON */
const countyFeatureMap = new Map<number, Feature<Geometry>>()
/** 区县 adcode → 质心经纬度，预警只给 geocode 时用它兜底落点 */
const countyCenterMap = new Map<number, [number, number]>()

/** 按最新的风险列表重建风险图层要素 */
const syncRiskFeatures = () => {
  if (!riskSource) return
  const features: Feature<Geometry>[] = []
  props.counties.forEach((item) => {
    const source = countyFeatureMap.get(Number(item.adcode))
    if (!source) return
    const feature = source.clone()
    feature.setProperties({ adcode: item.adcode, name: item.name, city: item.city, level: item.level })
    feature.setStyle(createRiskStyle(item.level))
    features.push(feature)
  })
  riskSource.clear(true)
  riskSource.addFeatures(features)

  if (emptyTipOverlay) {
    emptyTipOverlay.setPosition(features.length ? undefined : fromLonLat(EMPTY_TIP_POSITION))
  }
}

/** 预警图标的屏幕高度（px）：按渲染宽度轻微缩放，保证大屏够醒目、小屏不压地图 */
const warningIconHeight = () => {
  const width = rawMap?.getSize()?.[0] ?? DESIGN_WIDTH
  return Math.round(Math.min(52, Math.max(30, width / 40)))
}

/** 同一坐标上多条预警时，按次序横向错开，避免图标完全重叠 */
const WARNING_OVERLAP_STEP = 0.014

/** 图标缓存：同一张预警图标只解一次，避免反复 new Image */
const warningIconCache = new Map<string, HTMLImageElement>()

/** 预警图标是第三方图片，先按可跨域加载，失败再退回普通加载 */
const loadImage = (url: string, crossOrigin: boolean) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    if (crossOrigin) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = url
  })

const loadWarningIcon = async (url: string) => {
  const cached = warningIconCache.get(url)
  if (cached) return cached
  const image = (await loadImage(url, true)) ?? (await loadImage(url, false))
  if (image) warningIconCache.set(url, image)
  return image
}

interface WarningPlacement {
  lon: number
  lat: number
  level: string
  iconUrl: string
  title: string
  item: WarningItem
}

/** 预警等级色：severity 首字母大写（Red/Orange/Yellow/Blue），图标缺失时用它画圆点 */
const WARNING_LEVEL_COLORS: Record<string, string> = {
  red: '#fa5151',
  orange: '#ff8f1f',
  yellow: '#ffd859',
  blue: '#4aa8ff',
}

const warningLevelColor = (level: string) =>
  WARNING_LEVEL_COLORS[String(level).toLowerCase()] || WARNING_LEVEL_COLORS.blue

/** 把一条预警解析成落点：polygon → circle → geocode 区县质心 */
const resolveWarningPlacement = (item: WarningItem): WarningPlacement | null => {
  const area = item.info?.area
  const iconUrl = item.icon_url || item.icon_url2 || ''
  const title = item.info?.headline || item.display_type_name || '气象预警'

  let point = parsePolygonCenter(area?.polygon) ?? parseCircleCenter(area?.circle)
  if (!point) {
    // geocode 是 12 位区县码，GeoJSON 里的 adcode 是 9 位（前 6 位 + 000）
    const adcodes = readAdcodes(area?.geocode)
    for (const code of adcodes) {
      const short = code.slice(0, 6)
      const center =
        countyCenterMap.get(Number(code)) ??
        countyCenterMap.get(Number(`${short}000`)) ??
        countyCenterMap.get(Number(short))
      if (center) {
        point = center
        break
      }
    }
  }
  if (!point) return null

  return {
    lon: point[0],
    lat: point[1],
    level: String(item.info?.severity || ''),
    iconUrl,
    title,
    item,
  }
}

/** 按预警列表重建预警图标图层 */
const syncWarningFeatures = async () => {
  if (!warningSource) return
  const source = warningSource
  const placements = (props.warnings ?? [])
    .map((item) => resolveWarningPlacement(item))
    .filter((placement): placement is WarningPlacement => Boolean(placement))

  if (!placements.length) {
    source.clear(true)
    return
  }

  // 同一落点（保留两位小数）内的图标依次右移，避免叠在一起看不出有几条
  const slotMap = new Map<string, number>()
  placements.forEach((placement) => {
    const key = `${placement.lon.toFixed(2)},${placement.lat.toFixed(2)}`
    const slot = slotMap.get(key) ?? 0
    slotMap.set(key, slot + 1)
    if (slot > 0) placement.lon += WARNING_OVERLAP_STEP * slot
  })

  const height = warningIconHeight()
  const features: Feature<Geometry>[] = []
  for (const placement of placements) {
    const image = placement.iconUrl ? await loadWarningIcon(placement.iconUrl) : null
    const feature = new Feature({
      geometry: new Point(fromLonLat([placement.lon, placement.lat])),
    })
    feature.setProperties({
      warningIndex: (props.warnings ?? []).indexOf(placement.item),
      warningTitle: placement.title,
      warningLevel: placement.level,
      warningIcon: placement.iconUrl,
    })
    feature.setStyle(
      new Style({
        image: image
          ? new Icon({ img: image, scale: height / Math.max(1, image.naturalHeight), anchor: [0.5, 1] })
          : undefined,
        text: undefined,
      }),
    )
    if (!image) {
      // 图标加载失败时用一个等级色圆点占位，保证位置可见、可点击
      feature.setStyle(
        new Style({
          image: new CircleStyle({
            radius: height / 4,
            fill: new Fill({ color: rgba(warningLevelColor(placement.level), 0.92) }),
            stroke: new Stroke({ color: '#ffffff', width: 1.2 }),
          }),
        }),
      )
    }
    features.push(feature)
  }

  // 异步过程中 props 可能已更新，只有仍是同一个 source 才写回
  if (warningSource !== source) return
  source.clear(true)
  source.addFeatures(features)
}

/** 点击预警图标时把对应预警抛给父组件，由父组件打开详情弹窗 */
const emit = defineEmits<{ (event: 'select-warning', item: WarningItem): void }>()

const handleMapClick = (event: MapBrowserEvent) => {
  if (!rawMap || !warningLayer) return
  const feature = rawMap.forEachFeatureAtPixel(
    event.pixel,
    (candidate) => candidate,
    { layerFilter: (layer) => layer === warningLayer, hitTolerance: 4 },
  )
  if (!feature) return
  const item = props.warnings?.[Number(feature.get('warningIndex'))]
  if (item) emit('select-warning', item)
}

const createMap = async () => {
  if (!mapContainer.value || zjqxMap) return

  zjqxMap = ZJQXOpenLayersMap.initMap(mapContainer.value, {
    center: MAP_CENTER,
    zoom: MAP_ZOOM,
    minZoom: MAP_MIN_ZOOM,
    maxZoom: MAP_MAX_ZOOM,
    controls: false,
    baseLayer: {
      url: `https://t5.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${import.meta.env.VITE_APP_TDT_TK}`,
      sourceOptions: {
        crossOrigin: 'anonymous',
        maxZoom: 18,
        transition: 0,
        wrapX: true,
      },
      layerOptions: {
        className: 'hazard-base-tile-layer',
        zIndex: 0,
        preload: 3,
      },
    },
  })

  rawMap = zjqxMap.getRawMap()
  const projection = rawMap.getView().getProjection()
  const readOptions = { dataProjection: 'EPSG:4326', featureProjection: projection }

  const [boundaryData, countyData] = await Promise.all([
    fetch(BOUNDARY_URL).then((res) => {
      if (!res.ok) throw new Error(`市界数据加载失败: ${res.status}`)
      return res.json()
    }),
    fetch(COUNTY_URL).then((res) => {
      if (!res.ok) throw new Error(`区县数据加载失败: ${res.status}`)
      return res.json()
    }),
  ])

  boundaryFeatures = geoJsonFormat.readFeatures(boundaryData, readOptions) as Feature<Geometry>[]
  countyFeatures = geoJsonFormat.readFeatures(countyData, readOptions) as Feature<Geometry>[]
  countyFeatures.forEach((feature) => {
    const adcode = Number(feature.get('adcode'))
    if (!Number.isFinite(adcode)) return
    countyFeatureMap.set(adcode, feature)
    // 预警只给 geocode（区县码）时，用区县外接框中心当落点
    const extent = feature.getGeometry()?.getExtent()
    if (extent) {
      const [lon, lat] = toLonLat([(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2], projection)
      countyCenterMap.set(adcode, [lon, lat])
    }
  })

  rawMap.addLayer(
    new VectorLayer({
      source: new VectorSource({ features: countyFeatures }),
      style: countyStyle,
      zIndex: 18,
    }),
  )

  rawMap.addLayer(
    new VectorLayer({
      source: new VectorSource({ features: boundaryFeatures }),
      style: boundaryStyle,
      zIndex: 20,
    }),
  )

  riskSource = new VectorSource<Feature<Geometry>>({ features: [] })
  rawMap.addLayer(
    new VectorLayer({
      source: riskSource,
      zIndex: 30,
      updateWhileAnimating: true,
      updateWhileInteracting: true,
    }),
  )

  warningSource = new VectorSource<Feature<Geometry>>({ features: [] })
  warningLayer = new VectorLayer({
    source: warningSource,
    zIndex: 40,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
  })
  rawMap.addLayer(warningLayer)
  rawMap.on('singleclick', handleMapClick)
  rawMap.getTargetElement()?.style.setProperty('cursor', 'default')
  rawMap.on('pointermove', (event) => {
    if (!rawMap || !warningLayer) return
    const hit = rawMap.hasFeatureAtPixel(event.pixel, {
      layerFilter: (layer) => layer === warningLayer,
      hitTolerance: 4,
    })
    const target = rawMap.getTargetElement()
    if (target) target.style.cursor = hit ? 'pointer' : 'default'
  })

  if (emptyTipRef.value) {
    emptyTipOverlay = new Overlay({
      element: emptyTipRef.value,
      positioning: 'center-center',
      stopEvent: false,
      offset: [0, 0],
    })
    rawMap.addOverlay(emptyTipOverlay)
  }

  syncRiskFeatures()
  void syncWarningFeatures()
  fitBoundary()
  loading.value = false

  resizeObserver = new ResizeObserver(() => {
    zjqxMap?.updateSize()
    // 线宽按渲染宽度换算，尺寸变化后要重新生成样式
    refreshLineStyles()
    rawMap?.render()
  })
  if (mapContainer.value) resizeObserver.observe(mapContainer.value)
}

/**
 * 湖州轮廓比浙江更扁（东西约 1.25 经度、南北约 0.81 经度）。
 * 以高度为主，再用宽度上限兜底，避免超宽屏把轮廓撑到左侧风险面板底下。
 */
const TARGET_HEIGHT_RATIO = 0.78
const MAX_WIDTH_RATIO = 0.56
const TARGET_CENTER_Y_RATIO = 0.52

const fitBoundary = () => {
  if (!rawMap) return
  const view = rawMap.getView()
  const size = rawMap.getSize()
  if (!size || !size[0] || !size[1]) return
  const source = new VectorSource({ features: boundaryFeatures })
  const extent = source.getExtent()
  if (!extent || !Number.isFinite(extent[0])) return

  const extentWidth = extent[2] - extent[0]
  const extentHeight = extent[3] - extent[1]
  const [viewportWidth, viewportHeight] = size

  // 分辨率越大轮廓越小：以高度为准，再用宽度上限把它压回来
  const resolution = Math.max(
    extentHeight / (viewportHeight * TARGET_HEIGHT_RATIO),
    extentWidth / (viewportWidth * MAX_WIDTH_RATIO),
  )
  const centerX = (extent[0] + extent[2]) / 2
  // 屏幕坐标向下，地图坐标向上：中心点下移多少，视图中心就要上移多少
  const centerY =
    (extent[1] + extent[3]) / 2 + (TARGET_CENTER_Y_RATIO - 0.5) * viewportHeight * resolution

  view.setResolution(resolution)
  view.setCenter([centerX, centerY])
}

watch(
  () => props.counties,
  () => syncRiskFeatures(),
  { deep: true },
)

// 预警数据是异步拉取的，拿到后按经纬度补挂图标
watch(
  () => props.warnings,
  () => {
    void syncWarningFeatures()
  },
  { deep: true },
)

onMounted(async () => {
  try {
    await createMap()
  } catch (error) {
    failed.value = true
    loading.value = false
    console.error('[HazardMap] 地图初始化失败', error)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  emptyTipOverlay = null
  riskSource = null
  warningSource = null
  warningLayer = null
  countyFeatureMap.clear()
  countyCenterMap.clear()
  countyFeatures = []
  boundaryFeatures = []
  rawMap = null
  zjqxMap?.destroy()
  zjqxMap = null
})
</script>

<template>
  <div class="hazard-map">
    <div ref="mapContainer" class="hazard-map__canvas"></div>

    <!-- 「无风险」浮签：仅在没有风险县时出现在湖州腹地 -->
    <div ref="emptyTipRef" class="hazard-map__empty-tip" :class="{ 'is-hidden': riskCount > 0 }">
      <span class="hazard-map__empty-tip-text">无风险</span>
    </div>

    <div v-if="loading" class="hazard-map__status">风险预警数据加载中…</div>
    <div v-else-if="failed" class="hazard-map__status hazard-map__status--error">地图底图加载失败，请检查网络后刷新</div>
  </div>
</template>

<style>
/* 天地图矢量底图统一转成深蓝暗色，与整屏大屏配色一致 */
.hazard-base-tile-layer {
  filter: grayscale(100%) sepia(30%) invert(100%) saturate(270%);
}
</style>

<style scoped>
.hazard-map {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  /* 与天地图滤波后的海域色一致，避免瓦片加载前出现色块跳变 */
  background: #1a315b;
}

.hazard-map__canvas {
  position: absolute;
  inset: 0;
}

/* 无风险浮签：圆角矩形 + 虚线描边 + 半透明深色填充 */
.hazard-map__empty-tip {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(0.3rem, 0.72vh, 0.55rem) clamp(0.85rem, 1.2vw, 1.4rem);
  border: 1px dashed rgba(196, 222, 246, 0.62);
  border-radius: clamp(0.28rem, 0.42vw, 0.45rem);
  background: rgba(5, 22, 45, 0.42);
  box-shadow: 0 0 0.6rem rgba(20, 70, 130, 0.26);
  backdrop-filter: blur(1px);
  transition: opacity 0.25s ease;
}

.hazard-map__empty-tip.is-hidden {
  opacity: 0;
  pointer-events: none;
}

.hazard-map__empty-tip-text {
  font-size: clamp(0.78rem, 0.86vw, 1.02rem);
  font-weight: 500;
  letter-spacing: 0.3em;
  text-indent: 0.3em;
  color: #cfe0f2;
  text-shadow: 0 0 0.5rem rgba(150, 200, 245, 0.4);
}

.hazard-map__status {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  font-size: clamp(0.78rem, 0.82vw, 0.92rem);
  letter-spacing: 0.1em;
  color: rgba(174, 214, 250, 0.86);
}

.hazard-map__status--error {
  color: var(--red);
}
</style>
