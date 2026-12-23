<template>
    <div class="map-container" ref="mapContainer">
        <div id="map"></div>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onActivated, onMounted, onUnmounted, ref, watch } from 'vue';
import { fromLonLat, toLonLat, transform, transformExtent } from 'ol/proj';
import { getRenderPixel } from 'ol/render.js';
import { apply as applyTransform } from 'ol/transform.js';
import Feature from 'ol/Feature.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import Point from 'ol/geom/Point.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import ImageLayer from 'ol/layer/Image.js';
import ImageStatic from 'ol/source/ImageStatic.js';
import CircleStyle from 'ol/style/Circle.js';
import Fill from 'ol/style/Fill.js';
import Icon from 'ol/style/Icon.js';
import Stroke from 'ol/style/Stroke.js';
import Style from 'ol/style/Style.js';
import {
    ZJQXOpenLayersMap as ZJQXMap,
    ZJQXOpenLayersGridFieldLayer as ZJQXGridFieldLayer,
    normalizeWeatherGrid,
    createColorScale,
    createPaletteTextureData,
    DEFAULT_GRID_FIELD_BORDER_OPTIONS,
    DEFAULT_GRID_FIELD_FILL_OPTIONS,
    DEFAULT_GRID_FIELD_LABEL_OPTIONS,
} from '@zjqx/gridfield';
import type { ColorScaleJson, ZJQXOpenLayersGridFieldLayerOptions, ClipGeometryInput } from '@zjqx/gridfield';
import { useFactorAnalysisStore, useLayerToolbarStore, useLayoutStore, useMapControlGroupStore, useMapStore, useWarningStore } from '@/store'
import type { WarningItem } from '@/store/warningStore'
import { parseCircleCenter, parsePolygonCenter, readAdcodes } from '@/utils/warningLocation'
import { toStaticResourceUrl } from '@/utils/resourceUrl'
import { resolveWarningIcon } from '@/utils/warningIcon'

const store = useMapStore()
const layerToolbarStore = useLayerToolbarStore()
const mapControlStore = useMapControlGroupStore()
const layoutStore = useLayoutStore()
const warningStore = useWarningStore()
const factorAnalysisStore = useFactorAnalysisStore()
const props = defineProps<{ warnings: WarningItem[] }>()

const mapContainer = ref<HTMLElement | null>(null);
let zjqxMap: InstanceType<typeof ZJQXMap> | null = null;
let resizeObserver: ResizeObserver | null = null;
let appliedConvectionInset = 0
let homeWarningSource: VectorSource<Feature> | null = null
let homeWarningLayer: VectorLayer<VectorSource<Feature>> | null = null
const warningCountyCenters = new Map<number, [number, number]>()
const warningImageCache = new Map<string, Promise<HTMLImageElement | null>>()
let warningRenderSerial = 0
/** 组件内所有未自动回收的定时器/帧句柄，onUnmounted 时统一清理，避免卸载后仍回调 */
const pendingTimeouts = new Set<number>()
const pendingAnimationFrames = new Set<number>()

/** 受跟踪的 setTimeout：回调执行后自动从集合移除 */
const trackTimeout = (fn: () => void, delay: number) => {
    const id = window.setTimeout(() => {
        pendingTimeouts.delete(id)
        fn()
    }, delay)
    pendingTimeouts.add(id)
    return id
}

/** 受跟踪的 requestAnimationFrame：回调执行后自动从集合移除 */
const trackAnimationFrame = (fn: FrameRequestCallback) => {
    const id = window.requestAnimationFrame((time) => {
        pendingAnimationFrames.delete(id)
        fn(time)
    })
    pendingAnimationFrames.add(id)
    return id
}

/** 时间轴拖动时自动站刷新的轻量防抖，避免每个刻度变化都触发一次接口 */
let stationRefreshTimer: number | null = null
const debouncedStationRefresh = () => {
    if (stationRefreshTimer !== null) window.clearTimeout(stationRefreshTimer)
    stationRefreshTimer = window.setTimeout(() => {
        stationRefreshTimer = null
        mapControlStore.refreshStationLayerVisible()
        if (mapControlStore.autoStationEnabled) {
            mapControlStore.loadStationDataByCurrentTime()
        }
    }, 120)
}

/** 整个组件内需要跨 setup 顶层与 onMounted 闭包共享的遮罩动画帧句柄 */
let regionMaskAnimation = 0

/** onMounted 内及顶层注册的 watch 停止句柄：卸载时统一停止，避免组件销毁后仍响应 store 变化 */
const mapWatchStoppers: Array<() => void> = []

/**
 * 地图初始中心略微东移：地图画布是全屏铺满（比中间可视列宽得多），
 * 右侧「南浔」站（120.42E）在原中心下会落到右侧面板底下看不见，
 * 东移约 0.17° 后五个代表站才全部落在可视区域里。
 */
const INITIAL_MAP_CENTER: [number, number] = [30.7541, 120.55];
const NORMAL_MAP_ZOOM = 9.9;
const FULLSCREEN_MAP_ZOOM = 10;
const MAP_ZOOM_ANIMATION_DURATION = 260;
const LAYOUT_TRANSITION_DURATION = 460;
const TOWN_BOUNDARY_URL = `${import.meta.env.VITE_APP_BASE_URL}/sample/town_bounder.geojson`;
const geoJsonFormat = new GeoJSON();
/** 强对流风险配色：接口 level 2 = 红色、1 = 黄色，0（无告警）= 低风险绿色 */
const CONVECTION_RISK_COLORS: Record<number, string> = {
    2: '#f14b57',
    1: '#ffda5a',
    0: '#52d195',
};
const VISIBILITY_RENDER_SCALE = 1000;
const COLOR_SCALE_UNDERFLOW_VALUE = -999999;
/** 地区下钻：遮罩、视角动画相关参数 */
const REGION_MASK_COLOR = 'rgba(3, 17, 34, 0.9)';
const REGION_MASK_Z_INDEX = 600;
const REGION_MASK_FADE_DURATION = 320;
const REGION_VIEW_DURATION = 620;
const REGION_VIEW_MAX_ZOOM = 12.4;
const REGION_VIEW_PANEL_GAP = 16;
const REGION_VIEW_PADDING = { top: 0.09, right: 0.08, bottom: 0.11, left: 0.08 };
/** 遮罩外环向外扩张的经纬度范围，保证缩到最小级别时也能盖住整个视野 */
const REGION_MASK_MARGIN = 15;

type ConvectionVectorLayer = VectorLayer<VectorSource<Feature>>;

const convectionTownStyleCache = new Map<string, Style>();

const getConvectionTownStyle = (feature: any) => {
    const riskLevel = Math.max(0, Math.min(2, Number(feature.get('riskLevel')) || 0));
    // 风险乡镇面层的白色描边跟随「乡镇界」勾选：勾选时保留乡镇分隔线，取消时只留填色连成片
    const showTownBoundary = mapControlStore.townBoundaryVisible;
    const cacheKey = `${riskLevel}_${showTownBoundary ? 1 : 0}`;
    const cached = convectionTownStyleCache.get(cacheKey as any);
    if (cached) return cached;

    const color = CONVECTION_RISK_COLORS[riskLevel];
    // 0 级用低风险绿色实心填充，其余档位按告警等级上色
    const style = color
        ? new Style({
            fill: new Fill({ color }),
            stroke: showTownBoundary
                ? new Stroke({ color: 'rgba(255, 255, 255, 0.92)', width: 1 })
                : undefined,
        })
        : new Style({ fill: new Fill({ color: 'rgba(0, 0, 0, 0)' }) });
    convectionTownStyleCache.set(cacheKey as any, style);
    return style;
};

const convectionOutlineStyle = new Style({
    stroke: new Stroke({ color: '#ffffff', width: 2.8 }),
});

const normalizeConvectionKey = (value: unknown) => String(value ?? '').trim();

        const getConvectionFeatureKeys = (feature: any) => {
            const properties = feature.getProperties();
            return [
                normalizeConvectionKey(properties.NAME),
                normalizeConvectionKey(properties.TOWN),
                normalizeConvectionKey(properties.name),
                normalizeConvectionKey(properties.town),
                normalizeConvectionKey(properties.adcode),
                normalizeConvectionKey(properties.adminCode),
                normalizeConvectionKey(properties.GNID),
                normalizeConvectionKey(properties.code),
            ].filter(Boolean);
        };

