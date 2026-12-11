/** 预警影响区域解析：把接口下发的区域信息归成「市 → 区县」分组并统计条数，供列表悬浮汇总展示 */
import { parseCircleCenter, parsePolygonCenter, readAdcodes } from './warningLocation'

export interface WarningAreaGroup {
  city: string
  counties: string[]
}

export interface WarningAreaStat extends WarningAreaGroup {
  /** 该地市命中的预警条数（同一条预警对同一地市只计一次） */
  count: number
}

/** 一条预警携带的区域信息，三种形态通常只用其中一种 */
export interface WarningAreaSource {
  /** 区域描述文本，如「湖州市吴兴区、南浔区」 */
  areaDesc?: string | null
  /** 行政区码，可能是 330500000000，也可能是 "330502,330503" */
  geocode?: string | null
  /** 多边形："lat,lon lat,lon ..." 或 "lon lat lon lat ..." */
  polygon?: string | null
  /** 圆："半径 经度 纬度" */
  circle?: string | null
}

const CITY_SUFFIX = '市'

/** 各地市归一成「杭州市 / 湖州市」这种全称，悬浮层「市」列统一口径 */
const toCityName = (city: string) => (CITY_NAMES.includes(city) ? `${city}${CITY_SUFFIX}` : city)

/** 区县名归一：「市辖区 / 市本级」这类泛指归到「全市」，其余保留原写法 */
const normalizeCounty = (county: string) => {
  const name = county.trim().replace(/^市+/, '')
  if (!name || /^(辖区|本级|全市|城区|市区)$/.test(name)) return '全市'
  return name
}

/**
 * 从一段描述里切出「地市 + 区县」：
 * 区县按浙江省区县表反查归市；湖州本地常见的「市辖区」「市本级」归「全市」；
 * 以「市」结尾但不在表里的（如江山市、建德市）按县级市处理，先查表再归「其他」。
 */
const normalizeCountyToCity = (raw: string): { city: string; county: string } => {
  const part = raw.trim().replace(/^浙江省/, '')
  if (!part) return { city: '其他', county: '全市' }

  const cityHit = CITY_NAMES.find((city) => part.includes(city))
  if (cityHit) {
    return { city: toCityName(cityHit), county: normalizeCounty(part.replace(cityHit, '')) }
  }
  if (part.includes(HZ_CITY)) return { city: HZ_CITY, county: '全市' }

  const county = normalizeCounty(part)
  const city = COUNTY_CITY.get(county)
  return { city: city ? toCityName(city) : '其他', county }
}

/** 浙江省各地市及其下辖区县，用于把只有区县名的区域描述归到对应地市 */
const CITY_COUNTIES: Record<string, string[]> = {
  杭州: ['上城区', '拱墅区', '西湖区', '滨江区', '萧山区', '余杭区', '富阳区', '临安区', '临平区', '钱塘区', '桐庐县', '淳安县', '建德市'],
  宁波: ['海曙区', '江北区', '鄞州区', '镇海区', '北仑区', '奉化区', '余姚市', '慈溪市', '象山县', '宁海县'],
  温州: ['鹿城区', '龙湾区', '瓯海区', '洞头区', '瑞安市', '乐清市', '龙港市', '永嘉县', '平阳县', '苍南县', '文成县', '泰顺县'],
  嘉兴: ['南湖区', '秀洲区', '嘉善县', '海盐县', '海宁市', '平湖市', '桐乡市'],
  湖州: ['吴兴区', '南浔区', '德清县', '长兴县', '安吉县'],
  绍兴: ['越城区', '柯桥区', '上虞区', '新昌县', '诸暨市', '嵊州市'],
  金华: ['婺城区', '金东区', '兰溪市', '义乌市', '东阳市', '永康市', '武义县', '浦江县', '磐安县'],
  衢州: ['柯城区', '衢江区', '常山县', '开化县', '龙游县', '江山市'],
  舟山: ['定海区', '普陀区', '岱山县', '嵊泗县'],
  台州: ['椒江区', '黄岩区', '路桥区', '临海市', '温岭市', '玉环市', '三门县', '天台县', '仙居县'],
  丽水: ['莲都区', '青田县', '缙云县', '松阳县', '遂昌县', '云和县', '庆元县', '龙泉市', '景宁畲族自治县'],
}

const CITY_NAMES = Object.keys(CITY_COUNTIES)

const COUNTY_CITY = new Map<string, string>()
Object.entries(CITY_COUNTIES).forEach(([city, counties]) => {
  counties.forEach((county) => COUNTY_CITY.set(county, city))
})

/** 区县展示顺序：先「全市」，再按省表顺序，保证悬浮框行序稳定 */
const COUNTY_ORDER = new Map<string, number>([['全市', -1]])
let countySeq = 0
Object.values(CITY_COUNTIES).forEach((counties) => {
  counties.forEach((county) => {
    if (!COUNTY_ORDER.has(county)) COUNTY_ORDER.set(county, countySeq += 1)
  })
})

/**
 * 湖州区县码（前 6 位）→ 区县名。
 * 330509 是南太湖新区，地图上与吴兴区合并展示，这里口径保持一致。
 */
