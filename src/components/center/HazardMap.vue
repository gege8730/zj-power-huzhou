<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import Polygon from 'ol/geom/Polygon.js'
import CircleGeom from 'ol/geom/Circle.js'
import { fromLonLat, toLonLat } from 'ol/proj'
import type OlMap from 'ol/Map'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import type Geometry from 'ol/geom/Geometry'
import { HUZHOU_REGION_OPTIONS, type HuzhouRegionKey } from '@/constants/huzhouRegions'
import { getHazardLevelMeta, type HazardCountyRisk } from '@/types/geohazard'
import type { WarningItem } from '@/store/warningStore'
import type { IndustryRiskPoint } from '@/utils/industryRiskPoints'
import { toStaticResourceUrl } from '@/utils/resourceUrl'
import { resolveWarningIcon } from '@/utils/warningIcon'
import {
  parseCircle,
  parseCircleCenter,
  parsePolygonCenter,
  parsePolygonRing,
  readAdcodes,
} from '@/utils/warningLocation'

interface Props {
  /** 有风险的市县，空数组表示当前暂无风险 */
  counties: HazardCountyRisk[]
  /** 当前生效的气象预警，按 info.area 的经纬度挂到地图上 */
  warnings?: WarningItem[]
  /** 行业风险点（行业底座数据源），按经纬度挂行业图标 */
  riskPoints?: IndustryRiskPoint[]
  /** 地区选择：全市 / 单个区县，切换时贴合对应范围并压暗其余区县 */
  regionKey?: HuzhouRegionKey
  /** 地图控制组开关：区(县)界 / 区(县)名 / 乡镇界 / 乡镇名 / 地图裁边 */
  showCounty?: boolean
  showCountyName?: boolean
  showTown?: boolean
  showTownName?: boolean
  showClip?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  regionKey: 'huzhou',
  showCounty: true,
  showCountyName: false,
  showTown: false,
  showTownName: false,
  showClip: true,
})

/** 地图初始化视角：湖州全市居中（fitCityView 会按实际尺寸重算，这里只兜底首帧） */
const MAP_CENTER: [number, number] = [30.78, 119.86]
const MAP_ZOOM = 9
const MAP_MIN_ZOOM = 7
const MAP_MAX_ZOOM = 13

/** 静态边界数据：湖州市界与 6 个区县（含南太湖新区） */
const BOUNDARY_URL = `${import.meta.env.BASE_URL}sample/huz.geojson`
const COUNTY_URL = `${import.meta.env.BASE_URL}sample/huz_county.geojson`
const TOWN_URL = `${import.meta.env.BASE_URL}sample/town_bounder.geojson`

/** 地区选择下钻时压暗其余区县的颜色 */
const REGION_MASK_COLOR = 'rgba(1, 12, 28, 0.62)'
/** 「地图裁边」：市界以外压暗，让湖州范围更突出 */
const CLIP_MASK_COLOR = 'rgba(1, 12, 28, 0.45)'

const mapContainer = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const failed = ref(false)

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
let cachedTownStyle: Style[] = []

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

/** 乡镇界：比区县界更淡更细，只在需要时显示 */
const buildTownStyle = (scale: number): Style[] => [
  new Style({
    fill: new Fill({ color: 'rgba(0, 0, 0, 0)' }),
    stroke: new Stroke({ color: rgba(BORDER_COLOR, 0.34), width: 0.8 * scale }),
  }),
]

/** 尺寸变化后重新生成样式，供图层每次绘制时取用 */
const refreshLineStyles = () => {
  const scale = Math.round(lineScale() * 100) / 100
  if (scale === cachedScale) return
  cachedScale = scale
  cachedBoundaryStyle = buildBoundaryStyle(scale)
  cachedCountyStyle = buildCountyStyle(scale)
  cachedTownStyle = buildTownStyle(scale)
}

const boundaryStyle = () => {
  refreshLineStyles()
  return cachedBoundaryStyle
}

const countyStyle = () => {
  refreshLineStyles()
  return cachedCountyStyle
}