const closeRing = (ring: number[][]) => {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const closedRing = ring.map((point) => [...point]);
    const first = closedRing[0];
    const last = closedRing[closedRing.length - 1];
    if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) {
        closedRing.push([...first]);
    }
    return closedRing.length >= 4 ? closedRing : null;
};

const convertBoundaryLinesToPolygons = (geojson: any) => ({
    ...geojson,
    features: Array.isArray(geojson?.features)
        ? geojson.features.map((feature: any) => ({
            ...feature,
            geometry: convertLineGeometryToPolygon(feature?.geometry),
        }))
        : [],
});

const convertLineGeometryToPolygon = (geometry: any) => {
    if (!geometry) return geometry;
    if (geometry.type === 'LineString') {
        const ring = closeRing(geometry.coordinates);
        return ring ? { type: 'Polygon', coordinates: [ring] } : geometry;
    }
    if (geometry.type === 'MultiLineString') {
        const polygons = (geometry.coordinates || [])
            .map(closeRing)
            .filter(Boolean)
            .map((ring: number[][]) => [ring]);
        if (polygons.length === 1) return { type: 'Polygon', coordinates: polygons[0] };
        if (polygons.length > 1) return { type: 'MultiPolygon', coordinates: polygons };
    }
    return geometry;
};

const getOpenLayersMap = () => {
    const map = zjqxMap as any
    if (!map) return null

    const rawMap = map.getRawMap?.() || map.getOpenLayersMap?.() || map.map || map._map
    if (rawMap && typeof rawMap.updateSize === 'function') return rawMap
    if (typeof map.updateSize === 'function') return map
    return null
}

const resolveHomeWarningPoint = (item: WarningItem): [number, number] | null => {
    const area = item.info?.area
    const point = parsePolygonCenter(area?.polygon) ?? parseCircleCenter(area?.circle)
    if (point) return point

    for (const code of readAdcodes(area?.geocode)) {
        const shortCode = code.slice(0, 6)
        const center = warningCountyCenters.get(Number(code))
            ?? warningCountyCenters.get(Number(`${shortCode}000`))
            ?? warningCountyCenters.get(Number(shortCode))
        if (center) return center
    }
    return null
}

const loadHomeWarningImage = (url: string) => {
    const resourceUrl = toStaticResourceUrl(url)
    const cached = warningImageCache.get(resourceUrl)
    if (cached) return cached

    const imagePromise = new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image()
        image.crossOrigin = 'anonymous'
        image.onload = () => resolve(image)
        image.onerror = () => {
            const fallback = new Image()
            fallback.onload = () => resolve(fallback)
            fallback.onerror = () => resolve(null)
            fallback.src = url
        }
        image.src = resourceUrl
    })
    warningImageCache.set(resourceUrl, imagePromise)
    return imagePromise
}

const warningLevelColor = (severity?: string) => ({
    red: '#fa5151',
    orange: '#ff8f1f',
    yellow: '#ffd859',
    blue: '#4aa8ff',
}[String(severity || '').toLowerCase()] || '#4aa8ff')

type WarningIconBox = { x1: number; y1: number; x2: number; y2: number }

const warningSeverityRank = (item: WarningItem) => ({ red: 0, orange: 1, yellow: 2, blue: 3 }[String(item.info?.severity || '').toLowerCase()] ?? 9)
const WARNING_ICON_GAP = 4
const WARNING_ICON_EDGE_PADDING = 18
const WARNING_ICON_OFFSETS = (() => {
    const offsets: Array<[number, number]> = []
    for (let x = -12; x <= 12; x += 1) {
        for (let y = -12; y <= 12; y += 1) offsets.push([x, y])
    }
    // 由近到远：先横向错开（左右），再纵向错开，保证同一位置的多个图标横向排开
    return offsets.sort((a, b) => {
        const distanceA = Math.abs(a[0]) + Math.abs(a[1])
        const distanceB = Math.abs(b[0]) + Math.abs(b[1])
        if (distanceA !== distanceB) return distanceA - distanceB
        const horizontalA = Math.abs(a[0])
        const horizontalB = Math.abs(b[0])
        if (horizontalA !== horizontalB) return horizontalB - horizontalA
        if (a[0] !== b[0]) return b[0] - a[0]
        return a[1] - b[1]
    })
})()

const warningBoxesOverlap = (a: WarningIconBox, b: WarningIconBox) => (
    a.x1 < b.x2 + 2 && a.x2 + 2 > b.x1 && a.y1 < b.y2 + 2 && a.y2 + 2 > b.y1
)

const syncHomeWarningFeatures = async () => {
    const source = homeWarningSource
    if (!source) return

    const serial = ++warningRenderSerial
    const map = getOpenLayersMap() as any
    const warnings = !store.isConvectionMode && warningStore.showNoticeIcons ? props.warnings : []
    const placements = warnings
        .map((item, index) => ({ item, index, point: resolveHomeWarningPoint(item) }))
        .filter((entry): entry is { item: WarningItem; index: number; point: [number, number] } => Boolean(entry.point))
        // 高等级预警优先保留原始落点，其余预警再避让
        .sort((a, b) => warningSeverityRank(a.item) - warningSeverityRank(b.item) || a.index - b.index)
    const iconHeight = Math.round(Math.min(34, Math.max(22, (map?.getSize?.()?.[0] ?? 1920) / 60)))

    const loaded = await Promise.all(placements.map(async (entry) => {
        const iconUrl = resolveWarningIcon(entry.item)
        const image = iconUrl ? await loadHomeWarningImage(iconUrl) : null
        const ratio = image && image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 1
        if (image) {
            return { ...entry, image, anchorMode: 'bottom' as const, width: Math.max(1, iconHeight * ratio), height: iconHeight }
        }
        const size = Math.max(4, iconHeight / 2)
        return { ...entry, image: null, anchorMode: 'center' as const, width: size, height: size }
    }))
    if (serial !== warningRenderSerial || homeWarningSource !== source) return

    const mapSize = map?.getSize?.() ?? [1920, 1080]
    const canvasRect = mapContainer.value?.getBoundingClientRect()
    const stageRect = mapContainer.value?.closest('.map-stage')?.getBoundingClientRect()
    const viewWidth = mapSize[0] ?? canvasRect?.width ?? 1920
    const viewHeight = mapSize[1] ?? canvasRect?.height ?? 1080
    const stageLeft = stageRect && canvasRect ? stageRect.left - canvasRect.left : 0
    const stageTop = stageRect && canvasRect ? stageRect.top - canvasRect.top : 0
    const stageRight = stageRect && canvasRect ? stageRect.right - canvasRect.left : viewWidth
    const stageBottom = stageRect && canvasRect ? stageRect.bottom - canvasRect.top : viewHeight
    const edgePadding = Math.max(WARNING_ICON_EDGE_PADDING, Math.round(iconHeight * 0.6))
    const safeLeft = stageLeft + edgePadding
    const safeTop = stageTop + edgePadding
    const safeRight = stageRight - edgePadding
    const safeBottom = stageBottom - edgePadding
    const placedBoxes: WarningIconBox[] = []
    const features: Feature[] = []

    for (const entry of loaded) {
        const { item, point, image, anchorMode, width, height } = entry
        const coordinate = fromLonLat([point[0], point[1]])
        const preferredPixel = map?.getPixelFromCoordinate?.(coordinate)
        const preferred = Array.isArray(preferredPixel)
            ? [preferredPixel[0], preferredPixel[1]] as [number, number]
            : [viewWidth / 2, viewHeight / 2] as [number, number]
        // 落点已在地图可视区域外（被平移/缩放到视野外）时保持真实坐标，不强行拉回视口边缘
        const inStage = preferred[0] >= stageLeft && preferred[0] <= stageRight
            && preferred[1] >= stageTop && preferred[1] <= stageBottom
        let anchorCoordinate = coordinate

        if (inStage) {
            const halfWidth = width / 2
            const buildBox = (px: number, py: number): WarningIconBox => (anchorMode === 'bottom'
                ? { x1: px - halfWidth, y1: py - height, x2: px + halfWidth, y2: py }
                : { x1: px - halfWidth, y1: py - height / 2, x2: px + halfWidth, y2: py + height / 2 })
            const clampAnchor = (px: number, py: number): [number, number] => {
                let minX = safeLeft + halfWidth
                let maxX = safeRight - halfWidth
                let minY = anchorMode === 'bottom' ? safeTop + height : safeTop + height / 2
                let maxY = anchorMode === 'bottom' ? safeBottom : safeBottom - height / 2
                if (maxX < minX) { minX = (safeLeft + safeRight) / 2; maxX = minX }
                if (maxY < minY) { minY = (safeTop + safeBottom) / 2; maxY = minY }
                return [Math.min(Math.max(px, minX), maxX), Math.min(Math.max(py, minY), maxY)]
            }
            const baseAnchor = clampAnchor(preferred[0], preferred[1])
            const stepX = width + WARNING_ICON_GAP
            const stepY = height + WARNING_ICON_GAP
            let chosenAnchor: [number, number] | null = null
            let chosenBox: WarningIconBox | null = null
            for (const [offsetX, offsetY] of WARNING_ICON_OFFSETS) {
                const anchor = clampAnchor(baseAnchor[0] + offsetX * stepX, baseAnchor[1] + offsetY * stepY)
                const box = buildBox(anchor[0], anchor[1])
                if (placedBoxes.some((other) => warningBoxesOverlap(box, other))) continue
                chosenAnchor = anchor
                chosenBox = box
                break
            }
            if (!chosenAnchor || !chosenBox) {
                chosenAnchor = baseAnchor
                chosenBox = buildBox(baseAnchor[0], baseAnchor[1])
            }
            placedBoxes.push(chosenBox)
            anchorCoordinate = map?.getCoordinateFromPixel?.(chosenAnchor) ?? coordinate
        }

        const feature = new Feature({
            geometry: new Point(anchorCoordinate),
            warningItem: item,
        })
        feature.setStyle(new Style({
            image: image
                ? new Icon({ img: image, scale: iconHeight / Math.max(1, image.naturalHeight), anchor: [0.5, 1] })
                : new CircleStyle({
                    radius: iconHeight / 4,
                    fill: new Fill({ color: warningLevelColor(item.info?.severity) }),
                    stroke: new Stroke({ color: '#ffffff', width: 1.2 }),
                }),
        }))
        features.push(feature)
    }

    if (serial !== warningRenderSerial || homeWarningSource !== source) return
    source.clear(true)
    source.addFeatures(features)
}

