/**
 * 预警落点解析。
 *
 * 气象预警接口（/api/warningNow）的地理信息在 info.area 里，有三种形态：
 * - polygon：`"lat,lon lat,lon ..."` 或 `"lon lat lon lat ..."`，取外接框中心
 * - circle： `"半径 经度 纬度"`（个别厂商给 `半径 纬度 经度`），取圆心
 * - geocode：行政区码，精确到县级即可落到区县质心
 *
 * 三种都不给的时候返回 null，由调用方决定是否落区县质心兜底。
 */

/** 中国东部经纬度的大致区间，用来判断一对数字里哪个是经度 */
const LON_RANGE: [number, number] = [73, 136]
const LAT_RANGE: [number, number] = [3, 54]

const inRange = (value: number, range: [number, number]) => value >= range[0] && value <= range[1]

/** 把一对数字按区间判断成 [经度, 纬度]，判不出来返回 null */
function toLonLat(first: number, second: number): [number, number] | null {
  const firstIsLon = inRange(first, LON_RANGE) && inRange(second, LAT_RANGE)
  const secondIsLon = inRange(second, LON_RANGE) && inRange(first, LAT_RANGE)
  // 两者都像时，经度区间更窄（73~136）比纬度（3~54）更容易误判，优先取 firstIsLon
  if (firstIsLon && !secondIsLon) return [first, second]
  if (secondIsLon && !firstIsLon) return [second, first]
  if (firstIsLon) return [first, second]
  return null
}

/** 从字符串里抽数字：兼容 "120.1,30.8"、"120.1 30.8"、"120.1, 30.8" */
function readNumbers(raw: string): number[] {
  const matched = raw.match(/-?\d+(?:\.\d+)?/g)
  if (!matched) return []
  return matched.map(Number).filter((value) => Number.isFinite(value))
}

/** 行政区码统一成 12 位字符串，接口里可能是数字或 "330502,330503" */
export function readAdcodes(raw?: string | number | null): string[] {
  if (raw === null || raw === undefined) return []
  return String(raw)
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter((item) => /^\d{6,12}$/.test(item))
    .map((item) => (item.length >= 12 ? item.slice(0, 12) : `${item}${'0'.repeat(12 - item.length)}`))
}

/** polygon 的外接框中心；点太少或全越界时返回 null */
export function parsePolygonCenter(raw?: string | null): [number, number] | null {
  if (!raw) return null
  const numbers = readNumbers(String(raw))
  if (numbers.length < 4) return null

  const points: Array<[number, number]> = []
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const point = toLonLat(numbers[i], numbers[i + 1])
    if (point) points.push(point)
  }
  if (!points.length) return null

  let minLon = Infinity
  let maxLon = -Infinity
  let minLat = Infinity
  let maxLat = -Infinity
  points.forEach(([lon, lat]) => {
    if (lon < minLon) minLon = lon
    if (lon > maxLon) maxLon = lon
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  })
  return [(minLon + maxLon) / 2, (minLat + maxLat) / 2]
}

/** circle 的圆心：通常是「半径 经度 纬度」 */
export function parseCircleCenter(raw?: string | null): [number, number] | null {
  if (!raw) return null
  const numbers = readNumbers(String(raw))
  if (numbers.length < 3) return null
  // 标准格式是「半径 经度 纬度」，圆心从第 1 位开始；个别厂商省略半径时才回退到第 0 位
  const candidates: Array<[number, number]> = []
  for (let i = 1; i + 1 < numbers.length; i += 1) {
    const point = toLonLat(numbers[i], numbers[i + 1])
    if (point) candidates.push(point)
  }
  if (candidates.length === 0) {
    const first = toLonLat(numbers[0], numbers[1])
    if (first) candidates.push(first)
  }
  return candidates[0] ?? null
}

/** polygon 的完整环（经纬度）：预警区域填色用；点太少或全部越界时返回空数组 */
export function parsePolygonRing(raw?: string | null): Array<[number, number]> {
  if (!raw) return []
  const numbers = readNumbers(String(raw))
  if (numbers.length < 6) return []
  const ring: Array<[number, number]> = []
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const point = toLonLat(numbers[i], numbers[i + 1])
    if (point) ring.push(point)
  }
  return ring.length >= 3 ? ring : []
}

/**
 * circle 的圆心与半径：通常是「半径 经度 纬度」，半径一般按公里给。
 * 半径数值大于 500 时按期直接是米处理（个别厂商给米），避免画出几千公里的圆。
 */
export function parseCircle(raw?: string | null): { center: [number, number]; radiusMeters: number } | null {
  if (!raw) return null
  const numbers = readNumbers(String(raw))
  if (numbers.length < 3) return null
  // 第一个能判定成经纬度的数对就是圆心，它前面紧邻的数字即半径（「半径 经度 纬度」从第 1 位起试）
  for (let i = 1; i + 1 < numbers.length; i += 1) {
    const center = toLonLat(numbers[i], numbers[i + 1])
    if (!center) continue
    const radiusRaw = numbers[i - 1]
    const radiusMeters = Number.isFinite(radiusRaw) && radiusRaw > 0
      ? (radiusRaw > 500 ? radiusRaw : radiusRaw * 1000)
      : 10000
    return { center, radiusMeters }
  }
  // 没有半径前缀时退回第 0 位配对
  for (let i = 0; i + 1 < numbers.length; i += 1) {
    const center = toLonLat(numbers[i], numbers[i + 1])
    if (center) return { center, radiusMeters: 10000 }
  }
  return null
}