const townStyle = () => {
  refreshLineStyles()
  return cachedTownStyle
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
let townFeatures: Feature<Geometry>[] = []
let countyLayer: VectorLayer<VectorSource> | null = null
let townLayer: VectorLayer<VectorSource> | null = null
let riskSource: VectorSource<Feature<Geometry>> | null = null
let warningSource: VectorSource<Feature<Geometry>> | null = null
let warningLayer: VectorLayer<VectorSource<Feature<Geometry>>> | null = null
/** 预警影响区域填色（按红橙黄蓝上色），压在风险面之上、预警图标之下 */
let alertAreaSource: VectorSource<Feature<Geometry>> | null = null
/** 行业风险点图标层，压在预警图标之下 */
let riskPointSource: VectorSource<Feature<Geometry>> | null = null
/** 地区选择的两种表现：压暗非选中区县 + 描边选中区县 */
let regionMaskLayer: VectorLayer<VectorSource> | null = null
let regionOutlineLayer: VectorLayer<VectorSource> | null = null
/** 「地图裁边」：市界以外压暗 */
let clipMaskLayer: VectorLayer<VectorSource> | null = null
/** 区县名 / 乡镇名的 DOM 浮层 */
const nameOverlays: Overlay[] = []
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
    const adcode = Number(item.adcode)
    const shortCode = String(item.adcode ?? '').trim().slice(0, 6)
    // 区县边界 GeoJSON 用 9 位 adcode，接口给 6 位；两套键都试一遍
    const source = countyFeatureMap.get(adcode)
      ?? (shortCode ? countyFeatureMap.get(Number(`${shortCode}000`)) ?? countyFeatureMap.get(Number(shortCode)) : undefined)
    if (!source) return
    const feature = source.clone()
    feature.setProperties({ adcode: item.adcode, name: item.name, city: item.city, level: item.level })
    feature.setStyle(createRiskStyle(item.level))
    features.push(feature)
  })
  riskSource.clear(true)
  riskSource.addFeatures(features)
}

/** 预警图标的屏幕高度（px）：按渲染宽度轻微缩放，保证大屏够醒目、小屏不压地图 */
const warningIconHeight = () => {
  const width = rawMap?.getSize()?.[0] ?? DESIGN_WIDTH
  return Math.round(Math.min(34, Math.max(22, width / 60)))
}

/** 同一坐标上多条预警时，按次序横向错开，避免图标完全重叠 */
const WARNING_OVERLAP_STEP = 0.009

/** 图标缓存：同一张图标只解一次，避免反复 new Image（预警图标与行业图标共用） */
const mapIconCache = new Map<string, HTMLImageElement>()

/** 预警图标是第三方图片，先按可跨域加载，失败再退回普通加载 */
const loadImage = (url: string, crossOrigin: boolean) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    if (crossOrigin) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = url
  })