const handleHomeWarningMapMove = () => {
    void syncHomeWarningFeatures()
}

const handleHomeWarningClick = (event: any) => {
    const map = getOpenLayersMap()
    if (!map || !homeWarningLayer) return
    const feature = map.forEachFeatureAtPixel(
        event.pixel,
        (candidate: Feature) => candidate,
        { layerFilter: (candidate: any) => candidate === homeWarningLayer, hitTolerance: 4 },
    ) as Feature | undefined
    const warning = feature?.get('warningItem') as WarningItem | undefined
    if (warning) warningStore.openWarning(warning)
}

/** 点击地图任意点弹出「实况要素分析」；点到预警图标时交给预警弹窗，不重复弹分析窗 */
const handleMapAnalysisClick = (event: any) => {
    const map = getOpenLayersMap()
    // 仅首页常规要素场景弹出「实况要素分析」，强对流专题点击不触发
    if (!map || store.isConvectionMode) return
    if (homeWarningLayer) {
        const hitWarning = map.forEachFeatureAtPixel(
            event.pixel,
            () => true,
            { layerFilter: (candidate: any) => candidate === homeWarningLayer, hitTolerance: 4 },
        )
        if (hitWarning) return
    }
    const lonLat = toLonLat(event.coordinate) as [number, number]
    if (!Array.isArray(lonLat) || lonLat.length < 2) return
    const [lng, lat] = lonLat
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
    factorAnalysisStore.openAnalysis(lng, lat)
}

mapWatchStoppers.push(watch(
    () => [props.warnings, warningStore.showNoticeIcons, store.isConvectionMode],
    () => { void syncHomeWarningFeatures() },
    { immediate: true },
))

const updateMapSize = () => {
    const map = getOpenLayersMap()
    map?.updateSize?.()
}

const updateMapSizeDuringLayoutTransition = () => {
    nextTick(() => {
        updateMapSize()
        syncConvectionMapInset()
        // 布局/全屏切换会改变地图可视舞台边界，预警图标需要按新边界重新避让
        void syncHomeWarningFeatures()
        trackTimeout(updateMapSize, 80)
        trackTimeout(updateMapSize, LAYOUT_TRANSITION_DURATION)
        trackTimeout(() => { void syncHomeWarningFeatures() }, LAYOUT_TRANSITION_DURATION)
    })
}

const getOpenLayersView = () => {
    const map = getOpenLayersMap() as any
    return map?.getView?.() || null
}

const getConvectionInset = () => {
    if (!store.isConvectionMode || layoutStore.isMapFullscreen) return 0
    const stage = mapContainer.value?.closest('.map-stage')
    return stage?.getBoundingClientRect().left ?? 0
}

const syncConvectionMapInset = () => {
    const inset = getConvectionInset()
    const delta = inset - appliedConvectionInset
    if (Math.abs(delta) < 0.5) return

    const view = getOpenLayersView() as any
    const center = view?.getCenter?.()
    const resolution = view?.getResolution?.()
    if (!center || !Number.isFinite(resolution)) return

    view.setCenter([center[0] - delta * resolution, center[1]])
    appliedConvectionInset = inset
}

const setMapZoom = (zoom: number, animate = true) => {
    const view = getOpenLayersView() as any
    if (!view) return

    const cityCenter = fromLonLat([INITIAL_MAP_CENTER[1], INITIAL_MAP_CENTER[0]])
    const inset = getConvectionInset()
    const resolution = view.getResolutionForZoom?.(zoom) ?? view.getResolution?.()
    const center = Number.isFinite(resolution)
        ? [cityCenter[0] - inset * resolution, cityCenter[1]]
        : cityCenter
    appliedConvectionInset = inset

    if (animate && typeof view.animate === 'function') {
        view.animate({
            center,
            zoom,
            duration: MAP_ZOOM_ANIMATION_DURATION,
        })
        return
    }

    if (typeof view.setCenter === 'function') {
        view.setCenter(center)
    }
    if (typeof view.setZoom === 'function') {
        view.setZoom(zoom)
    }
}

const applyFullscreenZoom = () => {
    nextTick(() => {
        updateMapSize()
        refreshMapView(true)
        trackTimeout(() => {
            updateMapSize()
            refreshMapView(false)
        }, LAYOUT_TRANSITION_DURATION)
    })
}

/** 地区下钻用的经纬度环面结构：面 = [外环, 内环...]，环 = [[lng, lat], ...] */
type LonLatPolygon = number[][][]

/** 把地区选择里的 GeoJSON 统一整理成经纬度面集合 */
const collectRegionPolygons = (geojson: any): LonLatPolygon[] => {
    const polygons: LonLatPolygon[] = []

    const pushPolygon = (coordinates: any) => {
        if (!Array.isArray(coordinates)) return
        const rings = coordinates.map(closeRing).filter(Boolean) as number[][][]
        if (rings.length) polygons.push(rings)
    }

    const features = Array.isArray(geojson?.features) ? geojson.features : []
    features.forEach((feature: any) => {
        const geometry = feature?.geometry
        if (geometry?.type === 'Polygon') pushPolygon(geometry.coordinates)
        if (geometry?.type === 'MultiPolygon') geometry.coordinates.forEach(pushPolygon)
    })

    return polygons
}

const getRegionPolygonsLonLatExtent = (polygons: LonLatPolygon[]) => {
    let minLng = Number.POSITIVE_INFINITY
    let maxLng = Number.NEGATIVE_INFINITY
    let minLat = Number.POSITIVE_INFINITY
    let maxLat = Number.NEGATIVE_INFINITY

    polygons.forEach((rings) => rings.forEach((ring) => ring.forEach((point) => {
        const lng = Number(point[0])
        const lat = Number(point[1])
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
        minLng = Math.min(minLng, lng)
        maxLng = Math.max(maxLng, lng)
        minLat = Math.min(minLat, lat)
        maxLat = Math.max(maxLat, lat)
    })))

    return [minLng, minLat, maxLng, maxLat] as [number, number, number, number]
}

