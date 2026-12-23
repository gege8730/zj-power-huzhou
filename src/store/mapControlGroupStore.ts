import { computed, ref, shallowRef, watch } from "vue";
import { defineStore } from "pinia";
import { ElMessage } from "element-plus";
import dayjs from "dayjs";
import OlMap from "ol/Map.js";
import Feature from "ol/Feature.js";
import VectorLayer from "ol/layer/Vector.js";
import VectorSource from "ol/source/Vector.js";
import GeoJSON from "ol/format/GeoJSON.js";
import Point from "ol/geom/Point.js";
import Style from "ol/style/Style.js";
import CircleStyle from "ol/style/Circle.js";
import Fill from "ol/style/Fill.js";
import Stroke from "ol/style/Stroke.js";
import Overlay from "ol/Overlay.js";
import { fromLonLat } from "ol/proj.js";
import { getDataFile, getTimeList } from "@/api/weather";
import { getThunderEleByTime, getThunderPtimeList } from "@/api/convection";
import type { ThunderEleItem } from "@/api/convection";
import Icon from "ol/style/Icon.js";
import { unByKey } from "ol/Observable.js";
import groundPositiveUrl from "@/assets/svg/ground-positive.svg";
import groundNegativeUrl from "@/assets/svg/ground-negative.svg";
import cloudPositiveUrl from "@/assets/svg/cloud-positive.svg";
import cloudNegativeUrl from "@/assets/svg/cloud-negative.svg";
import { getLightningTooltipHtml } from "@/utils/lightningTooltip";
import {
  REPRESENTATIVE_STATIONS,
  REPRESENTATIVE_STATION_IDS,
  REPRESENTATIVE_STATION_NAMES,
} from "@/constants/representativeStations";
import { useMapStore } from "./mapStore";
import type { LayerGroup as DashboardLayerGroup } from "@/types/dashboard";

/** 高频 pointermove 合并：同一动画帧内只保留最后一次坐标做一次命中测试 */
const scheduleHitTest = (() => {
  let frame = 0;
  let pending: (() => void) | null = null;
  const flush = () => {
    frame = 0;
    const task = pending;
    pending = null;
    task?.();
  };
  return (task: () => void) => {
    pending = task;
    if (!frame) frame = requestAnimationFrame(flush);
  };
})();

/** 控件分组标识 */
export type MapControlGroupKey =
  | "autoStation"
  | "fill"
  | "map"
  | "lightning"
  | "region";

/** 雷电类别：地闪 / 云闪 */
export type LightningFlashKind = "ground" | "cloud";

/** 雷电极性：正值高亮「+」图标、负值高亮「−」图标，空串表示暂无可高亮的极性 */
export type LightningPolarity = "" | "positive" | "negative";

/** 控件子项标识 */
export type MapControlItemKey =
  | "stationName"
  | "stationValue"
  | "fillValue"
  | "countyBoundary"
  | "countyName"
  | "townBoundary"
  | "townName"
  | "mapClip"
  | "lightningGround"
  | "lightningCloud"
  | "regionHuzhou"
  | "regionChangxing"
  | "regionAnji"
  | "regionWuxing"
  | "regionNanxun"
  | "regionDeqing";

/** 自动站接口返回数据 */
export interface AutoStationItem {
  city?: string;
  cnty?: string;
  stationName?: string;
  stationId?: string | number;
  longitude?: number;
  latitude?: number;
  value?: number | string;
  srcValue?: string;
  [key: string]: any;
}

/** 时间轴单项 */
export interface ControlTimelineItem {
  dateTime: string;
  filePath: string;
}

interface MapControlItemState {
  key: MapControlItemKey;
  name: string;
  checked: boolean;
}

interface MapControlGroupState {
  key: MapControlGroupKey;
  title: string;
  switchable: boolean;
  enabled: boolean;
  /** 子项渲染方式：复选（默认）/ 单选（地区选择） */
  kind?: "checkbox" | "radio";
  /** 非开关型分组的折叠状态 */
  collapsed: boolean;
  items: MapControlItemState[];
}

interface OpenLayersMapLike {
  addLayer?: (layer: any) => unknown;
  removeLayer?: (layer: any) => unknown;
  getLayers?: () => { getArray: () => any[] };
  getRawMap?: () => OlMap;
  getOpenLayersMap?: () => OlMap;
  map?: OpenLayersMapLike;
  _map?: OpenLayersMapLike;
}

type ControlVectorLayer = VectorLayer<VectorSource<Feature>>;
type ControlTextLayer = Overlay[];

type AnyControlLayer = ControlVectorLayer | ControlTextLayer | null;

const DEFAULT_CONTROL_GROUPS: MapControlGroupState[] = [
  {
    key: "autoStation",
    title: "自动站",
    switchable: true,
    enabled: true,
    kind: "checkbox",
    collapsed: false,
    items: [
      { key: "stationName", name: "站名", checked: true },
      { key: "stationValue", name: "数值", checked: true },
    ],
  },
  {
    key: "region",
    title: "地区选择",
    switchable: false,
    enabled: true,
    kind: "radio",
    collapsed: false,
    items: [
      { key: "regionHuzhou", name: "湖州", checked: true },
      { key: "regionChangxing", name: "长兴", checked: false },
      { key: "regionAnji", name: "安吉", checked: false },
      { key: "regionWuxing", name: "吴兴", checked: false },
      { key: "regionNanxun", name: "南浔", checked: false },
      { key: "regionDeqing", name: "德清", checked: false },
    ],
  },
  {
    key: "map",
    title: "地图",
    switchable: false,
    enabled: true,
    kind: "checkbox",
    collapsed: false,
    items: [
      { key: "countyBoundary", name: "区(县)界", checked: true },
      { key: "countyName", name: "区(县)名", checked: false },
      { key: "townBoundary", name: "乡镇界", checked: false },
      { key: "townName", name: "乡镇名", checked: false },
      { key: "mapClip", name: "地图裁边", checked: true },
    ],
  },
  {
    key: "fill",
    title: "填色",
    switchable: true,
    enabled: true,
    kind: "checkbox",
    collapsed: false,
    items: [{ key: "fillValue", name: "数值", checked: true }],
  },
  {
    key: "lightning",
    title: "雷电",
    switchable: false,
    enabled: true,
    kind: "checkbox",
    collapsed: false,
    items: [
      { key: "lightningGround", name: "地闪", checked: false },
      { key: "lightningCloud", name: "云闪", checked: false },
    ],
  },
];

/**
 * 地区选择下钻配置：区县 key → 县区面数据 adcode 的前 6 位。
 * 南太湖新区在县区面数据里独立成块（330509900），展示吴兴时并入吴兴。
 */
const REGION_DRILLDOWN_CODES: Record<string, string[]> = {
  regionHuzhou: [],
  regionChangxing: ["330522"],
  regionAnji: ["330523"],
  regionWuxing: ["330502", "330509"],
  regionNanxun: ["330503"],
  regionDeqing: ["330521"],
};

const COUNTY_BOUNDARY_URL = `${import.meta.env.VITE_APP_BASE_URL}/sample/country_bounder.geojson`;
const COUNTY_AREA_URL = `${import.meta.env.VITE_APP_BASE_URL}/sample/huz_county.geojson`;
const COUNTY_LONLAT_URL = `${import.meta.env.VITE_APP_BASE_URL}/sample/lonlat.json`;
const TOWN_BOUNDARY_URL = `${import.meta.env.VITE_APP_BASE_URL}/sample/town_bounder.geojson`;