const HZ_ADCODE_COUNTY: Record<string, string> = {
  '330502': '吴兴区',
  '330503': '南浔区',
  '330521': '德清县',
  '330522': '长兴县',
  '330523': '安吉县',
  '330509': '吴兴区',
}

/** 湖州大致经纬度范围，用于判断 polygon/circle 中心是否落在本地 */
const HZ_BBOX: [number, number, number, number] = [119.0, 30.1, 120.6, 31.3]

const HZ_CITY = '湖州市'

const uniqueBy = <T>(list: T[], keyOf: (item: T) => string) => {
  const seen = new Set<string>()
  return list.filter((item) => {
    const key = keyOf(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * 拆分区域描述：
 * - 支持 "温州市文成县"、"衢州市龙游县、常山县" 等混合写法
 * - 只有区县名时按浙江省区县表反查地市
 * - 认不出的原样归入「其他」，避免丢信息
 */
export function parseWarningAreaDesc(raw?: string | null): WarningAreaGroup[] {
  const text = String(raw || '').replace(/浙江省/g, '').trim()
  if (!text) return []

  const grouped = new Map<string, Set<string>>()
  const add = (city: string, county: string) => {
    if (!grouped.has(city)) grouped.set(city, new Set())
    grouped.get(city)!.add(county || '全市')
  }

  text
    .split(/[,，、;；\s\n\r]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const { city, county } = normalizeCountyToCity(part)
      add(city, county)
    })

  return Array.from(grouped, ([city, counties]) => ({ city, counties: Array.from(counties) }))
}

/** 合并多条预警的区域分组：同城合并且区县去重，用于悬浮汇总 */
export function mergeWarningAreas(groups: WarningAreaGroup[][]): WarningAreaGroup[] {
  const merged = new Map<string, Set<string>>()
  groups.forEach((list) => {
    list.forEach(({ city, counties }) => {
      if (!merged.has(city)) merged.set(city, new Set())
      counties.forEach((county) => merged.get(city)!.add(county))
    })
  })
  return Array.from(merged, ([city, counties]) => ({ city, counties: Array.from(counties) }))
}

/** 行政区码 → 湖州区县；不是湖州码返回空 */
function countiesFromGeocode(raw?: string | null): Array<{ city: string; county: string }> {
  return readAdcodes(raw)
    .map((code) => HZ_ADCODE_COUNTY[code.slice(0, 6)])
    .filter((county): county is string => Boolean(county))
    .map((county) => ({ city: HZ_CITY, county }))
}

/** polygon / circle 的中心是否落在湖州境内 */
function isInHuzhou(source: WarningAreaSource): boolean {
  const point = parsePolygonCenter(source.polygon) ?? parseCircleCenter(source.circle)
  if (!point) return false
  const [lon, lat] = point
  return lon >= HZ_BBOX[0] && lon <= HZ_BBOX[2] && lat >= HZ_BBOX[1] && lat <= HZ_BBOX[3]
}

/** 单条预警的归属：按 areaDesc → geocode → 几何中心 依次降级 */
function resolveSource(source: WarningAreaSource): Array<{ city: string; county: string }> {
  const byDesc = parseWarningAreaDesc(source.areaDesc)
  if (byDesc.length) {
    return uniqueBy(
      byDesc.flatMap(({ city, counties }) => counties.map((county) => ({ city, county }))),
      (item) => `${item.city}/${item.county}`,
    )
  }

  const byCode = countiesFromGeocode(source.geocode)
  if (byCode.length) return uniqueBy(byCode, (item) => `${item.city}/${item.county}`)

  if (isInHuzhou(source)) return [{ city: HZ_CITY, county: '全市' }]

  return []
}

/**
 * 汇总多条预警的区域分布：返回「市 / 区县 / 条数」。
 * 每条预警对同一地市只计 1 次，避免一条预警覆盖全市多个区县时重复累加。
 */
export function summarizeWarningAreas(sources: WarningAreaSource[]): WarningAreaStat[] {
  const cityCount = new Map<string, number>()
  const cityCounties = new Map<string, Set<string>>()

  sources.forEach((source) => {
    const hits = resolveSource(source)
    // 整条预警没有任何可识别区域时，按接口查询范围（湖州）记为全市
    if (!hits.length) {
      if (!cityCounties.has(HZ_CITY)) cityCounties.set(HZ_CITY, new Set())
      cityCounties.get(HZ_CITY)!.add('全市')
      cityCount.set(HZ_CITY, (cityCount.get(HZ_CITY) ?? 0) + 1)
      return
    }
    new Set(hits.map((hit) => hit.city)).forEach((city) => {
      cityCount.set(city, (cityCount.get(city) ?? 0) + 1)
    })
    hits.forEach(({ city, county }) => {
      if (!cityCounties.has(city)) cityCounties.set(city, new Set())
      cityCounties.get(city)!.add(county)
    })
  })

  return Array.from(cityCounties, ([city, counties]) => ({
    city,
    counties: Array.from(counties).sort(
      (a, b) => (COUNTY_ORDER.get(a) ?? 999) - (COUNTY_ORDER.get(b) ?? 999),
    ),
    count: cityCount.get(city) ?? 0,
  })).sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, 'zh-Hans-CN'))
}