/** 下钻定位时的可视区留白：按地图舞台（左右栏之间）而不是整屏计算，避免区县被侧栏挡住 */
const getRegionFitPadding = (mapSize: number[]) => {
    const [width = 0, height = 0] = mapSize
    const basePadding = [
        height * REGION_VIEW_PADDING.top,
        width * REGION_VIEW_PADDING.right,
        height * REGION_VIEW_PADDING.bottom,
        width * REGION_VIEW_PADDING.left,
    ]

    const mapArea = mapContainer.value
    const stage = mapArea?.closest('.map-stage') as HTMLElement | null
    if (!mapArea || !stage) return basePadding

    const areaRect = mapArea.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    const panelRect = document.querySelector('.control-groups')?.getBoundingClientRect()

    return [
        Math.max(basePadding[0], stageRect.top - areaRect.top),
        Math.max(basePadding[1], areaRect.right - stageRect.right),
        Math.max(basePadding[2], areaRect.bottom - stageRect.bottom),
        Math.max(basePadding[3], (panelRect?.right ?? stageRect.left) - areaRect.left + REGION_VIEW_PANEL_GAP),
    ]
}

/** 视角切到下钻区县：按区县范围做带动画的定位 */
const fitRegionExtent = (polygons: LonLatPolygon[], animate = true) => {
    const map = getOpenLayersMap() as any
    const view = getOpenLayersView() as any
    if (!map || !view || typeof view.fit !== 'function') return

    const [minLng, minLat, maxLng, maxLat] = getRegionPolygonsLonLatExtent(polygons)
    if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return

    const projection = view.getProjection?.() || 'EPSG:3857'
    const extent = transformExtent([minLng, minLat, maxLng, maxLat], 'EPSG:4326', projection)
    const padding = getRegionFitPadding(map.getSize?.() || [])

    view.fit(extent, {
        padding,
        maxZoom: REGION_VIEW_MAX_ZOOM,
        duration: animate ? REGION_VIEW_DURATION : 0,
    })
}

/** 回到整个湖州的默认视角 */
const setCityView = (animate = true) => {
    setMapZoom(layoutStore.isMapFullscreen ? FULLSCREEN_MAP_ZOOM : NORMAL_MAP_ZOOM, animate)
}

/** 当前地区的目标视角：下钻时贴合区县范围，否则回到整个湖州 */
const refreshMapView = (animate = true) => {
    const polygons = collectRegionPolygons(mapControlStore.selectedRegionBoundary)
    if (polygons.length) {
        fitRegionExtent(polygons, animate)
        return
    }
    setCityView(animate)
}