const MAP_FONT_FAMILY = 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
const geoJsonFormat = new GeoJSON();

const stationPointStyle = new Style({
  image: new CircleStyle({
    radius: 3.5,
    fill: new Fill({ color: "#23e0ff" }),
    stroke: new Stroke({ color: "#ffffff", width: 1 }),
  }),
});

const COUNTY_BOUNDARY_STYLE = new Style({
  stroke: new Stroke({ color: "#76d8ff", width: 1.6, lineDash: [4, 4] }),
});

const TOWN_BOUNDARY_STYLE = new Style({
  stroke: new Stroke({ color: "#59c8ff", width: 0.65 }),
});

/** 雷电查询使用的行政编码：市级编码（末两位 00）会漏掉跨市记录，固定用全省编码 */
const LIGHTNING_ADMIN_CODE = "330000";

/**
 * 雷电时次回捞窗口（小时）：接口只返回有雷电记录的时次，
 * 窗口外的记录（淡季常见）不再参与渲染，地图留空即可。
 */
const LIGHTNING_LOOKBACK_HOURS = 24;

/** 时次列表请求条数上限：24 小时内可能是 10 分钟级时次（144 条），留足余量避免被服务端截断 */
const LIGHTNING_TIME_FETCH_LIMIT = 500;

/** 正 / 负闪在四类图标里的配色，与页面左侧「雷电」选择器保持一致 */
const LIGHTNING_ICON_URLS: Record<string, string> = {
  "ground-positive": groundPositiveUrl,
  "ground-negative": groundNegativeUrl,
  "cloud-positive": cloudPositiveUrl,
  "cloud-negative": cloudNegativeUrl,
};

/** 雷电落点样式缓存：按 类型-极性 复用，避免每次渲染都新建 Style */
const lightningStyleCache = new Map<string, Style>();

function getLightningPointStyle(kind: string, polarity: string) {
  // 雷电流强度缺测或为 0 时按正闪显示，保证落点不会因为没有极性而消失
  const styleKey = `${kind}-${polarity === "negative" ? "negative" : "positive"}`;
  const cached = lightningStyleCache.get(styleKey);
  if (cached) return cached;

  const style = new Style({
    image: new Icon({
      src: LIGHTNING_ICON_URLS[styleKey],
      scale: 0.55,
      anchor: [0.5, 0.5],
    }),
  });
  lightningStyleCache.set(styleKey, style);
  return style;
}

