/**
 * 行业预警落图整理。
 *
 * 数据源：众创平台 `POST /WARNING_SIGNAL/getEffectiveWarningSignals`
 * （浙江省范围生效的预警信号，`src/api/weather.ts` 的 `getEffectiveWarningSignals`）。
 *
 * 该接口与首页 `/api/warningNow` 同属预警发布体系，条目结构一致：
 * 灾种名在 `info.disaName` / `display_type_name`，经纬度在 `info.area`
 * 的 `polygon` / `circle` / `geocode` 里（解析逻辑复用 `@/utils/warningLocation`）。
 *
 * 这里只做三件事：
 * 1. 按灾种名归到「行业底座」的行业 key（山洪 / 地质 / 山塘河网 …），并把图标换成
 *    项目自带的行业图标，保证地图上的图标与左侧「行业底座」完全一致；
 * 2. 只保留湖州范围的信号（行政区码 3305 开头 / 省级 / 落点在湖州外接框内）；
 * 3. 按行业底座的勾选状态过滤。
 */
import { INDUSTRY_BASE_ITEMS, INDUSTRY_BASE_KEYS } from '@/components/left/industryBaseShared'
import { HUZHOU_ADCODE_PREFIX, isInHuzhouLonLat } from '@/constants/huzhouRegions'
import type { WarningItem } from '@/store/warningStore'
import { parseCircleCenter, parsePolygonCenter, readAdcodes } from '@/utils/warningLocation'

/** 灾种名关键词 → 行业底座 key：名字里带这些词就归到对应行业，顺序与左侧面板一致 */
const INDUSTRY_KEYWORDS: Record<string, string[]> = {
  flood: ['山洪'],
  geohazard: ['地质', '滑坡', '泥石流', '崩塌', '塌陷'],
  rivernet: ['山塘', '河网', '水库', '水利'],
  safety: ['安全生产', '生产安全'],
  urbandrain: ['内涝', '积水'],
  sea: ['海域', '海洋', '海上'],
  transport: ['交通', '运输', '道路'],
  culture: ['文化', '旅游', '景区'],
}

/** 省级码单独放行：省级预警对湖州同样生效 */
const PROVINCE_ADCODE_PREFIX = '330000'

/** 整理后的行业预警：比原始条目多带行业 key / 名称，供地图与勾选过滤使用 */
export interface IndustryWarning extends WarningItem {
  /** 命中的行业底座 key */
  industryKey: string
  /** 行业名称（山洪灾害 / 地质灾害 …），标题兜底用 */
  industryLabel: string
}

/** 灾种名：与右侧预警面板同口径，disaName 优先，其次 display_type_name / typeName / headline / title */
const readSignalName = (item: any) =>
  String(
    item?.info?.disaName
    || item?.display_type_name
    || item?.typeName
    || item?.info?.eventType
    || item?.info?.headline
    || item?.title
    || '',
  ).trim()

/** 按灾种名匹配行业底座 key，匹配不到返回 null（非行业类预警，不落图） */
export function matchIndustryKey(name: string): string | null {
  const text = String(name || '').trim()
  if (!text) return null
  const hit = INDUSTRY_BASE_ITEMS.find((item) =>
    (INDUSTRY_KEYWORDS[item.key] ?? []).some((keyword) => text.includes(keyword)),
  )
  return hit?.key ?? null
}

/** 落点：polygon 外接框中心 → circle 圆心；都没有时交由地图按 geocode 区县质心兜底 */
export function resolveIndustryPoint(item: WarningItem): [number, number] | null {
  const area = item?.info?.area
  return parsePolygonCenter(area?.polygon) ?? parseCircleCenter(area?.circle)
}

const inHuzhouBbox = ([lon, lat]: [number, number]) => isInHuzhouLonLat(lon, lat)

/** 是否属于湖州：有行政区码优先看码，没有码再看落点是否落在湖州外接框内 */
export function isHuzhouSignal(item: WarningItem): boolean {
  const codes = readAdcodes(item?.info?.area?.geocode)
  if (codes.length) {
    return codes.some(
      (code) => code.startsWith(HUZHOU_ADCODE_PREFIX) || code.startsWith(PROVINCE_ADCODE_PREFIX),
    )
  }
  const point = resolveIndustryPoint(item)
  return point ? inHuzhouBbox(point) : false
}

/**
 * 把 `getEffectiveWarningSignals` 的 DS 整理成可以直接交给地图的预警条目。
 * 兼容 DS 为数组或 `{ dataList: [...] }` 两种形态，以及每条外面再包一层 `alert` 的情况。
 */
export function toIndustryWarnings(
  raw: unknown,
  enabledKeys: string[] = INDUSTRY_BASE_KEYS,
): IndustryWarning[] {
  const source: any[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any)?.dataList)
      ? ((raw as any).dataList as any[])
      : []
  const enabled = new Set(enabledKeys)
  const result: IndustryWarning[] = []

  source.forEach((entry) => {
    const item: WarningItem | null = entry?.alert || entry
    if (!item || typeof item !== 'object') return

    const key = matchIndustryKey(readSignalName(item))
    if (!key || !enabled.has(key)) return
    if (!isHuzhouSignal(item)) return

    const meta = INDUSTRY_BASE_ITEMS.find((industry) => industry.key === key)
    result.push({
      ...item,
      // 统一用项目自带的行业图标，地图图标与左侧「行业底座」保持一致
      icon_url: meta?.icon || item.icon_url,
      // 接口不一定给灾种中文名，缺失时用行业名兜底，保证弹窗标题不为空
      display_type_name: item.display_type_name || meta?.label || '',
      industryKey: key,
      industryLabel: meta?.label || '',
    })
  })

  return result
}