onMounted(async () => {
    try {
        // 初始化地图
        zjqxMap = ZJQXMap.initMap('map', {
            center: INITIAL_MAP_CENTER,
            zoom: NORMAL_MAP_ZOOM,
            maxZoom: 15.5,
            minZoom: 7.5,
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
                    className: 'zjqx-base-tile-layer',
                    zIndex: 0,
                    preload: 3,
                },
            },
        });
        layerToolbarStore.setMap(zjqxMap as any);
        mapControlStore.setMap(zjqxMap as any);

        if (mapContainer.value) {
            resizeObserver = new ResizeObserver(updateMapSizeDuringLayoutTransition)
            resizeObserver.observe(mapContainer.value)
        }
        updateMapSizeDuringLayoutTransition()
        // 首屏初始化时地图容器尺寸可能仍在随 grid 布局/字体加载变化，
        // OpenLayers 只在初始化时按当时尺寸套用 center/zoom；尺寸变化后若不重设视角，
        // 刷新进首页就会出现湖州偏左下的错位。这里在首屏布局稳定后回到默认全市视角。
        trackTimeout(() => refreshMapView(false), LAYOUT_TRANSITION_DURATION)

        // 两个 geojson 互不依赖，并行拉取以避免串行等待叠加首屏耗时
        const [adminBoundary, townBoundary] = await Promise.all([
            fetch(`${import.meta.env.VITE_APP_BASE_URL}/sample/huz.geojson`)
                .then((res) => {
                    if (!res.ok) throw new Error(`Failed to load geojson: ${res.status}`);
                    return res.json() as Promise<ClipGeometryInput>;
                }),
            fetch(TOWN_BOUNDARY_URL)
                .then((res) => {
                    if (!res.ok) throw new Error(`Failed to load town geojson: ${res.status}`);
                    return res.json();
                }),
        ]);

        const mainMap = getOpenLayersMap();
        const mapProjection = mainMap?.getView?.().getProjection?.();
        const projectedTownFeatures = mapProjection
            ? geoJsonFormat.readFeatures(convertBoundaryLinesToPolygons(townBoundary), {
                dataProjection: 'EPSG:4326',
                featureProjection: mapProjection,
            }) as Feature[]
            : [];
        const countyBounds = new Map<string, [number, number, number, number]>();
        projectedTownFeatures.forEach((feature) => {
            const adcode = String(feature.get('GNID') || feature.get('adcode') || '').trim();
            const countyCode = adcode.slice(0, 6);
            if (!/^\d{6}$/.test(countyCode)) return;
            const extent = feature.getGeometry()?.getExtent();
            if (!extent) return;
            const previous = countyBounds.get(countyCode);
            countyBounds.set(countyCode, previous
                ? [
                    Math.min(previous[0], extent[0]),
                    Math.min(previous[1], extent[1]),
                    Math.max(previous[2], extent[2]),
                    Math.max(previous[3], extent[3]),
                ]
                : [extent[0], extent[1], extent[2], extent[3]]);
        });
        if (mapProjection) {
            countyBounds.forEach((extent, countyCode) => {
                const center = transform(
                    [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2],
                    mapProjection,
                    'EPSG:4326',
                ) as [number, number];
                [countyCode, `${countyCode}000`, `${countyCode}000000`]
                    .forEach((code) => warningCountyCenters.set(Number(code), center));
            });
        }
        if (mainMap) {
            homeWarningSource = new VectorSource({ features: [] });
            homeWarningLayer = new VectorLayer({
                source: homeWarningSource,
                zIndex: 650,
                updateWhileAnimating: true,
                updateWhileInteracting: true,
            });
            mainMap.addLayer(homeWarningLayer);
            mainMap.on('singleclick', handleHomeWarningClick);
            mainMap.on('singleclick', handleMapAnalysisClick);
            mainMap.on('moveend', handleHomeWarningMapMove);
            void syncHomeWarningFeatures();
        }

        let layer: InstanceType<typeof ZJQXGridFieldLayer> | null = null;
        let gridLayerRenderResolutionMode: ZJQXOpenLayersGridFieldLayerOptions['renderResolutionMode'] | null = null;
        let visibilityValueLayer: InstanceType<typeof ZJQXGridFieldLayer> | null = null;
        let convectionTownLayer: ConvectionVectorLayer | null = null;
        let convectionOutlineLayer: ConvectionVectorLayer | null = null;
        let regionMaskLayer: ConvectionVectorLayer | null = null;
        let outlineRegionKey: string | null = null;
        let cityOutlineFeatures: Feature[] = [];

        const getGridControlOptions = (options: {
            fillEnabled?: boolean
            borderEnabled?: boolean
            labelsEnabled?: boolean
        } = {}) => {
            const fillEnabled = options.fillEnabled ?? mapControlStore.gridFillEnabled
            const borderEnabled = options.borderEnabled ?? mapControlStore.gridFillEnabled
            const labelsEnabled = options.labelsEnabled ?? (mapControlStore.gridFillEnabled && mapControlStore.gridValueVisible)
            // 相对湿度格点数值保留一位小数；库默认去掉整数尾零，
            // 这里显式给 precision:1 并同步所有 zoomPreset，配合构建期补丁保留尾零。
            // 相对湿度、强对流暴雨/大风实况的格点值要保留一位小数（库默认会去掉整数尾零）
            const oneDecimal = store.currentFactorType === 'humidity' || store.isConvectionGrbProduct
            return {
                fill: {
                    ...DEFAULT_GRID_FIELD_FILL_OPTIONS,
                    enabled: fillEnabled,
                    // 3 = 单调三次 Hermite（双三次）插值：着色器对 fillType!==1/2 走 16 点采样，
                    // 比双线性平滑且保持局部极值；类型声明只写了 0|1|2，这里做一次收窄
                    fillType: 3 as unknown as 0 | 1 | 2,
                    opacity: fillEnabled ? 1 : 0,
                    colorScaleExtend: {
                        aboveMax: true,  // 大于色标最大值，继续使用最大值颜色填色
                    }
                },
                border: {
                    ...DEFAULT_GRID_FIELD_BORDER_OPTIONS,
                    enabled: borderEnabled,
                    color: '#fff',
                    width: 2,
                },
                labels: {
                    ...DEFAULT_GRID_FIELD_LABEL_OPTIONS,
                    enabled: labelsEnabled,
                    color: '#000',
                    fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif',
                    fontWeight: 500,
                    // 相对湿度格点数值严格保留一位小数（整数显示 x.0）
                    ...(oneDecimal ? { precision: 1, rounding: 0 } : {}),
                    // 格点标注是切要素时最贵的一步（每帧重绘上千个文字 + 描边），实测顶出 300~450ms 长任务。
                    // 组件库的 zoomPresets 会覆盖这里的 minSpacingPx（zoom 9~10 默认只有 58px），
                    // 所以必须同时给出覆盖全部缩放级的 zoomPresets，间距才能真的拉大到 110px。
                    minSpacingPx: 110,
                    zoomPresets: [
                        {
                            minSpacingPx: 110,
                            fontSize: 12,
                            minVisibleLabelCols: 7,
                            minVisibleLabelRows: 5,
                            ...(oneDecimal ? { precision: 1, rounding: 0 } : {}),
                        },
                    ],
                },
            }
        };

        const isMeterUnit = (unit?: string) => {
            const normalizedUnit = String(unit || '').trim().toLowerCase()
            return ['m', 'meter', 'meters'].includes(normalizedUnit)
        }

        const shouldScaleVisibilityForFill = () => (
            store.currentFactorType === 'visibility'
            && isMeterUnit(store.mapRenderData.colorConfig?.unit)
        )

        const isMissingGridValue = (value: unknown, missingValue: unknown) => {
            const numericValue = Number(value)
            if (!Number.isFinite(numericValue)) return true
            if (missingValue == null) return false

            const numericMissingValue = Number(missingValue)
            return Number.isFinite(numericMissingValue) && numericValue === numericMissingValue
        }

        const scaleVisibilityMeterValue = (value: unknown, missingValue: unknown) => {
            if (isMissingGridValue(value, missingValue)) return Number(value)
            return Number(value) / VISIBILITY_RENDER_SCALE
        }

        const scaleOptionalVisibilityMeterValue = (value: unknown, missingValue: unknown) => {
            if (value == null || isMissingGridValue(value, missingValue)) return value
            return Number(value) / VISIBILITY_RENDER_SCALE
        }

        /**
         * Visibility data and legend stay in meters. The fill layer gets a
         * proportional down-scaled copy to keep large values inside the renderer range.
         */
        const getRenderGridData = (gridData: any) => {
            if (!gridData || !shouldScaleVisibilityForFill()) return gridData

            const missingValue = gridData.missingValue

            if (gridData.values instanceof Float32Array) {
                const values = new Float32Array(gridData.values.length)
                for (let index = 0; index < gridData.values.length; index++) {
                    values[index] = scaleVisibilityMeterValue(gridData.values[index], missingValue)
                }

                return {
                    ...gridData,
                    values,
                    minValue: scaleOptionalVisibilityMeterValue(gridData.minValue, missingValue),
                    maxValue: scaleOptionalVisibilityMeterValue(gridData.maxValue, missingValue),
                }
            }

            if (Array.isArray(gridData.v)) {
                return {
                    ...gridData,
                    v: gridData.v.map((value: unknown) => scaleVisibilityMeterValue(value, missingValue)),
                    minValue: scaleOptionalVisibilityMeterValue(gridData.minValue, missingValue),
                    maxValue: scaleOptionalVisibilityMeterValue(gridData.maxValue, missingValue),
                }
            }

            return gridData
        }

        const getRenderColorStops = () => {
            const stops = store.mapRenderData.colorConfig?.stops || []
            if (!shouldScaleVisibilityForFill()) return stops

            return stops.map((item) => ({
                ...item,
                value: item.value === COLOR_SCALE_UNDERFLOW_VALUE
                    ? item.value
                    : item.value / VISIBILITY_RENDER_SCALE,
            }))
        }

        const getColorScaleResources = () => {
            const config = store.mapRenderData.colorConfig
            if (!config?.stops?.length) return null

            const colorConfig: ColorScaleJson = {
                fieldName: config.fieldName,
                stops: getRenderColorStops(),
            }
            const colorize = createColorScale(colorConfig, { mode: 'step', stopKey: 'stops' });
            const palette = createPaletteTextureData(colorConfig, { mode: 'step', stopKey: 'stops' });
            return { colorConfig, colorize, palette }
        }

        const getGridRowOrder = () => (
            store.currentFactorType === 'radiation' ? 'north-to-south' : 'south-to-north'
        );

        // 降水按实际视图分辨率重绘，避免整数 zoom 缓存缩放造成色斑边缘变粗。
        const getGridRenderResolutionMode = () => (
            store.currentFactorType === 'precipitation' ? 'view-resolution' : 'integer-zoom'
        );

        const shouldUseVisibilityValueLayer = () => shouldScaleVisibilityForFill()

        const getMainGridControlOptions = () => getGridControlOptions({
            // 分类产品与套用实况色标的要素预报（值恒为 63 / 61 / -1）都不显示格点标注
            // 雷达外推保留标注：无回波格点在 store 里已置为缺测，不会再铺满 0
            labelsEnabled: shouldUseVisibilityValueLayer()
                || store.isConvectionCategoricalProduct
                || store.isConvectionGradedProduct
                ? false
                : undefined,
        })

        const getVisibilityValueControlOptions = () => {
            const controlOptions = getGridControlOptions({
                fillEnabled: false,
                borderEnabled: false,
                labelsEnabled: mapControlStore.gridFillEnabled && mapControlStore.gridValueVisible,
            })

            return {
                ...controlOptions,
                labels: {
                    ...controlOptions.labels,
                    precision: 0,
                    rounding: 1,
                    zoomPresets: (controlOptions.labels.zoomPresets || []).map((preset) => ({
                        ...preset,
                        precision: 0,
                        rounding: 1,
                    })),
                },
            }
        }

        const removeVisibilityValueLayer = () => {
            if (visibilityValueLayer && zjqxMap) {
                zjqxMap.removeZJQXLayer(visibilityValueLayer);
                visibilityValueLayer = null;
            }
        }

        const removeGridLayer = () => {
            if (layer && zjqxMap) {
                zjqxMap.removeZJQXLayer(layer);
                layer = null;
            }
            gridLayerRenderResolutionMode = null;
            removeVisibilityValueLayer();
        }

        // 切要素的中间态（新数据还没到）不要销毁图层：重建一次要重新编译 WebGL 着色器、
        // 重新分配纹理，实测单帧顶出 300ms 以上长任务。这里只把图层藏起来，数据到了直接复用。
        const hideGridLayer = () => {
            if (layer) {
                try {
                    layer.setOpacity(0)
                } catch {
                    removeGridLayer()
                }
            }
            if (visibilityValueLayer) {
                try {
                    visibilityValueLayer.setOpacity(0)
                } catch {
                    removeVisibilityValueLayer()
                }
            }
        }

        const removeConvectionLayers = () => {
            const map = getOpenLayersMap();
            if (!map) return;
            if (convectionTownLayer && map.getLayers().getArray().includes(convectionTownLayer)) {
                map.removeLayer(convectionTownLayer);
            }
            if (convectionOutlineLayer && map.getLayers().getArray().includes(convectionOutlineLayer)) {
                map.removeLayer(convectionOutlineLayer);
            }
            convectionTownLayer = null;
            convectionOutlineLayer = null;
            outlineRegionKey = null;
        };

        const updateConvectionFeatureRisk = () => {
            const renderData = store.mapRenderData.convectionData;
            const source = convectionTownLayer?.getSource();
            if (!renderData || !source) return;

            const features = source.getFeatures();

            // 先用当前帧给乡镇面上色（地图渲染口径）
            const currentFrame = store.currentConvectionFrame;
            if (currentFrame) {
                features.forEach((feature) => {
                    const riskLevel = getConvectionFeatureKeys(feature)
                        .map((key) => currentFrame[key])
                        .find((risk) => risk !== undefined) ?? 0;
                    feature.set('riskLevel', riskLevel);
                });
            }

            // 再为每一帧算出「地图可见面」里的最高风险，供时间轴色条使用，与填色同源
            const riskColors: Record<string, 0 | 1 | 2> = {};
            renderData.timeline.forEach((item) => {
                const frame = renderData.frames[item.filePath];
                let maxRisk: 0 | 1 | 2 = 0;
                features.forEach((feature) => {
                    const riskLevel = getConvectionFeatureKeys(feature)
                        .map((key) => frame?.[key])
                        .find((risk) => risk !== undefined) ?? 0;
                    if (riskLevel > maxRisk) maxRisk = riskLevel as 0 | 1 | 2;
                });
                riskColors[item.filePath] = maxRisk;
            });
            renderData.riskColors = riskColors;
            source.changed();
        };

        /** 强对流乡镇面层没有栅格裁剪能力：按“地图裁边”开关，用湖州市界对 canvas 做裁剪 */
        let cityClipPolygons: LonLatPolygon[] | null = null;
        const attachConvectionClip = (targetLayer: ConvectionVectorLayer) => {
            let clipped = false;

            targetLayer.on('prerender', (event: any) => {
                clipped = false;
                const map = getOpenLayersMap();
                const ctx = event.context as CanvasRenderingContext2D | undefined;
                const frameState = event.frameState;
                if (!map || !ctx || !frameState || !mapControlStore.mapClipEnabled) return;

                cityClipPolygons ??= collectRegionPolygons(adminBoundary);
                if (!cityClipPolygons.length) return;

                const projection = map.getView().getProjection();
                const pixel: number[] = [0, 0];
                ctx.save();
                ctx.beginPath();
                cityClipPolygons.forEach((rings) => rings.forEach((ring) => {
                    ring.forEach((point, index) => {
                        const coordinate = transform(point, 'EPSG:4326', projection);
                        pixel[0] = coordinate[0];
                        pixel[1] = coordinate[1];
                        applyTransform(frameState.coordinateToPixelTransform, pixel);
                        const [x, y] = getRenderPixel(event, pixel);
                        if (index === 0) ctx.moveTo(x, y);
                        else ctx.lineTo(x, y);
                    });
                    ctx.closePath();
                }));
                ctx.clip();
                clipped = true;
            });

            targetLayer.on('postrender', (event: any) => {
                if (!clipped) return;
                (event.context as CanvasRenderingContext2D).restore();
                clipped = false;
            });
        };

        const ensureConvectionLayers = () => {
            const map = getOpenLayersMap();
            const frame = store.currentConvectionFrame;
            if (!map || !store.isConvectionRiskView || !store.mapRenderData.convectionData || !frame) {
                removeConvectionLayers();
                // 强对流无数据时也要把常规填充层撤掉，避免残留上一场景的热力图
                if (store.isConvectionRiskView) hideGridLayer();
                return;
            }

            hideGridLayer();

            if (!convectionTownLayer) {
                convectionTownLayer = new VectorLayer({
                    source: new VectorSource({ features: projectedTownFeatures }),
                    style: getConvectionTownStyle,
                    zIndex: 330,
                    updateWhileAnimating: true,
                    updateWhileInteracting: true,
                });
                attachConvectionClip(convectionTownLayer);
                map.addLayer(convectionTownLayer);
            } else if (!map.getLayers().getArray().includes(convectionTownLayer)) {
                map.addLayer(convectionTownLayer);
            }

            if (!convectionOutlineLayer) {
                cityOutlineFeatures = geoJsonFormat.readFeatures(adminBoundary as any, {
                    dataProjection: 'EPSG:4326',
                    featureProjection: map.getView().getProjection(),
                }) as Feature[];
                convectionOutlineLayer = new VectorLayer({
                    source: new VectorSource({ features: cityOutlineFeatures }),
                    style: convectionOutlineStyle,
                    zIndex: 331,
                    updateWhileAnimating: true,
                    updateWhileInteracting: true,
                });
                map.addLayer(convectionOutlineLayer);
                outlineRegionKey = mapControlStore.selectedRegionKey === 'regionHuzhou' ? 'regionHuzhou' : null;
            } else if (!map.getLayers().getArray().includes(convectionOutlineLayer)) {
                map.addLayer(convectionOutlineLayer);
            }

            syncConvectionOutline();
            updateConvectionFeatureRisk();
        };

        /** 描边层：下钻时描区县轮廓，否则描湖州全市轮廓 */
        const syncConvectionOutline = () => {
            if (!convectionOutlineLayer) return;

            const regionKey = mapControlStore.selectedRegionKey;
            if (outlineRegionKey === regionKey) return;

            const boundary = mapControlStore.selectedRegionBoundary;
            if (regionKey !== 'regionHuzhou' && !boundary) return;

            const features = boundary
                ? geoJsonFormat.readFeatures(boundary, {
                    dataProjection: 'EPSG:4326',
                    featureProjection: getOpenLayersMap()?.getView().getProjection(),
                }) as Feature[]
                : cityOutlineFeatures;

            if (!features.length) return;
            convectionOutlineLayer.setSource(new VectorSource({ features }));
            outlineRegionKey = regionKey;
        };

        /** 区县遮罩：整个画面挖空下钻区县，其余区域压暗，实现“只展示当前区县” */
        const createRegionMaskFeature = (polygons: LonLatPolygon[]) => {
            const [minLng, minLat, maxLng, maxLat] = getRegionPolygonsLonLatExtent(polygons);
            const margin = REGION_MASK_MARGIN;
            const outerRing = [
                [minLng - margin, minLat - margin],
                [maxLng + margin, minLat - margin],
                [maxLng + margin, maxLat + margin],
                [minLng - margin, maxLat + margin],
                [minLng - margin, minLat - margin],
            ];
            const geometry = geoJsonFormat.readGeometry({
                type: 'Polygon',
                coordinates: [outerRing, ...polygons.map((rings) => rings[0])],
            }, {
                dataProjection: 'EPSG:4326',
                featureProjection: getOpenLayersMap()?.getView().getProjection(),
            });
            return new Feature(geometry as any);
        };

        const animateRegionMaskOpacity = (target: number) => {
            const targetLayer = regionMaskLayer;
            if (!targetLayer) return;

            if (regionMaskAnimation) {
                cancelAnimationFrame(regionMaskAnimation)
                pendingAnimationFrames.delete(regionMaskAnimation)
            }
            const start = targetLayer.getOpacity();
            const startTime = performance.now();
            const step = () => {
                const progress = Math.min(1, (performance.now() - startTime) / REGION_MASK_FADE_DURATION);
                targetLayer.setOpacity(start + (target - start) * progress);
                if (progress < 1) regionMaskAnimation = trackAnimationFrame(step);
            };
            regionMaskAnimation = trackAnimationFrame(step);
        };

        const updateRegionMask = (polygons: LonLatPolygon[]) => {
            const map = getOpenLayersMap();
            if (!map) return;

            const feature = createRegionMaskFeature(polygons);
            if (!regionMaskLayer) {
                regionMaskLayer = new VectorLayer({
                    source: new VectorSource({ features: [feature] }),
                    style: new Style({ fill: new Fill({ color: REGION_MASK_COLOR }) }),
                    zIndex: REGION_MASK_Z_INDEX,
                    opacity: 0,
                    updateWhileAnimating: true,
                    updateWhileInteracting: true,
                });
                map.addLayer(regionMaskLayer);
            } else {
                regionMaskLayer.setSource(new VectorSource({ features: [feature] }));
                regionMaskLayer.setOpacity(0);
                if (!map.getLayers().getArray().includes(regionMaskLayer)) {
                    map.addLayer(regionMaskLayer);
                }
            }
            animateRegionMaskOpacity(1);
        };

        const removeRegionMask = () => {
            if (regionMaskAnimation) {
                cancelAnimationFrame(regionMaskAnimation);
                pendingAnimationFrames.delete(regionMaskAnimation)
                regionMaskAnimation = 0;
            }
            const map = getOpenLayersMap();
            if (regionMaskLayer && map?.getLayers().getArray().includes(regionMaskLayer)) {
                map.removeLayer(regionMaskLayer);
            }
            regionMaskLayer = null;
        };

        /** 地区选择变化：切换区县时做一次带动画的下钻，回到湖州时恢复全市 */
        const applyRegionDrilldown = (animate = true) => {
            if (mapControlStore.isRegionDrilldown && !mapControlStore.selectedRegionBoundary) {
                void mapControlStore.loadCountyAreaResources();
                return;
            }

            const polygons = collectRegionPolygons(mapControlStore.selectedRegionBoundary);
            if (polygons.length) {
                updateRegionMask(polygons);
            } else {
                removeRegionMask();
            }

            syncConvectionOutline();
            refreshMapView(animate);
        };

        const applyGridControlOptions = () => {
            if (!layer && !visibilityValueLayer) return;
            try {
                layer?.update(getMainGridControlOptions() as any);
                visibilityValueLayer?.update(getVisibilityValueControlOptions() as any);
            } catch (error) {
                console.warn('更新填色图层显隐失败:', error);
            }
        };

        const applyLayerClip = (targetLayer: InstanceType<typeof ZJQXGridFieldLayer> | null) => {
            if (!targetLayer) return;

            const gridLayer = targetLayer as any;
            const clipGeometry = store.isConvectionImageProduct || store.isConvectionGrbProduct || store.isConvectionRadarForecast
                ? (mapControlStore.selectedRegionBoundary || adminBoundary)
                : adminBoundary;
            try {
                if (mapControlStore.mapClipEnabled) {
                    if (typeof gridLayer.setClipGeometry === 'function') {
                        gridLayer.setClipGeometry(clipGeometry);
                    }
                    if (typeof gridLayer.setClipEnabled === 'function') {
                        gridLayer.setClipEnabled(true);
                    } else if (typeof gridLayer.update === 'function') {
                        gridLayer.update({ clip: { geometry: clipGeometry, enabled: true } });
                    }
                    return;
                }

                if (typeof gridLayer.setClipEnabled === 'function') {
                    gridLayer.setClipEnabled(false);
                } else if (typeof gridLayer.clearClip === 'function') {
                    gridLayer.clearClip();
                } else if (typeof gridLayer.update === 'function') {
                    gridLayer.update({ clip: { enabled: false } });
                }
            } catch (error) {
                console.warn('更新地图裁剪状态失败:', error);
            }
        };

        const applyGridClip = () => {
            applyLayerClip(layer);
            applyLayerClip(visibilityValueLayer);
        };

        const syncVisibilityValueLayer = (gridData: any, colorResources: NonNullable<ReturnType<typeof getColorScaleResources>>) => {
            if (!shouldUseVisibilityValueLayer()) {
                removeVisibilityValueLayer();
                return;
            }

            const controlOptions = getVisibilityValueControlOptions();
            if (visibilityValueLayer) {
                visibilityValueLayer.update({
                    data: gridData,
                    normalize: { rowOrder: getGridRowOrder() },
                    palette: colorResources.palette,
                    colorize: colorResources.colorize,
                    ...controlOptions,
                } as any);
                applyLayerClip(visibilityValueLayer);
                return;
            }

            const grid = normalizeWeatherGrid(gridData, { rowOrder: getGridRowOrder() });
            visibilityValueLayer = new ZJQXGridFieldLayer({
                data: grid,
                palette: colorResources.palette,
                colorize: colorResources.colorize,
                clip: mapControlStore.mapClipEnabled
                    ? { geometry: store.isConvectionImageProduct || store.isConvectionGrbProduct ? (mapControlStore.selectedRegionBoundary || adminBoundary) : adminBoundary }
                    : undefined,
                ...controlOptions,
                popup: false,
                zIndex: 302,
                opacity: 1,
                renderResolutionMode: 'integer-zoom',
                interpolate: true,
                ratio: 1.15,
            } as ZJQXOpenLayersGridFieldLayerOptions);
            zjqxMap!.addZJQXLayer(visibilityValueLayer);
            applyLayerClip(visibilityValueLayer);
        };

        const updateGridLayer = () => {
            // 强对流场景的图层由 ensureConvectionLayers 接管；
            // 这里直接返回，避免切换瞬间把热力填充层清空导致“地图闪一下”
            if (store.isConvectionRiskView) return
            if (store.isConvectionImageProduct && !store.mapRenderData.gridData) {
                hideGridLayer();
                removeConvectionLayers();
                return
            }
            if (store.isConvectionGrbProduct && !store.mapRenderData.gridData) {
                hideGridLayer();
                removeConvectionLayers();
                return
            }
            // 离开风险视图（如切到暴雨实况）时立即撤掉乡镇风险层，避免等数据到达前残留
            removeConvectionLayers();
            const gridData = store.mapRenderData.gridData
            const colorResources = getColorScaleResources()
            if (!gridData || !zjqxMap || !colorResources) {
                hideGridLayer();
                return;
            }

            const renderGridData = getRenderGridData(gridData)
            const renderResolutionMode = getGridRenderResolutionMode();

            if (layer && gridLayerRenderResolutionMode !== renderResolutionMode) {
                zjqxMap.removeZJQXLayer(layer);
                layer = null;
                gridLayerRenderResolutionMode = null;
            }

            if (layer) {
                // 复用已有图层，仅 update 数据/色标，避免每次 gridData 变化都 new ZJQXGridFieldLayer
                // 触发整层移除重建（格点标注重排是这里最贵的一步）
                layer.setOpacity(1)
                layer.update({
                    data: renderGridData,
                    normalize: { rowOrder: getGridRowOrder() },
                    palette: colorResources.palette,
                    colorize: colorResources.colorize,
                })
            } else {
                const grid = normalizeWeatherGrid(renderGridData, { rowOrder: getGridRowOrder() });
                layer = new ZJQXGridFieldLayer({
                    data: grid,
                    palette: colorResources.palette,
                    colorize: colorResources.colorize,
                    clip: mapControlStore.mapClipEnabled
                        ? { geometry: store.isConvectionImageProduct || store.isConvectionGrbProduct || store.isConvectionRadarForecast ? (mapControlStore.selectedRegionBoundary || adminBoundary) : adminBoundary }
                        : undefined,
                    ...getMainGridControlOptions(),
                    popup: false,
                    zIndex: 300,
                    opacity: 1,
                    renderResolutionMode,
                    interpolate: true,
                    ratio: 1.15,
                } as ZJQXOpenLayersGridFieldLayerOptions);
                gridLayerRenderResolutionMode = renderResolutionMode;
                zjqxMap!.addZJQXLayer(layer);
            }
            syncVisibilityValueLayer(gridData, colorResources);
            applyGridControlOptions();
            applyGridClip();
        };

        // 网格/色标都是整体替换的对象，用引用比较即可；之前开了 deep: true，
        // 真实 751×901 网格（约 67 万格点）每次切换都会把整个 v 数组逐值遍历一遍。
        mapWatchStoppers.push(watch(() => [
            store.mapRenderData.gridData,
            store.mapRenderData.colorConfig,
            store.currentFactorType,
            store.productMode,
        ], () => {
            updateGridLayer();
        }, { immediate: true }));

        // 湿度标注精度由 currentFactorType 决定，切换要素时单独刷新一次，
        // 避免只切要素而 gridData / colorConfig 引用不变时格点标注沿用旧精度。
        mapWatchStoppers.push(watch(() => store.currentFactorType, () => {
            applyGridControlOptions();
        }));

        /** 雷电实况：地闪 + 云闪默认全开，落点跟随时间轴当前时次 */
        const renderLightningForLive = () => {
            if (!store.isConvectionLightningLive) return;
            const ptime = store.timeline.currentLabel?.filePath || '';
            if (!/^\d{14}$/.test(ptime)) return;
            void mapControlStore.renderLightningLayer(ptime);
        };

        // convectionData 同样是整体替换（各处都是直接赋值/置 null），引用比较足够
        mapWatchStoppers.push(watch(() => [
            store.isConvectionRiskView,
            store.mapRenderData.convectionData,
            store.currentConvectionFrame,
            store.timeline.currentLabel?.filePath,
        ], () => {
            ensureConvectionLayers();
        }, { immediate: true }));

        // 填色/数值/裁剪/乡镇界开关都走 gridfield 图层的 opacity/clip 选项即时生效：
        // OpenLayers 图层渲染在 canvas 上，透明度由库内部合成，外加 CSS transition 会与
        // 其逐帧重绘冲突（动画期间出现闪屏或残留），因此保留即时切换、不引入 CSS 淡入淡出。
        mapWatchStoppers.push(watch(() => [mapControlStore.gridFillEnabled, mapControlStore.gridValueVisible], () => {
            applyGridControlOptions();
        }, { immediate: true }));

        mapWatchStoppers.push(watch(() => mapControlStore.mapClipEnabled, () => {
            applyGridClip();
            convectionTownLayer?.changed();
        }, { immediate: true }));

        // 乡镇界开关变化时，风险面层要跟着去掉/恢复乡镇白色描边
        mapWatchStoppers.push(watch(() => mapControlStore.townBoundaryVisible, () => {
            convectionTownStyleCache.clear();
            convectionTownLayer?.changed();
        }));

        mapWatchStoppers.push(watch(() => [
            mapControlStore.selectedRegionKey,
            mapControlStore.selectedRegionBoundary,
        ], () => {
            applyRegionDrilldown(true);
            // 强对流产品的格点按选中地区裁剪，地区变化时需要同步刷新裁剪范围
            applyGridClip();
            renderLightningForLive();
        }, { immediate: true }));

        mapWatchStoppers.push(watch(() => [
            store.timeline.currentLabel?.dateTime,
            store.timeline.currentLabel?.filePath,
            store.currentSelection,
            store.productMode,
            mapControlStore.autoStationEnabled,
        ], () => {
            debouncedStationRefresh()
        }, { immediate: true }));

        mapWatchStoppers.push(watch(() => store.isConvectionLightningLive, (live, wasLive) => {
            if (live) {
                // 时次就绪后由下面的时间轴 watch 触发渲染
                mapControlStore.setLightningItemsChecked(true, true);
                renderLightningForLive();
                return;
            }
            if (wasLive) {
                mapControlStore.setLightningItemsChecked(false, false);
                mapControlStore.clearLightningLayer();
            }
        }, { immediate: true }));

        mapWatchStoppers.push(watch(() => store.timeline.currentLabel?.filePath, () => {
            renderLightningForLive();
        }));

        /**
         * 雷达实况：把 store 备好的 PNG 按固定经纬度范围贴到地图上。
         * 服务端返回的是 4000×4000 带透明通道的整幅图，直接 ImageStatic 叠上去即可，
         * 无需抠背景；范围与首页雷达一致（west, south, east, north）。
         */
        const RADAR_IMAGE_EXTENT_4326: [number, number, number, number] = [115.8459, 26.3196, 124.829, 34.07389];
        let radarImageLayer: ImageLayer<ImageStatic> | null = null;

        const removeRadarImageLayer = () => {
            if (!radarImageLayer) return;
            const map = getOpenLayersMap();
            if (map) map.removeLayer(radarImageLayer);
            radarImageLayer = null;
        };

        const renderRadarImageLayer = () => {
            const map = getOpenLayersMap();
            const url = store.mapRenderData.radarImageUrl;
            if (!map || !store.isConvectionRadarLive || !url) {
                removeRadarImageLayer();
                return;
            }
            const imageExtent = transformExtent(
                RADAR_IMAGE_EXTENT_4326,
                'EPSG:4326',
                map.getView().getProjection(),
            );
            // 换帧时只替换数据源、复用同一个图层：remove + add 会让整幅图消失一帧（播放时闪屏）
            if (radarImageLayer) {
                if (radarImageLayer.getSource()?.getUrl?.() === url) return;
                radarImageLayer.setSource(new ImageStatic({ url, imageExtent }));
                return;
            }
            radarImageLayer = new ImageLayer({
                source: new ImageStatic({ url, imageExtent }),
                opacity: 0.8,
                zIndex: 430,
            });
            map.addLayer(radarImageLayer);
        };

        mapWatchStoppers.push(watch(() => [store.isConvectionRadarLive, store.mapRenderData.radarImageUrl], () => {
            renderRadarImageLayer();
        }, { immediate: true }));

    } catch (error) {
        console.error('Failed to initialize map:', error);
    }
});


