import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getWarn } from '@/api/weather'

export type WarningSeverity = 'Red' | 'Orange' | 'Yellow' | 'Blue' | string

export interface WarningInfo {
  severity?: WarningSeverity
  description?: string
  headline?: string
  instruction?: string
  defences?: string
  effective?: string
  expires?: string
  disaName?: string
  area?: {
    areaDesc?: string
    geocode?: string
    polygon?: string
    circle?: string
  }
  [key: string]: any
}

export interface WarningItem {
  identifier?: string
  icon_url?: string
  icon_url2?: string
  display_type_name?: string
  sendTime?: string
  sender?: string
  msgType?: string
  info?: WarningInfo
  code?: {
    method?: Array<{ message?: string; [key: string]: any }>
  }
  [key: string]: any
}

const SEVERITY_WEIGHT: Record<string, number> = {
  Red: 0,
  Orange: 1,
  Yellow: 2,
  Blue: 3,
}

/** 右侧面板的等级列 key → 接口 info.severity 取值 */
const SEVERITY_BY_KEY: Record<string, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  blue: 'Blue',
}

/** 首页预警（地图图标 + 右侧「湖州气象预警」面板）共用的区域范围：湖州本地及下属区县 */
export const WARNING_AREA = '湖州,安吉,德清,长兴'

export const useWarningStore = defineStore('warning', () => {
  /** 当前气象预警 */
  const warnings = ref<WarningItem[]>([])

  /** 当前选择预警 */
  const currentWarning = ref<WarningItem | null>(null)

  /** 预警弹窗 */
  const dialogVisible = ref(false)

  /** 「预警图标」开关：控制首页地图上的预警信号图标显示/隐藏 */
  const showNoticeIcons = ref(true)

  /** 加载状态 */
  const loading = ref(false)

  /** 最近一次拉取是否失败：失败时仍返回空数组以便调用方降级，但调用方可据此走统计兜底 */
  const loadFailed = ref(false)

  /**
   * 首页 mount、onActivated、WeatherWarningNotice 可能几乎同时请求同一份预警，
   * 这里用进行中的 Promise 缓存 + 结果缓存 + 脏标记去重，避免重复打接口。
   * refreshWarnings() 会把缓存标脏来强制刷新。
   */
  const inflightRequests = new Map<string, Promise<WarningItem[]>>()
  const cachedResults = new Map<string, WarningItem[]>()
  let dirty = false

  /** 排序后的预警：红、橙、黄、蓝，同级保持默认顺序 */
  const sortedWarnings = computed(() => warnings.value
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aWeight = getSeverityWeight(a.item)
      const bWeight = getSeverityWeight(b.item)
      if (aWeight !== bWeight) return aWeight - bWeight
      return a.index - b.index
    })
    .map(({ item }) => item))

  /** 两个一组，超过两个给横向轮播使用 */
  const warningPages = computed(() => {
    const pages: WarningItem[][] = []
    for (let i = 0; i < sortedWarnings.value.length; i += 2) {
      pages.push(sortedWarnings.value.slice(i, i + 2))
    }
    return pages
  })

  /** 拉取当前生效预警：地图图标与右侧统计面板共用这一份数据 */
  async function loadWarnings(area = WARNING_AREA) {
    if (!dirty && cachedResults.has(area)) {
      warnings.value = cachedResults.get(area)!
      return warnings.value
    }
    const inflight = inflightRequests.get(area)
    if (inflight) return inflight

    loading.value = true
    dirty = false
    const request = (async () => {
      try {
        // 预警信号详情页按湖州本地（杭州/台州等外地预警不进轮播）取，避免显示全省数据
        const res = await getWarn({ area })
        warnings.value = normalizeWarningList((res as any)?.DS ?? res)
        cachedResults.set(area, warnings.value)
        loadFailed.value = false
        return warnings.value
      } catch (error) {
        console.error('预警接口请求失败:', error)
        warnings.value = []
        // 失败结果不写入缓存，下次调用可重试；同时标记失败供首页降级到发布统计
        loadFailed.value = true
        return warnings.value
      } finally {
        loading.value = false
        inflightRequests.delete(area)
      }
    })()
    inflightRequests.set(area, request)
    return request
  }

  /** 标记预警数据过期并强制重新请求（绕过缓存），供主动刷新/页面重新激活使用 */
  function refreshWarnings(area = WARNING_AREA) {
    dirty = true
    cachedResults.delete(area)
    return loadWarnings(area)
  }

  function openWarning(item: WarningItem) {
    currentWarning.value = item
    dialogVisible.value = true
  }

  function closeWarning() {
    dialogVisible.value = false
  }

  /** 灾种 + 等级匹配一条预警；等级匹配不到时退化为只按灾种匹配 */
  function findWarning(name?: string, severityKey?: string) {
    const severity = severityKey ? SEVERITY_BY_KEY[severityKey] : ''
    const byName = name
      ? sortedWarnings.value.filter((item) => readWarningName(item).includes(name))
      : sortedWarnings.value
    if (!byName.length) return null
    const matched = severity ? byName.filter((item) => item.info?.severity === severity) : byName
    return matched[0] ?? byName[0] ?? null
  }

  /**
   * 直接调起「预警信号详情」弹窗。
   * 从右侧「湖州气象预警」面板点某个灾种/等级时传入条件，弹窗直接定位到对应那条预警；
   * 不传条件（点「预警列表」）则从第一条开始。返回是否成功打开。
   */
  function openWarningDetail(options: { name?: string; severity?: string } = {}) {
    const filtered = Boolean(options.name || options.severity)
    // 指定了灾种/等级却一条都对不上时不要退化成"打开第一条"，
    // 否则会弹出一条和用户点击的格子无关的预警；交给调用方走「打开预警列表」兜底。
    const target = filtered
      ? findWarning(options.name, options.severity)
      : (sortedWarnings.value[0] ?? null)
    if (!target) return false
    currentWarning.value = target
    dialogVisible.value = true
    return true
  }

  return {
    warnings,
    sortedWarnings,
    warningPages,
    currentWarning,
    dialogVisible,
    showNoticeIcons,
    loading,
    loadFailed,
    loadWarnings,
    refreshWarnings,
    openWarning,
    openWarningDetail,
    closeWarning,
  }
})

function normalizeWarningList(data: any): WarningItem[] {
  const list = Array.isArray(data) ? data : []
  return list
    .map((item) => item?.alert || item)
    .filter((item) => item && (item.icon_url || item.icon_url2 || item.info || item.display_type_name))
}

/** 灾种名：接口优先给 info.disaName，其次 display_type_name（与右侧面板口径一致） */
function readWarningName(item: WarningItem) {
  return String(item?.info?.disaName || item?.display_type_name || '').trim()
}

function getSeverityWeight(item: WarningItem) {
  const severity = item.info?.severity || ''
  return SEVERITY_WEIGHT[severity] ?? 99
}