export const useMapControlGroupStore = defineStore("mapControlGroup", () => {
  /** 控件状态 */
  const groups = ref<MapControlGroupState[]>(
    cloneGroups(DEFAULT_CONTROL_GROUPS),
  );

  /** 是否已用页面传入的 mock 配置初始化，避免每次渲染重置用户操作 */
  const initializedByProps = ref(false);

  /** 当前地图实例，兼容 ZJQXOpenLayersMap 包装对象和 ol/Map */
  const mapInstance = shallowRef<OpenLayersMapLike | null>(null);

  /** 自动站时间轴 */
  const stationTimeline = ref<ControlTimelineItem[]>([]);

  /** 自动站数据 */
  const stationData = ref<AutoStationItem[]>([]);

  /** 自动站加载状态 */
  const stationLoading = ref(false);

  /** 自动站时间轴请求缓存 key */
  const stationTimelineKey = ref("");

  /** 自动站文件内容缓存 */
  const stationDataCache = ref<Record<string, AutoStationItem[]>>({});

  /** 县界数据 */
  const countyBoundaryData = shallowRef<any | null>(null);

  /** 县名坐标数据 */
  const countyLonlatData = shallowRef<Record<string, [number, number]> | null>(
    null,
  );

  /** 乡镇界数据 */
  const townBoundaryData = shallowRef<any | null>(null);

  /** 县区面数据：地区选择下钻时用于裁剪、遮罩和视角定位 */
  const countyAreaData = shallowRef<any | null>(null);

  /** 地图资源加载状态 */
  const countyLoading = ref(false);

  /** 县区面数据加载状态 */
  const countyAreaLoading = ref(false);

  /** 乡镇资源加载状态 */
  const townLoading = ref(false);

  let stationPointLayer: ControlVectorLayer | null = null;
  let stationNameLayer: ControlTextLayer | null = null;
  let stationValueLayer: ControlTextLayer | null = null;
  let countyBoundaryLayer: ControlVectorLayer | null = null;
  let countyNameLayer: ControlTextLayer | null = null;
  let townBoundaryLayer: ControlVectorLayer | null = null;
  let townNameLayer: ControlTextLayer | null = null;
  let lightningLayer: ControlVectorLayer | null = null;
  let lightningTooltipOverlay: Overlay | null = null;
  let lightningPointerMoveKey: any = null;

  /** 雷电落点渲染令牌，避免快速勾选/取消时旧请求覆盖新状态 */
  let lightningRenderToken = 0;

  /** 最近一次成功的雷电查询时次（yyyyMMddHHmmss），用于标题与空数据提示 */
  const lightningPtime = ref("");

  /** 雷电落点加载状态 */
  const lightningLoading = ref(false);

  const autoStationDisabled = computed(() => useMapStore().isForecastMode || useMapStore().isConvectionMode);
  const autoStationEnabled = computed(
    () =>
      !autoStationDisabled.value && (getGroup("autoStation")?.enabled ?? true),
  );
  const stationNameVisible = computed(
    () => getItem("stationName")?.checked ?? true,
  );
  const stationValueVisible = computed(
    () => getItem("stationValue")?.checked ?? true,
  );
  /** 强对流的要素/概率/确定性预报不提供填色开关，且默认不显示数值 */
  const fillControlHidden = computed(() => useMapStore().isConvectionImageProduct);
  const gridFillEnabled = computed(
    () => fillControlHidden.value || (getGroup("fill")?.enabled ?? true),
  );
  const gridValueVisible = computed(
    () =>
      !fillControlHidden.value &&
      gridFillEnabled.value &&
      (getItem("fillValue")?.checked ?? true),
  );
  /** 强对流风险栏（综合/暴雨/大风）与雷达实况都没有格点数值可标，勾了也不会有变化 */
  const fillValueUnavailable = computed(
    () => useMapStore().isConvectionRiskFactor || useMapStore().isConvectionRadarLive,
  );
  const countyBoundaryVisible = computed(
    () => getItem("countyBoundary")?.checked ?? true,
  );
  const countyNameVisible = computed(
    () => getItem("countyName")?.checked ?? false,
  );
  const townBoundaryVisible = computed(
    () => getItem("townBoundary")?.checked ?? false,
  );

  // 强对流页面默认打开乡镇界线；离开时只回退「自动打开」的那一次，
  // 不覆盖用户在首页自己的勾选
  let townBoundaryAutoEnabled = false;
  watch(
    () => useMapStore().isConvectionMode,
    (isConvection) => {
      const item = getItem("townBoundary");
      if (!item) return;
      if (isConvection) {
        if (item.checked) return;
        item.checked = true;
        townBoundaryAutoEnabled = true;
        void loadTownResources();
        return;
      }
      if (!townBoundaryAutoEnabled) return;
      townBoundaryAutoEnabled = false;
      item.checked = false;
      refreshTownLayerVisible();
    },
    { immediate: true },
  );
  const townNameVisible = computed(() => getItem("townName")?.checked ?? false);
  const mapClipEnabled = computed(() => getItem("mapClip")?.checked ?? true);

  /** 雷电极性实况：接口返回正值点亮「+」图标、负值点亮「−」图标，空串表示暂无高亮 */
  const lightningPolarity = ref<Record<LightningFlashKind, LightningPolarity>>({
    ground: "",
    cloud: "",
  });

  /** 地闪 / 云闪 是否勾选，供雷电接口按需取数 */
  const lightningGroundVisible = computed(
    () => getItem("lightningGround")?.checked ?? false,
  );
  const lightningCloudVisible = computed(
    () => getItem("lightningCloud")?.checked ?? false,
  );

  /** 回填雷电极性，驱雷电选择器里「+ / −」图标的高亮 */
  function setLightningPolarity(
    kind: LightningFlashKind,
    polarity: LightningPolarity,
  ) {
    if (lightningPolarity.value[kind] === polarity) return;
    lightningPolarity.value = { ...lightningPolarity.value, [kind]: polarity };
  }

  /** 地区选择在首页与强对流都展示；雷电仅强对流；自动站仅首页；填色按产品显隐 */
  const visibleGroups = computed(() => {
    const mapStore = useMapStore();
    return groups.value.filter((group) => {
      if (group.key === "autoStation") return !mapStore.isConvectionMode;
      if (group.key === "region") return true;
      if (group.key === "lightning") return mapStore.isConvectionMode;
      // 雷电实况没有格点数据，填色开关无对应图层，直接隐藏
      if (group.key === "fill")
        return !fillControlHidden.value && !mapStore.isConvectionLightningLive;
      return true;
    });
  });

  /** 当前选中的地区（仅强对流专题使用） */
  const selectedRegion = computed(() => {
    const group = getGroup("region");
    return group?.items.find((item) => item.checked)?.name ?? "";
  });

  /** 当前选中的地区 key */
  const selectedRegionKey = computed<MapControlItemKey>(
    () =>
      (getGroup("region")?.items.find((item) => item.checked)?.key ??
        "regionHuzhou") as MapControlItemKey,
  );

  /** 是否已下钻到某个区县 */
  const isRegionDrilldown = computed(
    () => (REGION_DRILLDOWN_CODES[selectedRegionKey.value]?.length ?? 0) > 0,
  );

  /** 下钻区县对应的县区面数据，展示整个湖州时为 null */
  const selectedRegionBoundary = computed(() => {
    const codes = REGION_DRILLDOWN_CODES[selectedRegionKey.value] ?? [];
    const features = countyAreaData.value?.features;
    if (!codes.length || !Array.isArray(features)) return null;

    const matched = features.filter((feature: any) => {
      const code = String(
        feature?.properties?.adcode ?? feature?.properties?.GNID ?? "",
      ).slice(0, 6);
      return codes.includes(code);
    });

    return matched.length
      ? { type: "FeatureCollection", features: matched }
      : null;
  });

  /** 下钻时区县名、乡镇名等文字标注只保留落在当前区县内的 */
  function isPointInSelectedRegion(lng: number, lat: number) {
    const boundary = selectedRegionBoundary.value;
    if (!boundary) return true;
    return boundary.features.some((feature: any) =>
      geometryContainsPoint(feature?.geometry, lng, lat),
    );
  }

  /** 切换地区后重建文字标注，避免邻区名称浮在遮罩上 */
  watch(selectedRegionBoundary, () => {
    if (countyBoundaryData.value) renderCountyLayers();
    if (townBoundaryData.value) renderTownLayers();
  });

  /** 用页面原有 layerGroups 初始化控件文案和默认勾选状态 */
  function initFromGroups(sourceGroups: DashboardLayerGroup[] = []) {
    if (
      initializedByProps.value ||
      !Array.isArray(sourceGroups) ||
      !sourceGroups.length
    )
      return;

    groups.value = DEFAULT_CONTROL_GROUPS.map((defaultGroup) => {
      const sourceGroup = sourceGroups.find(
        (item) =>
          normalizeName(item.title) === normalizeName(defaultGroup.title),
      );
      if (!sourceGroup) return cloneGroup(defaultGroup);

      return {
        ...cloneGroup(defaultGroup),
        title: sourceGroup.title,
        switchable: sourceGroup.switchable,
        enabled: sourceGroup.enabled,
        items: defaultGroup.items.map((defaultItem) => {
          const sourceItem = sourceGroup.items.find(
            (item) =>
              normalizeName(item.name) === normalizeName(defaultItem.name),
          );
          return sourceItem
            ? {
                ...defaultItem,
                name: sourceItem.name,
                checked: sourceItem.checked,
              }
            : { ...defaultItem };
        }),
      };
    });

    // 强对流页面默认勾选乡镇界线（源 layerGroups 里是未勾选，这里按场景补上）
    if (useMapStore().isConvectionMode) {
      const townItem = getItem("townBoundary");
      if (townItem && !townItem.checked) {
        townItem.checked = true;
        townBoundaryAutoEnabled = true;
      }
    }

    initializedByProps.value = true;
    refreshStationLayerVisible();
    refreshCountyLayerVisible();
    refreshTownLayerVisible();

    if (autoStationEnabled.value) loadStationDataByCurrentTime();
    if (countyBoundaryVisible.value || countyNameVisible.value)
      loadCountyResources();
    if (townBoundaryVisible.value || townNameVisible.value) loadTownResources();
  }

  function setMap(map: OpenLayersMapLike | null) {
    if (!map) {
      removeAllControlLayers();
      mapInstance.value = null;
      return;
    }

    mapInstance.value = map;
    refreshStationLayerVisible();
    refreshCountyLayerVisible();
    refreshTownLayerVisible();

    if (countyBoundaryVisible.value || countyNameVisible.value) {
      loadCountyResources();
    }
    if (townBoundaryVisible.value || townNameVisible.value) {
      loadTownResources();
    }
    if (isLightningChecked.value) {
      void renderLightningLayer();
    }
    if (autoStationEnabled.value) {
      loadStationDataByCurrentTime();
    }
  }

  function toggleGroup(key: MapControlGroupKey) {
    const group = getGroup(key);
    if (!group || !group.switchable || isGroupDisabled(key)) return;

    group.enabled = !group.enabled;

    if (key === "autoStation") {
      refreshStationLayerVisible();
      if (group.enabled) loadStationDataByCurrentTime();
      return;
    }
  }

  /** 非开关型分组（地图 / 地区选择）的折叠切换 */
  function toggleGroupCollapse(key: MapControlGroupKey) {
    const group = getGroup(key);
    if (!group || group.switchable) return;
    group.collapsed = !group.collapsed;
  }

  /** 折叠入口：地图组只在强对流专题下提供，避免影响首页原有布局 */
  function isGroupCollapsible(key: MapControlGroupKey) {
    const group = getGroup(key);
    if (!group || group.switchable) return false;
    if (key === "region") return true;
    return useMapStore().isConvectionMode;
  }

  /** 地区选择：单选；选中区县时同步加载下钻所需的县区面数据 */
  function selectRegionItem(key: MapControlItemKey) {
    const group = getGroup("region");
    if (!group) return;

    const target = group.items.find((item) => item.key === key);
    if (!target || target.checked) return;

    group.items.forEach((item) => {
      item.checked = item.key === key;
    });

    if ((REGION_DRILLDOWN_CODES[key]?.length ?? 0) > 0) {
      void loadCountyAreaResources();
    }
  }

  /** 回到整个湖州 */
  function resetRegion() {
    selectRegionItem("regionHuzhou");
  }

  function toggleItem(key: MapControlItemKey) {
    const item = getItem(key);
    const group = getGroupByItemKey(key);
    if (
      !item ||
      (group && (!isGroupEnabled(group.key) || isGroupDisabled(group.key))) ||
      isItemDisabled(key)
    )
      return;

    item.checked = !item.checked;

    if (key === "stationName" || key === "stationValue") {
      refreshStationLayerVisible();
      if (autoStationEnabled.value && !stationPointLayer)
        loadStationDataByCurrentTime();
      return;
    }

    if (key === "countyBoundary" || key === "countyName") {
      if (item.checked) {
        loadCountyResources();
      } else {
        refreshCountyLayerVisible();
      }
      return;
    }

    if (key === "townBoundary" || key === "townName") {
      if (item.checked) {
        loadTownResources();
      } else {
        refreshTownLayerVisible();
      }
      return;
    }

    // 雷电：勾选状态变化后按当前时次重建落点（雷电实况页跟随时间轴，其余场景取最新时次）
    if (key === "lightningGround" || key === "lightningCloud") {
      if (!item.checked) {
        setLightningPolarity(
          key === "lightningGround" ? "ground" : "cloud",
          "",
        );
      }
      const mapStore = useMapStore();
      void renderLightningLayer(
        mapStore.isConvectionLightningLive
          ? mapStore.timeline.currentLabel.filePath
          : undefined,
      );
    }
  }

  /** 获取自动站时间轴，ncType 固定为 DATAHOUSE，ele 使用自动站专用配置 */
  async function loadStationTimeline() {
    const mapStore = useMapStore();
    const params = mapStore.stationTimelineParams;

    if (!params.ele) {
      stationTimeline.value = [];
      stationTimelineKey.value = "";
      stationData.value = [];
      renderStationLayers([]);
      return [];
    }

    const cacheKey = `${params.ncType}_${params.ele}_${params.startTime}_${params.endTime}`;
    if (stationTimelineKey.value === cacheKey && stationTimeline.value.length)
      return stationTimeline.value;

    const response = await getTimeList(params);
    stationTimeline.value = Array.isArray(response.DS) ? response.DS : [];
    stationTimelineKey.value = cacheKey;
    return stationTimeline.value;
  }

  /** 根据底部时间轴当前时次加载自动站文件内容 */
  async function loadStationDataByCurrentTime() {
    if (!autoStationEnabled.value) return;

    const mapStore = useMapStore();
    const currentTime = mapStore.timeline.currentLabel;
    const stationParams = mapStore.stationTimelineParams;
    if (!currentTime?.dateTime && !currentTime?.filePath) return;

    if (!stationParams.ele) {
      stationData.value = [];
      renderStationLayers([]);
      return;
    }

    stationLoading.value = true;
    try {
      const timeline = await loadStationTimeline();
      if (!timeline.length) {
        stationData.value = [];
        renderStationLayers([]);
        return;
      }

      const stationTimeItem = matchStationTimelineItem(timeline, currentTime);
      const filePath = stationTimeItem?.filePath;

      if (!filePath) {
        stationData.value = [];
        renderStationLayers([]);
        return;
      }

      const cacheKey = `${stationParams.ele}_${filePath}`;
      if (stationDataCache.value[cacheKey]) {
        stationData.value = stationDataCache.value[cacheKey];
        renderStationLayers(stationData.value);
        return;
      }

      const response = await getDataFile({ filePath, region: "330500" });
      const list = Array.isArray(response.DS) ? response.DS : [];
      const stationList = normalizeStationListForCurrentFactor(
        pickStationList(ensureRepresentativeStations(list)),
        mapStore.currentFactorType,
      );

      stationDataCache.value[cacheKey] = stationList;
      stationData.value = stationList;
      renderStationLayers(stationList);
    } catch (error) {
      console.error("自动站数据加载失败:", error);
      stationData.value = [];
      renderStationLayers([]);
      ElMessage.error("自动站数据加载失败");
    } finally {
      stationLoading.value = false;
    }
  }

  /** 加载县界与县名坐标资源 */
  async function loadCountyResources() {
    if (!getOpenLayersMap() || countyLoading.value) return;
    if (countyBoundaryData.value && countyLonlatData.value) {
      renderCountyLayers();
      return;
    }

    countyLoading.value = true;
    try {
      const [boundary, lonlat] = await Promise.all([
        fetch(COUNTY_BOUNDARY_URL).then((res) => {
          if (!res.ok)
            throw new Error(
              `Failed to load ${COUNTY_BOUNDARY_URL}: ${res.status}`,
            );
          return res.json();
        }),
        fetch(COUNTY_LONLAT_URL).then((res) => {
          if (!res.ok)
            throw new Error(
              `Failed to load ${COUNTY_LONLAT_URL}: ${res.status}`,
            );
          return res.json();
        }),
      ]);

      countyBoundaryData.value = boundary;
      countyLonlatData.value = lonlat;
      renderCountyLayers();
    } catch (error) {
      console.error("县界资源加载失败:", error);
      ElMessage.error("县界资源加载失败");
    } finally {
      countyLoading.value = false;
    }
  }

  /** 加载下钻用的县区面数据 */
  async function loadCountyAreaResources() {
    if (countyAreaData.value || countyAreaLoading.value) return countyAreaData.value;

    countyAreaLoading.value = true;
    try {
      const response = await fetch(COUNTY_AREA_URL);
      if (!response.ok) {
        throw new Error(`Failed to load ${COUNTY_AREA_URL}: ${response.status}`);
      }
      countyAreaData.value = await response.json();
    } catch (error) {
      console.error("县区面数据加载失败:", error);
      ElMessage.error("县区面数据加载失败");
    } finally {
      countyAreaLoading.value = false;
    }

    return countyAreaData.value;
  }

  /** 加载乡镇界资源 */
  async function loadTownResources() {
    if (!getOpenLayersMap() || townLoading.value) return;
    if (townBoundaryData.value) {
      renderTownLayers();
      return;
    }

    townLoading.value = true;
    try {
      const boundary = await fetch(TOWN_BOUNDARY_URL).then((res) => {
        if (!res.ok)
          throw new Error(`Failed to load ${TOWN_BOUNDARY_URL}: ${res.status}`);
        return res.json();
      });

      townBoundaryData.value = boundary;
      renderTownLayers();
    } catch (error) {
      console.error("乡镇界资源加载失败:", error);
      ElMessage.error("乡镇界资源加载失败");
    } finally {
      townLoading.value = false;
    }
  }

  function renderStationLayers(list: AutoStationItem[]) {
    const map = getOpenLayersMap();
    if (!map) return;

    removeStationLayers();

    const pointFeatures: Feature[] = [];
    const nameOverlays: Overlay[] = [];
    const valueOverlays: Overlay[] = [];
    const projection = map.getView().getProjection();

    list.forEach((station) => {
      const latlng = getStationLatLng(station);
      if (!latlng) return;

      const [lat, lng] = latlng;
      const coordinate = fromLonLat([lng, lat], projection);
      const geometry = new Point(coordinate);

      pointFeatures.push(new Feature({ geometry }));

      if (station.stationName) {
        nameOverlays.push(
          createTextOverlay(
            coordinate,
            "map-control-station-name",
            getStationDisplayName(station),
            [8, -8],
            "center-left",
          ),
        );
      }
      valueOverlays.push(
        createTextOverlay(
          coordinate,
          "map-control-station-value",
          formatStationValue(station),
          [8, 10],
          "center-left",
        ),
      );
    });

    stationPointLayer = createVectorLayer(
      pointFeatures,
      stationPointStyle,
      510,
    );
    stationNameLayer = nameOverlays;
    stationValueLayer = valueOverlays;

    refreshStationLayerVisible();
  }

  function renderCountyLayers() {
    const map = getOpenLayersMap();
    const boundary = countyBoundaryData.value;
    const lonlat = countyLonlatData.value;
    if (!map || !boundary) return;

    removeCountyLayers();

    const boundaryFeatures = geoJsonFormat.readFeatures(boundary, {
      dataProjection: "EPSG:4326",
      featureProjection: map.getView().getProjection(),
    }) as Feature[];
    countyBoundaryLayer = createVectorLayer(
      boundaryFeatures,
      COUNTY_BOUNDARY_STYLE,
      460,
    );

    const nameOverlays: Overlay[] = [];
    const projection = map.getView().getProjection();
    if (lonlat && Array.isArray(boundary.features)) {
      boundary.features.forEach((feature: any) => {
        const properties = feature?.properties || {};
        const name = properties.NAME || properties.COUNTY || "";
        const code = resolveLonlatCode(properties, lonlat);
        const point = code ? lonlat[code] : null;
        if (!name || !point) return;
        if (!isPointInSelectedRegion(point[0], point[1])) return;

        nameOverlays.push(
          createTextOverlay(
            fromLonLat([point[0], point[1]], projection),
            "map-control-county-name",
            String(name),
            [0, 0],
            "center-center",
          ),
        );
      });
    }
    countyNameLayer = nameOverlays;

    refreshCountyLayerVisible();
  }

  function renderTownLayers() {
    const map = getOpenLayersMap();
    const boundary = townBoundaryData.value;
    if (!map || !boundary) return;

    removeTownLayers();

    const boundaryFeatures = geoJsonFormat.readFeatures(boundary, {
      dataProjection: "EPSG:4326",
      featureProjection: map.getView().getProjection(),
    }) as Feature[];
    townBoundaryLayer = createVectorLayer(
      boundaryFeatures,
      TOWN_BOUNDARY_STYLE,
      450,
    );

    const nameOverlays: Overlay[] = [];
    const projection = map.getView().getProjection();
    if (Array.isArray(boundary.features)) {
      boundary.features.forEach((feature: any) => {
        const properties = feature?.properties || {};
        const name = properties.NAME || properties.TOWN || "";
        const center = getFeatureCenter(feature);
        if (!name || !center) return;
        const [lat, lng] = center;
        if (!isPointInSelectedRegion(lng, lat)) return;

        nameOverlays.push(
          createTextOverlay(
            fromLonLat([lng, lat], projection),
            "map-control-town-name",
            String(name),
            [0, 0],
            "center-center",
          ),
        );
      });
    }
    townNameLayer = nameOverlays;

    refreshTownLayerVisible();
  }

  function refreshStationLayerVisible() {
    toggleOpenLayersLayer(stationPointLayer, autoStationEnabled.value);
    toggleOpenLayersLayer(
      stationNameLayer,
      autoStationEnabled.value && stationNameVisible.value,
    );
    toggleOpenLayersLayer(
      stationValueLayer,
      autoStationEnabled.value && stationValueVisible.value,
    );
  }

  function refreshCountyLayerVisible() {
    toggleOpenLayersLayer(countyBoundaryLayer, countyBoundaryVisible.value);
    toggleOpenLayersLayer(countyNameLayer, countyNameVisible.value);
  }

  function refreshTownLayerVisible() {
    toggleOpenLayersLayer(townBoundaryLayer, townBoundaryVisible.value);
    toggleOpenLayersLayer(townNameLayer, townNameVisible.value);
  }

  // ==================== 雷电（地闪 / 云闪） ====================

  /** 是否勾选了任意一类雷电 */
  const isLightningChecked = computed(
    () => lightningGroundVisible.value || lightningCloudVisible.value,
  );

  /** 落点缓存：时间轴回放时同一时次不重复请求 */
  const lightningRecordCache = new Map<string, ThunderEleItem[]>();

  /** 进行中的取数：时间轴与地区联动可能同时触发同一时次，共用同一个请求 */
  const lightningRecordRequesting = new Map<
    string,
    Promise<ThunderEleItem[] | null>
  >();

  /** 已渲染的「时次 + 类别 + 地区」组合，联动触发时避免重复重建图层 */
  let lightningRenderKey = "";

  /**
   * 拉取指定时次的落点；未指定时次时退化为「最近 24 小时内最新的有记录时次」。
   * 时间轴回放会显式传 ptime，避免每帧都额外查一次时次列表。
   */
  async function fetchLightningRecords(
    ptime?: string,
  ): Promise<ThunderEleItem[] | null> {
    try {
      let targetPtime = ptime || "";
      if (!targetPtime) {
        // 与时间轴一致：按整点对齐，避免分钟级的 endTime 把当前整点那一帧切掉
        const end = dayjs().minute(0).second(0).millisecond(0);
        const endTime = end.format("YYYYMMDDHHmmss");
        const startTime = end
          .subtract(LIGHTNING_LOOKBACK_HOURS, "hour")
          .format("YYYYMMDDHHmmss");
        const timeResponse = await getThunderPtimeList({
          startTime,
          endTime,
          dataFormat: "json",
          limitCnt: LIGHTNING_TIME_FETCH_LIMIT,
        });
        // 接口按倒序返回且可能有重复：去重后裁到窗口内，取最新的一个时次
        const ptimes = Array.from(
          new Set(
            (Array.isArray(timeResponse.DS) ? timeResponse.DS : [])
              .map((item) => String(item ?? "").trim())
              .filter((item) => /^\d{14}$/.test(item)),
          ),
        )
          .filter((item) => item >= startTime && item <= endTime)
          .sort();

        // 24 小时内没有雷电记录属于正常情况（淡季），地图留空即可
        if (!ptimes.length) {
          lightningPtime.value = "";
          return [];
        }
        targetPtime = ptimes[ptimes.length - 1];
      }

      const cached = lightningRecordCache.get(targetPtime);
      if (cached) {
        lightningPtime.value = targetPtime;
        return cached;
      }

      const pending = lightningRecordRequesting.get(targetPtime);
      if (pending) return pending;

      const request = (async () => {
        try {
          const recordResponse = await getThunderEleByTime({
            ptime: targetPtime,
            adminCode: LIGHTNING_ADMIN_CODE,
            dataFormat: "json",
          });
          const list = Array.isArray(recordResponse.DS) ? recordResponse.DS : [];
          lightningRecordCache.set(targetPtime, list);
          lightningPtime.value = targetPtime;
          return list;
        } finally {
          lightningRecordRequesting.delete(targetPtime);
        }
      })();

      lightningRecordRequesting.set(targetPtime, request);
      return await request;
    } catch (error) {
      console.error("雷电数据加载失败:", error);
      lightningPtime.value = "";
      return null;
    }
  }

  /** 按勾选状态把落点转成要素：正负闪由 Lit_Current 符号决定，地闪 / 云闪由 V73001 区分 */
  function createLightningFeatures(
    list: ThunderEleItem[],
    map: OlMap,
  ): Feature[] {
    const projection = map.getView().getProjection();
    const showGround = lightningGroundVisible.value;
    const showCloud = lightningCloudVisible.value;
    const features: Feature[] = [];

    list.forEach((item) => {
      const lon = Number(item?.Lon);
      const lat = Number(item?.Lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;

      const isGround = String(item?.V73001 ?? "") === "1";
      if (isGround ? !showGround : !showCloud) return;
      // 下钻到区县时只保留落在该区县内的落点，与文字标注口径一致
      if (!isPointInSelectedRegion(lon, lat)) return;

      const current = Number(item?.Lit_Current);
      const polarity = Number.isFinite(current) && current < 0 ? "negative" : "positive";
      const kind = isGround ? "ground" : "cloud";

      features.push(
        new Feature({
          geometry: new Point(fromLonLat([lon, lat], projection)),
          featureType: "lightning",
          lightningKind: kind,
          lightningPolarity: polarity,
          current: item?.Lit_Current ?? "",
          province: item?.Lit_Prov || "-",
          city: item?.Lit_City || "-",
          county: item?.Lit_Cnty || "-",
          lon: String(item?.Lon ?? ""),
          lat: String(item?.Lat ?? ""),
          datetime: item?.Datetime || "",
        }),
      );
    });

    return features;
  }

  /** 依据最新时次的落点回填「+ / −」图标高亮 */
  function syncLightningPolarity(features: Feature[]) {
    (["ground", "cloud"] as LightningFlashKind[]).forEach((kind) => {
      const matched = features.filter(
        (feature) => feature.get("lightningKind") === kind,
      );
      if (!matched.length) {
        setLightningPolarity(kind, "");
        return;
      }
      const hasNegative = matched.some(
        (feature) => feature.get("lightningPolarity") === "negative",
      );
      setLightningPolarity(kind, hasNegative ? "negative" : "positive");
    });
  }

  function removeLightningLayer() {
    lightningRenderToken++;
    lightningLoading.value = false;
    unbindLightningTooltip();
    removeOpenLayersLayer(lightningLayer);
    lightningLayer = null;
  }

  /** 按当前勾选状态重建雷电图层；timeAxisPtime 为时间轴当前时次，两类都没勾选时直接移除 */
  async function renderLightningLayer(timeAxisPtime?: string) {
    const token = ++lightningRenderToken;

    if (!isLightningChecked.value) {
      clearLightningLayer();
      return;
    }

    // 时间轴、地区、类别三者都没变时不需要重建（雷电时次与列表联动会重复触发）
    const renderKey = [
      timeAxisPtime || "",
      lightningGroundVisible.value ? 1 : 0,
      lightningCloudVisible.value ? 1 : 0,
      selectedRegionKey.value,
    ].join("|");
    if (renderKey === lightningRenderKey && lightningLayer) return;

    const map = getOpenLayersMap();
    if (!map) return;

    lightningLoading.value = true;
    const list = await fetchLightningRecords(timeAxisPtime);
    if (token !== lightningRenderToken) {
      lightningLoading.value = false;
      return;
    }
    lightningLoading.value = false;

    // 取数失败交给接口层提示，这里只保证不残留上一帧的落点
    if (list === null) {
      lightningRenderKey = "";
      removeOpenLayersLayer(lightningLayer);
      lightningLayer = null;
      return;
    }

    const features = createLightningFeatures(list, map);
    removeOpenLayersLayer(lightningLayer);
    lightningLayer = null;
    lightningTooltipOverlay?.setPosition(undefined);
    lightningRenderKey = renderKey;

    // 该时次没有落点属于正常情况（雷电只覆盖部分时次），不弹提示
    if (!features.length) {
      syncLightningPolarity([]);
      return;
    }

    syncLightningPolarity(features);
    lightningLayer = createVectorLayer(
      features,
      (feature: Feature) =>
        getLightningPointStyle(
          String(feature.get("lightningKind")),
          String(feature.get("lightningPolarity")),
        ),
      585,
    );
    toggleOpenLayersLayer(lightningLayer, true);
    toggleOpenLayersOverlayVisible(map);
    bindLightningTooltip(map);
  }

  /** 清空雷电图层、悬浮框与「+ / −」高亮 */
  function clearLightningLayer() {
    removeLightningLayer();
    lightningLoading.value = false;
    lightningRenderKey = "";
    setLightningPolarity("ground", "");
    setLightningPolarity("cloud", "");
  }

  /** 雷电实况页统一勾选地闪 / 云闪；关闭时清空落点，避免残留到其他产品上 */
  function setLightningItemsChecked(ground: boolean, cloud: boolean) {
    const groundItem = getItem("lightningGround");
    const cloudItem = getItem("lightningCloud");
    if (groundItem) groundItem.checked = ground;
    if (cloudItem) cloudItem.checked = cloud;
    if (!ground && !cloud) clearLightningLayer();
  }

  /** 退出强对流专题后雷电选择器不再展示，同步移除落点与悬浮框 */
  watch(
    () => useMapStore().isConvectionMode,
    (isConvection) => {
      if (isConvection) return;
      clearLightningLayer();
    },
  );

  /** 雷电悬浮信息框：复用地图 Overlay，鼠标移开即隐藏 */
  function toggleOpenLayersOverlayVisible(map: OlMap) {
    if (lightningTooltipOverlay && lightningTooltipOverlay.getMap() !== map) {
      map.addOverlay(lightningTooltipOverlay);
    }
  }

  function bindLightningTooltip(map: OlMap) {
    unbindLightningTooltip();
    const element = document.createElement("div");
    element.className = "map-control-lightning-tooltip";
    element.style.cssText = [
      "display:none",
      "min-width:11rem",
      "padding:0.5rem 0.65rem",
      "border:1px solid rgba(255, 227, 62, 0.72)",
      "background:rgba(0, 40, 86, 0.92)",
      "box-shadow:0 0 0.85rem rgba(12, 120, 212, 0.36)",
      "color:#e9fbff",
      "font-size:0.72rem",
      "line-height:1.6",
      "white-space:nowrap",
      "pointer-events:none",
      "z-index:760",
    ].join(";");

    lightningTooltipOverlay = new Overlay({
      element,
      offset: [12, -12],
      positioning: "bottom-left",
      stopEvent: false,
    });
    map.addOverlay(lightningTooltipOverlay);

    lightningPointerMoveKey = map.on("pointermove", (event: any) => {
      if (!lightningLayer || !lightningTooltipOverlay) return;
      const pixel = event.pixel;
      const coordinate = event.coordinate;
      // 同帧多次 pointermove 只做一次命中测试，避免逐事件扫描全部地闪点
      scheduleHitTest(() => {
        const activeMap = getOpenLayersMap();
        if (!activeMap || !lightningLayer || !lightningTooltipOverlay) return;
        const feature = activeMap.forEachFeatureAtPixel(
          pixel,
          (candidate: any) => candidate,
          {
            hitTolerance: 8,
            layerFilter: (layer: any) => layer === lightningLayer,
          },
        ) as any;

        const overlayElement = lightningTooltipOverlay.getElement() as
          | HTMLElement
          | undefined;
        if (!feature || feature.get("featureType") !== "lightning" || !overlayElement) {
          hideLightningTooltip();
          return;
        }

        overlayElement.innerHTML = getLightningTooltipHtml(feature);
        overlayElement.style.display = "block";
        lightningTooltipOverlay.setPosition(coordinate);
        activeMap.getTargetElement().style.cursor = "pointer";
      });
    });
  }

  function unbindLightningTooltip() {
    const map = getOpenLayersMap();
    if (lightningPointerMoveKey) {
      unByKey(lightningPointerMoveKey);
      lightningPointerMoveKey = null;
    }
    if (lightningTooltipOverlay && map) map.removeOverlay(lightningTooltipOverlay);
    lightningTooltipOverlay = null;
    if (map) map.getTargetElement().style.cursor = "";
  }

  function hideLightningTooltip() {
    const map = getOpenLayersMap();
    const element = lightningTooltipOverlay?.getElement() as
      | HTMLElement
      | undefined;
    if (element) element.style.display = "none";
    if (lightningTooltipOverlay) lightningTooltipOverlay.setPosition(undefined);
    if (map) map.getTargetElement().style.cursor = "";
  }

  function isGroupDisabled(key: MapControlGroupKey) {
    // 风险栏（综合/暴雨/大风）与雷达实况没有格点填色，整组折叠并禁用
    if (key === "fill") return fillValueUnavailable.value;
    return key === "autoStation" && autoStationDisabled.value;
  }

  /** 单项置灰：目前只有「填色-数值」在无格点数值的产品下不可用 */
  function isItemDisabled(key: MapControlItemKey) {
    if (key === "fillValue") return fillValueUnavailable.value;
    return false;
  }

  function isItemEnabled(key: MapControlItemKey) {
    const group = getGroupByItemKey(key);
    if (group && !isGroupEnabled(group.key)) return false;
    return !isItemDisabled(key);
  }

  function isGroupEnabled(key: MapControlGroupKey) {
    if (isGroupDisabled(key)) return false;
    return getGroup(key)?.enabled ?? true;
  }

  function shouldShowItems(key: MapControlGroupKey) {
    const group = getGroup(key);
    if (!group) return false;
    if (group.collapsed) return false;
    if (!group.switchable) return true;
    return isGroupEnabled(key);
  }

  function removeAllControlLayers() {
    removeStationLayers();
    removeCountyLayers();
    removeTownLayers();
    removeLightningLayer();
  }

  function removeStationLayers() {
    removeOpenLayersLayer(stationPointLayer);
    removeOpenLayersLayer(stationNameLayer);
    removeOpenLayersLayer(stationValueLayer);
    stationPointLayer = null;
    stationNameLayer = null;
    stationValueLayer = null;
  }

  function removeCountyLayers() {
    removeOpenLayersLayer(countyBoundaryLayer);
    removeOpenLayersLayer(countyNameLayer);
    countyBoundaryLayer = null;
    countyNameLayer = null;
  }

  function removeTownLayers() {
    removeOpenLayersLayer(townBoundaryLayer);
    removeOpenLayersLayer(townNameLayer);
    townBoundaryLayer = null;
    townNameLayer = null;
  }

  function toggleOpenLayersLayer(layer: AnyControlLayer, visible: boolean) {
    if (!layer) return;
    const map = getOpenLayersMap();
    if (!map) return;

    if (Array.isArray(layer)) {
      layer.forEach((overlay) =>
        toggleOpenLayersOverlay(map, overlay, visible),
      );
      return;
    }

    const hasLayer = hasOpenLayersLayer(map, layer);
    if (visible && !hasLayer) {
      map.addLayer(layer);
      return;
    }
    if (!visible && hasLayer) {
      map.removeLayer(layer);
    }
  }

  function removeOpenLayersLayer(layer: AnyControlLayer) {
    const map = getOpenLayersMap();
    if (!layer || !map) return;

    if (Array.isArray(layer)) {
      layer.forEach((overlay) => {
        if (overlay.getMap() === map) map.removeOverlay(overlay);
        overlay.setMap(null);
      });
      return;
    }

    if (hasOpenLayersLayer(map, layer)) map.removeLayer(layer);
  }

  function getOpenLayersMap(): OlMap | null {
    const map = mapInstance.value;
    if (!map) return null;
    if (map instanceof OlMap) return map;
    if (
      typeof map.addLayer === "function" &&
      typeof map.removeLayer === "function" &&
      typeof map.getLayers === "function"
    )
      return map as OlMap;
    const rawMap = map.getRawMap?.();
    if (rawMap) return rawMap;
    const olMap = map.getOpenLayersMap?.();
    if (olMap) return olMap;
    if (map.map) {
      mapInstance.value = map.map;
      return getOpenLayersMap();
    }
    if (map._map) {
      mapInstance.value = map._map;
      return getOpenLayersMap();
    }
    return null;
  }

  function getGroupByItemKey(key: MapControlItemKey) {
    return groups.value.find((group) =>
      group.items.some((item) => item.key === key),
    );
  }

  function getGroup(key: MapControlGroupKey) {
    return groups.value.find((group) => group.key === key);
  }

  function getItem(key: MapControlItemKey) {
    return groups.value
      .flatMap((group) => group.items)
      .find((item) => item.key === key);
  }

  return {
    groups,
    visibleGroups,
    selectedRegion,
    selectedRegionKey,
    selectedRegionBoundary,
    isRegionDrilldown,
    stationTimeline,
    stationData,
    stationLoading,
    countyLoading,
    townLoading,
    autoStationDisabled,
    autoStationEnabled,
    stationNameVisible,
    stationValueVisible,
    gridFillEnabled,
    gridValueVisible,
    countyBoundaryVisible,
    countyNameVisible,
    townBoundaryVisible,
    townNameVisible,
    mapClipEnabled,
    lightningGroundVisible,
    lightningCloudVisible,
    lightningPolarity,
    lightningLoading,
    setLightningPolarity,
    setLightningItemsChecked,
    renderLightningLayer,
    clearLightningLayer,
    initFromGroups,
    setMap,
    toggleGroup,
    toggleGroupCollapse,
    isGroupCollapsible,
    toggleItem,
    selectRegionItem,
    resetRegion,
    isGroupDisabled,
    isGroupEnabled,
    isItemDisabled,
    isItemEnabled,
    shouldShowItems,
    loadStationTimeline,
    loadStationDataByCurrentTime,
    loadCountyResources,
    loadCountyAreaResources,
    loadTownResources,
    refreshStationLayerVisible,
    refreshCountyLayerVisible,
    refreshTownLayerVisible,
    removeAllControlLayers,
  };
});

function createVectorLayer(
  features: Feature[],
  style: Style | ((feature: Feature) => Style),
  zIndex: number,
  declutter = false,
): ControlVectorLayer {
  return new VectorLayer({
    source: new VectorSource({ features }),
    style: style as any,
    zIndex,
    declutter,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
  }) as ControlVectorLayer;
}

function createTextOverlay(
  position: number[],
  className: string,
  text: string,
  offset: [number, number] = [0, 0],
  positioning = "center-center",
) {
  const element = document.createElement("div");
  element.className = className;
  element.textContent = text;
  element.style.pointerEvents = "none";
  element.setAttribute("data-zjqx-map-text", "true");

  return new Overlay({
    element,
    position,
    offset,
    positioning: positioning as any,
    stopEvent: false,
    insertFirst: false,
  });
}

function toggleOpenLayersOverlay(
  map: OlMap,
  overlay: Overlay,
  visible: boolean,
) {
  const hasOverlay = overlay.getMap() === map;
  if (visible && !hasOverlay) {
    map.addOverlay(overlay);
    return;
  }
  if (!visible && hasOverlay) {
    map.removeOverlay(overlay);
  }
}

function hasOpenLayersLayer(map: OlMap, layer: ControlVectorLayer) {
  return map.getLayers().getArray().includes(layer);
}

function cloneGroups(groups: MapControlGroupState[]) {
  return groups.map(cloneGroup);
}

function cloneGroup(group: MapControlGroupState): MapControlGroupState {
  return {
    ...group,
    items: group.items.map((item) => ({ ...item })),
  };
}

function normalizeName(name: string) {
  return String(name || "").replace(/\s/g, "");
}

function isNationStation(station: AutoStationItem) {
  return String(station?.stationId ?? "").startsWith("58");
}

/**
 * 国家站之外，五个代表站里的湖州（K5454）与南浔（K5004）不是国家站，
 * 但首页必须看到它们，所以按编号单独放行。
 */
function isRepresentativeStation(station: AutoStationItem) {
  return REPRESENTATIVE_STATION_IDS.has(String(station?.stationId ?? ""));
}

/**
 * 按站号与坐标双重去重：国家站 58450「湖州」和代表站 K5454「湖州城市」几乎在同一位置，
 * 两条都画会出现两个「湖州」标签。代表站优先，坐标距离 0.005° 内的非代表站一律丢弃。
 */
/**
 * 代表站必须始终可见：后端某些时次的实况文件会缺站（实测 19 时文件只有 301 条、没有南浔 K5004），
 * 缺哪个就用 constants 里核实好的经纬度补一条占位，数值展示为「--」。
 */
function ensureRepresentativeStations(list: AutoStationItem[]) {
  const existed = new Set(list.map((station) => String(station?.stationId ?? "")));
  const filled: AutoStationItem[] = [...list];
  REPRESENTATIVE_STATIONS.forEach((station) => {
    if (existed.has(station.stationId)) return;
    filled.push({
      stationId: station.stationId,
      stationName: station.name,
      longitude: station.lon,
      latitude: station.lat,
    });
  });
  return filled;
}

function pickStationList(list: AutoStationItem[]) {
  const reps = list.filter(isRepresentativeStation);
  const kept: AutoStationItem[] = [...reps];
  list.forEach((station) => {
    if (isRepresentativeStation(station)) return;
    if (!isNationStation(station)) return;
    const lat = Number(station.latitude);
    const lon = Number(station.longitude);
    const duplicated = reps.some((rep) => (
      Math.abs(Number(rep.latitude) - lat) < 0.005 && Math.abs(Number(rep.longitude) - lon) < 0.005
    ));
    if (duplicated) return;
    kept.push(station);
  });
  return kept;
}

/** 代表站用短名（湖州/长兴/安吉/德清/南浔），其余站仍用后端站名 */
function getStationDisplayName(station: AutoStationItem) {
  const alias = REPRESENTATIVE_STATION_NAMES[String(station?.stationId ?? "")];
  return alias ?? String(station?.stationName ?? "");
}

function getStationLatLng(station: AutoStationItem): [number, number] | null {
  const lat = Number(station.latitude);
  const lng = Number(station.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

function formatStationValue(station: AutoStationItem) {
  const raw = station.srcValue ?? station.value;
  if (raw === undefined || raw === null || raw === "") return "--";
  return String(raw);
}

/** 气温 / 降雨 / 风 / 相对湿度的站点数值统一保留一位小数 */
const ONE_DECIMAL_FACTOR_TYPES = new Set(["temperature", "precipitation", "wind", "humidity"]);

function normalizeStationListForCurrentFactor(
  list: AutoStationItem[],
  factorType: string,
) {
  if (factorType === "visibility") return list.map(normalizeVisibilityStationValue);
  if (ONE_DECIMAL_FACTOR_TYPES.has(factorType)) {
    return list.map((station) => normalizeStationValueDigits(station, 1));
  }
  return list;
}

function normalizeStationValueDigits(station: AutoStationItem, digits: number) {
  const raw = station.srcValue ?? station.value;
  if (raw === undefined || raw === null || raw === "") return station;
  const numericValue = Number(raw);
  // 非数值（如后端直接给的 "--"）保持原样，避免显示成 NaN
  if (!Number.isFinite(numericValue)) return station;

  const text = numericValue.toFixed(digits);
  return {
    ...station,
    value: text,
    srcValue: text,
  };
}

function normalizeVisibilityStationValue(station: AutoStationItem) {
  const raw = station.srcValue ?? station.value;
  const roundedValue = roundStationValue(raw);
  if (roundedValue === null) return station;

  return {
    ...station,
    value: roundedValue,
    srcValue: String(roundedValue),
  };
}

function roundStationValue(value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return null;
  return Math.round(numericValue);
}

function matchStationTimelineItem(
  timeline: ControlTimelineItem[],
  currentTime: ControlTimelineItem,
) {
  if (!timeline.length) return null;
  if (!currentTime.dateTime) {
    return (
      timeline.find((item) => item.filePath === currentTime.filePath) ||
      timeline[timeline.length - 1]
    );
  }
  const currentDate = dayjs(currentTime.dateTime);

  const exact = timeline.find((item) =>
    dayjs(item.dateTime).isSame(currentDate, "minute"),
  );
  if (exact) return exact;

  const sameHour = timeline.find((item) =>
    dayjs(item.dateTime).isSame(currentDate, "hour"),
  );
  if (sameHour) return sameHour;

  return timeline.reduce((closest, item) => {
    const closestDiff = Math.abs(
      dayjs(closest.dateTime).valueOf() - currentDate.valueOf(),
    );
    const itemDiff = Math.abs(
      dayjs(item.dateTime).valueOf() - currentDate.valueOf(),
    );
    return itemDiff < closestDiff ? item : closest;
  }, timeline[0]);
}

function resolveLonlatCode(
  properties: Record<string, any>,
  lonlat: Record<string, [number, number]>,
) {
  const candidates = [
    properties.adcode,
    properties.split1,
    properties.GNID,
    properties.GNID_2,
  ]
    .filter((item) => item !== undefined && item !== null)
    .map((item) => String(item).replace(/\.0$/, ""));

  for (const code of candidates) {
    if (lonlat[code]) return code;

    const stripCountyCode = code.replace(/0+$/, "");
    if (lonlat[stripCountyCode]) return stripCountyCode;

    const sixCode = code.slice(0, 6);
    if (lonlat[sixCode]) return sixCode;
  }

  return "";
}

function getFeatureCenter(feature: any): [number, number] | null {
  const points: [number, number][] = [];
  collectLngLat(feature?.geometry?.coordinates, points);
  if (!points.length) return null;

  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  points.forEach(([lng, lat]) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  });

  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return null;
  return [(minLat + maxLat) / 2, (minLng + maxLng) / 2];
}

function collectLngLat(coords: any, points: [number, number][]) {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    points.push([Number(coords[0]), Number(coords[1])]);
    return;
  }
  coords.forEach((item) => collectLngLat(item, points));
}

/** 判断经纬度点是否落在 GeoJSON 面内（用于下钻后过滤文字标注） */
function geometryContainsPoint(geometry: any, lng: number, lat: number) {
  if (!geometry) return false;
  if (geometry.type === "Polygon") {
    return polygonContainsPoint(geometry.coordinates, lng, lat);
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates || []).some((rings: any) =>
      polygonContainsPoint(rings, lng, lat),
    );
  }
  return false;
}

function polygonContainsPoint(rings: any, lng: number, lat: number) {
  if (!Array.isArray(rings) || !rings.length) return false;
  if (!ringContainsPoint(rings[0], lng, lat)) return false;
  return !rings.slice(1).some((hole: any) => ringContainsPoint(hole, lng, lat));
}

function ringContainsPoint(ring: any, lng: number, lat: number) {
  if (!Array.isArray(ring) || ring.length < 3) return false;

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i]?.[0]);
    const yi = Number(ring[i]?.[1]);
    const xj = Number(ring[j]?.[0]);
    const yj = Number(ring[j]?.[1]);
    if (![xi, yi, xj, yj].every((value) => Number.isFinite(value))) continue;

    const crosses = yi > lat !== yj > lat;
    if (crosses && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