mapWatchStoppers.push(watch(() => layoutStore.isMapFullscreen, () => {
    updateMapSizeDuringLayoutTransition()
    applyFullscreenZoom()
}))

// 进入强对流专题时收起雷达/地闪/输电线路图层，避免隐藏的图层继续留在地图上；
// 退出专题时地区选择回到整个湖州
mapWatchStoppers.push(watch(() => store.isConvectionMode, (isConvection) => {
    if (isConvection) layerToolbarStore.clearActiveLayer()
    else mapControlStore.resetRegion()
    syncConvectionMapInset()
}))

// 页面被 keep-alive 缓存后重新激活：DOM 重新插入文档，容器尺寸需要重新计算，
// 否则地图会停留在旧尺寸上出现空白或错位。
onActivated(() => {
    void nextTick(() => {
        updateMapSize();
        trackAnimationFrame(() => updateMapSize());
    });
});

// 组件卸载时清理地图实例，防止内存泄漏
onUnmounted(() => {
    mapWatchStoppers.forEach((stop) => stop())
    mapWatchStoppers.length = 0
    resizeObserver?.disconnect();
    resizeObserver = null;
    pendingTimeouts.forEach((id) => window.clearTimeout(id))
    pendingTimeouts.clear()
    pendingAnimationFrames.forEach((id) => window.cancelAnimationFrame(id))
    pendingAnimationFrames.clear()
    if (regionMaskAnimation) {
        cancelAnimationFrame(regionMaskAnimation)
        pendingAnimationFrames.delete(regionMaskAnimation)
        regionMaskAnimation = 0
    }
    if (stationRefreshTimer !== null) {
        window.clearTimeout(stationRefreshTimer)
        stationRefreshTimer = null
    }
    const warningMap = getOpenLayersMap() as any
    warningMap?.un?.('moveend', handleHomeWarningMapMove)
    warningRenderSerial += 1
    homeWarningSource?.clear(true)
    homeWarningSource = null
    homeWarningLayer = null
    warningCountyCenters.clear()
    warningImageCache.clear()
    layerToolbarStore.clearActiveLayer();
    layerToolbarStore.setMap(null);
    mapControlStore.removeAllControlLayers();
    mapControlStore.setMap(null);
    if (zjqxMap) {
        zjqxMap.remove();
        zjqxMap = null;
    }
});
</script>