const loadMapIcon = async (url: string) => {
  const resourceUrl = toStaticResourceUrl(url)
  const cached = mapIconCache.get(resourceUrl)
  if (cached) return cached
  const image = (await loadImage(resourceUrl, true)) ?? (await loadImage(resourceUrl, false))
  if (image) mapIconCache.set(resourceUrl, image)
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

/** 预警等级 → 绘制顺序：红 > 橙 > 黄 > 蓝（等级高的后画，压在下面等级之上） */
const ALERT_AREA_RANK: Record<string, number> = { red: 0, orange: 1, yellow: 2, blue: 3 }

/** 预警区域填色：与图标同一套等级色，半透明面 + 实线描边 */
const createAlertAreaStyle = (level: string) => {
  const color = warningLevelColor(level)
  return new Style({
    fill: new Fill({ color: rgba(color, 0.26) }),
    stroke: new Stroke({ color: rgba(color, 0.92), width: 1.8 }),
  })
}

/** 预警区域几何：polygon → circle → 区县面（geocode）三种来源依次兜底 */
const buildAlertAreaGeometries = (item: WarningItem): Geometry[] => {
  const area = item.info?.area
  const projection = rawMap?.getView().getProjection()
  if (!projection) return []
  const geometries: Geometry[] = []

  const ring = parsePolygonRing(area?.polygon)
  if (ring.length >= 3) {
    const coordinates = ring.map(([lon, lat]) => fromLonLat([lon, lat], projection))
    geometries.push(new Polygon([[...coordinates, coordinates[0]]]))
  }
  if (!geometries.length) {
    const circle = parseCircle(area?.circle)
    if (circle) {
      geometries.push(new CircleGeom(fromLonLat(circle.center, projection), circle.radiusMeters))
    }
  }
  if (!geometries.length) {
    // 只给行政区码时按区县面填色；只认湖州本地码，省级预警不整片刷色
    readAdcodes(area?.geocode).forEach((code) => {
      const short = code.slice(0, 6)
      if (!short.startsWith('3305')) return
      const feature = countyFeatureMap.get(Number(code))
        ?? countyFeatureMap.get(Number(`${short}000`))
        ?? countyFeatureMap.get(Number(short))
      const geometry = feature?.getGeometry()
      if (geometry) geometries.push(geometry.clone())
    })
  }
  return geometries
}

/** 同一块区域的「身份」：优先行政区码，其次多边形/圆串本身，用来做区域去重 */
const alertAreaKey = (item: WarningItem) => {
  const area = item.info?.area
  return String(area?.geocode || area?.polygon || area?.circle || item.identifier || '').trim()
}

/** 按预警列表重建「预警影响区域」填色层 */
const syncAlertAreas = () => {
  if (!alertAreaSource) return

  // 同一块区域可能同时挂着多条不同等级的预警：只保留最高等级，
  // 否则半透明面互相叠加会混成看不出的颜色
  const byArea = new Map<string, { level: string; rank: number; item: WarningItem }>()
  const source = props.warnings ?? []
  source.forEach((item) => {
    const level = String(item.info?.severity || '').toLowerCase()
    if (!(level in ALERT_AREA_RANK)) return
    const key = alertAreaKey(item)
    if (!key) return
    const rank = ALERT_AREA_RANK[level]
    const previous = byArea.get(key)
    if (previous && previous.rank <= rank) return
    byArea.set(key, { level, rank, item })
  })

  const features: Feature<Geometry>[] = []
  // 等级低的先画，红色最后画、压在顶层
  Array.from(byArea.values())
    .sort((a, b) => b.rank - a.rank)
    .forEach(({ level, item }) => {
      const style = createAlertAreaStyle(level)
      buildAlertAreaGeometries(item).forEach((geometry) => {
        const feature = new Feature({ geometry })
        feature.setStyle(style)
        features.push(feature)
      })
    })

  alertAreaSource.clear(true)
  alertAreaSource.addFeatures(features)
}

/** 行业风险点数量多（湖州范围内实测近 2000 个），图标比预警图标小一档 */
const riskPointIconHeight = () => Math.max(14, Math.round(warningIconHeight() * 0.55))

/** 按风险点列表重建行业图标层（图标与左侧「行业底座」一致） */
const syncRiskPoints = async () => {
  if (!riskPointSource) return
  const source = riskPointSource
  const points = props.riskPoints ?? []
  if (!points.length) {
    source.clear(true)
    return
  }

  const height = riskPointIconHeight()
  const features: Feature<Geometry>[] = []
  for (const point of points) {
    const image = point.icon ? await loadMapIcon(point.icon) : null
    if (!image) continue
    const feature = new Feature({
      geometry: new Point(fromLonLat([point.lon, point.lat])),
    })
    feature.setProperties({ riskPointName: point.name, industryKey: point.industryKey })
    feature.setStyle(
      new Style({
        image: new Icon({
          img: image,
          scale: height / Math.max(1, image.naturalHeight),
          anchor: [0.5, 1],
        }),
      }),
    )
    features.push(feature)
  }

  // 异步加载图标过程中列表可能已更新，只有仍是同一个 source 才写回
  if (riskPointSource !== source) return
  source.clear(true)
  source.addFeatures(features)
}

/** 把一条预警解析成落点：polygon → circle → geocode 区县质心 */
const resolveWarningPlacement = (item: WarningItem): WarningPlacement | null => {
  const area = item.info?.area
  const iconUrl = resolveWarningIcon(item)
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
    const image = placement.iconUrl ? await loadMapIcon(placement.iconUrl) : null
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

  const [boundaryData, countyData, townData] = await Promise.all([
    fetch(BOUNDARY_URL).then((res) => {
      if (!res.ok) throw new Error(`市界数据加载失败: ${res.status}`)
      return res.json()
    }),
    fetch(COUNTY_URL).then((res) => {
      if (!res.ok) throw new Error(`区县数据加载失败: ${res.status}`)
      return res.json()
    }),
    fetch(TOWN_URL).then((res) => {
      if (!res.ok) throw new Error(`乡镇数据加载失败: ${res.status}`)
      return res.json()
    }),
  ])

  boundaryFeatures = geoJsonFormat.readFeatures(boundaryData, readOptions) as Feature<Geometry>[]
  countyFeatures = geoJsonFormat.readFeatures(countyData, readOptions) as Feature<Geometry>[]
  townFeatures = geoJsonFormat.readFeatures(townData, readOptions) as Feature<Geometry>[]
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

  // 乡镇界压在区县界之下，默认隐藏，由「乡镇界」开关控制
  townLayer = new VectorLayer({
    source: new VectorSource({ features: townFeatures }),
    style: townStyle,
    zIndex: 17,
    visible: props.showTown,
  })
  rawMap.addLayer(townLayer)

  countyLayer = new VectorLayer({
    source: new VectorSource({ features: countyFeatures }),
    style: countyStyle,
    zIndex: 18,
    visible: props.showCounty,
  })
  rawMap.addLayer(countyLayer)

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

  // 预警影响区域填色：压在风险面(30)之上、预警图标(40)之下，按红橙黄蓝上色
  alertAreaSource = new VectorSource<Feature<Geometry>>({ features: [] })
  rawMap.addLayer(
    new VectorLayer({
      source: alertAreaSource,
      zIndex: 35,
      updateWhileAnimating: true,
      updateWhileInteracting: true,
    }),
  )

  // 行业风险点：行业图标，压在预警图标(40)之下
  riskPointSource = new VectorSource<Feature<Geometry>>({ features: [] })
  rawMap.addLayer(
    new VectorLayer({
      source: riskPointSource,
      zIndex: 38,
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

  syncRiskFeatures()
  void syncWarningFeatures()
  // 预警区域填色与图标同源，拿到预警后一起补画
  syncAlertAreas()
  // 行业风险点（行业底座数据源）
  void syncRiskPoints()
  // 地图控制组：裁边遮罩 + 区县/乡镇名称浮层
  syncClipMask()
  buildNameOverlays()
  // 地区选择：默认全市；如果进入页面时已选中区县，直接贴合到区县
  applyRegion(props.regionKey ?? 'huzhou', false)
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

const fitCityView = (animate = false) => {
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

  if (!animate) {
    view.setResolution(resolution)
    view.setCenter([centerX, centerY])
    return
  }
  view.animate({ resolution, center: [centerX, centerY], duration: 420 })
}

/** 地区选择：区县 key → 区县全称；全市返回空串 */
const regionCountyName = (key: HuzhouRegionKey) =>
  HUZHOU_REGION_OPTIONS.find((option) => option.key === key)?.countyName || ''

/** 把要素拆成多边形环，供「下钻遮罩」与「裁边遮罩」共用 */
const boundaryRingsOf = (features: Feature<Geometry>[]): number[][][] => {
  const rings: number[][][] = []
  features.forEach((feature) => {
    const geometry = feature.getGeometry() as any
    if (!geometry) return
    if (geometry.getType() === 'MultiPolygon') {
      geometry.getCoordinates().forEach((polygon: number[][][]) => polygon.forEach((ring: number[][]) => rings.push(ring)))
    } else if (geometry.getType() === 'Polygon') {
      geometry.getCoordinates().forEach((ring: number[][]) => rings.push(ring))
    }
  })
  return rings
}

/** 外环取湖州范围再外扩一大圈保证覆盖全屏，holes 为挖空区域 */
const buildMaskFeature = (holes: number[][][]): Feature<Geometry> | null => {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  boundaryFeatures.forEach((feature) => {
    const extent = feature.getGeometry()?.getExtent()
    if (!extent) return
    minX = Math.min(minX, extent[0])
    minY = Math.min(minY, extent[1])
    maxX = Math.max(maxX, extent[2])
    maxY = Math.max(maxY, extent[3])
  })
  if (!Number.isFinite(minX)) return null

  const spanX = maxX - minX
  const spanY = maxY - minY
  const outer = [
    [minX - spanX, minY - spanY],
    [maxX + spanX, minY - spanY],
    [maxX + spanX, maxY + spanY],
    [minX - spanX, maxY + spanY],
    [minX - spanX, minY - spanY],
  ]
  return new Feature({ geometry: new Polygon([outer, ...holes]) })
}

/** 「地图裁边」：市界以外压暗，关掉时移除遮罩 */
const syncClipMask = () => {
  const map = rawMap
  if (!map) return
  if (!props.showClip) {
    if (clipMaskLayer && map.getLayers().getArray().includes(clipMaskLayer)) map.removeLayer(clipMaskLayer)
    clipMaskLayer = null
    return
  }
  const maskFeature = buildMaskFeature(boundaryRingsOf(boundaryFeatures))
  if (!maskFeature) return
  if (!clipMaskLayer) {
    clipMaskLayer = new VectorLayer({
      source: new VectorSource({ features: [maskFeature] }),
      style: new Style({ fill: new Fill({ color: CLIP_MASK_COLOR }) }),
      zIndex: 44,
    })
    map.addLayer(clipMaskLayer)
  } else {
    clipMaskLayer.setSource(new VectorSource({ features: [maskFeature] }))
    if (!map.getLayers().getArray().includes(clipMaskLayer)) map.addLayer(clipMaskLayer)
  }
}

/** 区县名 / 乡镇名浮层：显示时在几何中心放一个文本 Overlay */
const buildNameOverlays = () => {
  const map = rawMap
  if (!map) return
  nameOverlays.splice(0).forEach((overlay) => map.removeOverlay(overlay))
  if (!props.showCountyName && !props.showTownName) return

  const addLabel = (feature: Feature<Geometry>, className: string, text: string) => {
    const extent = feature.getGeometry()?.getExtent()
    if (!extent || !Number.isFinite(extent[0]) || !text) return
    const element = document.createElement('div')
    element.className = className
    element.textContent = text
    const overlay = new Overlay({
      element,
      position: [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2],
      positioning: 'center-center',
      stopEvent: false,
    })
    map.addOverlay(overlay)
    nameOverlays.push(overlay)
  }

  if (props.showCountyName) {
    countyFeatures.forEach((feature) => addLabel(feature, 'hazard-county-name', String(feature.get('NAME') || '')))
  }
  if (props.showTownName) {
    townFeatures.forEach((feature) => addLabel(feature, 'hazard-town-name', String(feature.get('NAME') || '')))
  }
}

/** 地区选择的下钻强调：压暗其余区县 + 描边选中区县（与新能源页观感一致） */
const updateRegionHighlight = (targetName: string) => {
  const map = rawMap
  if (!map) return
  const matched = targetName
    ? countyFeatures.filter((feature) => String(feature.get('NAME') || '').includes(targetName))
    : []

  if (!matched.length) {
    if (regionMaskLayer && map.getLayers().getArray().includes(regionMaskLayer)) map.removeLayer(regionMaskLayer)
    if (regionOutlineLayer && map.getLayers().getArray().includes(regionOutlineLayer)) map.removeLayer(regionOutlineLayer)
    regionMaskLayer = null
    regionOutlineLayer = null
    return
  }

  const rings = boundaryRingsOf(matched)
  if (!rings.length) return
  const maskFeature = buildMaskFeature(rings)
  if (!maskFeature) return

  if (!regionMaskLayer) {
    regionMaskLayer = new VectorLayer({
      source: new VectorSource({ features: [maskFeature] }),
      style: new Style({ fill: new Fill({ color: REGION_MASK_COLOR }) }),
      zIndex: 45,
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
      zIndex: 46,
    })
    map.addLayer(regionOutlineLayer)
  } else {
    regionOutlineLayer.setSource(new VectorSource({ features: [outlineFeature] }))
    if (!map.getLayers().getArray().includes(regionOutlineLayer)) map.addLayer(regionOutlineLayer)
  }
}

/** 应用地区选择：全市回到湖州视角，区县贴合区县范围 */
const applyRegion = (key: HuzhouRegionKey, animate = false) => {
  const countyName = regionCountyName(key)
  updateRegionHighlight(countyName)
  if (!countyName || !rawMap) {
    fitCityView(animate)
    return
  }

  const extents = countyFeatures
    .filter((feature) => String(feature.get('NAME') || '').includes(countyName))
    .map((feature) => feature.getGeometry()?.getExtent())
    .filter((item): item is [number, number, number, number] => Boolean(item))
  if (!extents.length || !rawMap) {
    fitCityView(animate)
    return
  }
  const extent = extents.reduce<[number, number, number, number]>(
    (acc, item) => [
      Math.min(acc[0], item[0]),
      Math.min(acc[1], item[1]),
      Math.max(acc[2], item[2]),
      Math.max(acc[3], item[3]),
    ],
    extents[0],
  )

  const size = rawMap.getSize()
  if (!size) return
  rawMap.getView().fit(extent, {
    // 左侧风险面板 / 行业底座会压住地图左半，给左侧多留一点空间
    padding: [size[1] * 0.12, size[0] * 0.1, size[1] * 0.1, size[0] * 0.14],
    maxZoom: 11,
    duration: animate ? 420 : 0,
  })
}

watch(
  () => props.counties,
  () => syncRiskFeatures(),
  { deep: true },
)

// 预警数据是异步拉取的，拿到后按经纬度补挂图标，并按等级给影响区域上色
watch(
  () => props.warnings,
  () => {
    void syncWarningFeatures()
    syncAlertAreas()
  },
  { deep: true },
)

// 行业风险点：行业底座勾选联动后重新落点
watch(
  () => props.riskPoints,
  () => {
    void syncRiskPoints()
  },
  { deep: true },
)

// 地区选择：切换时贴合对应范围并刷新下钻遮罩
watch(
  () => props.regionKey,
  (key) => applyRegion(key ?? 'huzhou', true),
)

// 地图控制组开关
watch(() => props.showCounty, (visible) => countyLayer?.setVisible(visible))
watch(() => props.showTown, (visible) => townLayer?.setVisible(visible))
watch(() => [props.showCountyName, props.showTownName], () => buildNameOverlays())
watch(() => props.showClip, () => syncClipMask())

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
  riskSource = null
  warningSource = null
  warningLayer = null
  alertAreaSource = null
  riskPointSource = null
  regionMaskLayer = null
  regionOutlineLayer = null
  clipMaskLayer = null
  countyLayer = null
  townLayer = null
  nameOverlays.splice(0).forEach((overlay) => rawMap?.removeOverlay(overlay))
  countyFeatureMap.clear()
  countyCenterMap.clear()
  countyFeatures = []
  townFeatures = []
  boundaryFeatures = []
  rawMap = null
  zjqxMap?.destroy()
  zjqxMap = null
})
</script>

<template>
  <div class="hazard-map">
    <div ref="mapContainer" class="hazard-map__canvas"></div>

    <div v-if="loading" class="hazard-map__status">风险预警数据加载中…</div>
    <div v-else-if="failed" class="hazard-map__status hazard-map__status--error">地图底图加载失败，请检查网络后刷新</div>
  </div>
</template>

<style>
/* 天地图矢量底图统一转成深蓝暗色，与整屏大屏配色一致 */
.hazard-base-tile-layer {
  filter: grayscale(100%) sepia(30%) invert(100%) saturate(270%);
}

/* 区县名 / 乡镇名浮层：元素由 document.createElement 创建，样式必须写在非 scoped 块里 */
.hazard-county-name,
.hazard-town-name {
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

.hazard-county-name {
  color: #d6f1ff;
  font-size: 13px;
  letter-spacing: 0.04em;
}

.hazard-town-name {
  color: rgba(198, 226, 247, 0.85);
  font-size: 11px;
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

/* 加载 / 失败提示 */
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