<style>
.zjqx-base-tile-layer {
    filter: grayscale(100%) sepia(30%) invert(100%) saturate(270%);
    /* filter: grayscale(150%) contrast(10%) brightness(170%) sepia(.1) invert(.85) saturate(200%) !important; */
    /* filter: grayscale(150%) sepia(8%) invert(90%) saturate(100%) !important; */
    /* filter: brightness(0.2) contrast(1.28) saturate(0.42) hue-rotate(200deg) grayscale(0.42) !important; */
}

#map .ol-overlaycontainer,
#map .ol-overlaycontainer-stopevent {
    pointer-events: none;
    z-index: 700;
}

.map-control-station-name,
.map-control-station-value,
.map-control-county-name,
.map-control-town-name {
    position: relative;
    z-index: 710;
    display: inline-block;
    width: max-content !important;
    height: auto !important;
    pointer-events: none;
    user-select: none;
    white-space: nowrap;
    line-height: 1.2;
    text-shadow: 0 1px 5px rgba(0, 0, 0, 0.75), 0 0 6px rgba(0, 0, 0, 0.45);
    transform: translateZ(0);
}

.map-control-station-name {
    z-index: 723;
    color: #e9fbff;
    font-size: 14px;
    font-weight: 500;
}

.map-control-station-value {
    z-index: 724;
    color: #ffbb00;
    font-size: 14px;
    font-weight: 700;
}

.map-control-county-name {
    z-index: 718;
    color: #f7fbff;
    font-size: 14px;
    font-weight: 700;
    text-align: center;
    letter-spacing: 0.08em;
}

.map-control-town-name {
    z-index: 716;
    color: rgba(224, 247, 255, 0.88);
    font-size: 10px;
    font-weight: 500;
    text-align: center;
    letter-spacing: 0.03em;
}
</style>

<style lang="less" scoped>
.map-container {
    width: 100%;
    height: 100%;
  #map {
      width: 100%;
      height: 100%;
  }
}


</style>
