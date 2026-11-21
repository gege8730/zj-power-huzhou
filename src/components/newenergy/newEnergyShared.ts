import type { WeatherGridJson } from '@zjqx/gridfield'

/** 辐射色标（0~1200 W/㎡），与首页/评估页的辐射配色保持同一色系 */
export const RADIATION_STOPS = [
  { value: 0, color: '#1f5fbf' },
  { value: 100, color: '#2b7ad4' },
  { value: 200, color: '#3a9bdb' },
  { value: 300, color: '#45bcd2' },
  { value: 400, color: '#63cfb4' },
  { value: 500, color: '#9adf97' },
  { value: 600, color: '#cfe883' },
  { value: 700, color: '#f2e270' },
  { value: 800, color: '#f8c75c' },
  { value: 900, color: '#f3a544' },
  { value: 1000, color: '#e97b30' },
  { value: 1100, color: '#db4a1f' },
  { value: 1200, color: '#bb1d10' },
]

/**
 * 总云量色标（0~10 成）：白 → 深灰的十级灰阶，与省平台云量色标一致。
 * 每一级覆盖 1 成，颜色取自设计稿色标条（自上而下 90 → 255 灰）。
 */
export const CLOUD_STOPS = [
  { value: 0, color: '#ffffff' },
  { value: 1, color: '#f0f0f0' },
  { value: 2, color: '#e6e6e6' },
  { value: 3, color: '#d2d2d2' },
  { value: 4, color: '#bebebe' },
  { value: 5, color: '#aaaaaa' },
  { value: 6, color: '#969696' },
  { value: 7, color: '#828282' },
  { value: 8, color: '#6e6e6e' },
  { value: 9, color: '#5a5a5a' },
]

/** 云量色标的分级上限：湿度场 0~10 成，等值线画在 1~9 成 */
export const CLOUD_CONTOUR_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

/**
 * 百分比色标（0~100 %）：与云量色标同一套十级灰阶，每级 10%。
 * WSP 系列的云量产品给的是百分数，色标条与设计稿一致（白 255 → 灰 90）。
 */
export const PERCENT_STOPS = [
  { value: 0, color: '#ffffff' },
  { value: 10, color: '#f0f0f0' },
  { value: 20, color: '#e6e6e6' },
  { value: 30, color: '#d2d2d2' },
  { value: 40, color: '#bebebe' },
  { value: 50, color: '#aaaaaa' },
  { value: 60, color: '#969696' },
  { value: 70, color: '#828282' },
  { value: 80, color: '#6e6e6e' },
  { value: 90, color: '#5a5a5a' },
]

/** 百分比色标的等值线级别：10% 一档 */
export const PERCENT_CONTOUR_LEVELS = [10, 20, 30, 40, 50, 60, 70, 80, 90]

/** 色标模式：决定地图填色/等值线与右侧色标的配色 */
export type ColorMode = 'radiation' | 'cloud' | 'percent'

/** 地区选择：点击后地图定位到对应范围 */
export const REGION_OPTIONS = [
  { key: 'huzhou', name: '湖州', countyName: '' },
  { key: 'changxing', name: '长兴', countyName: '长兴县' },
  { key: 'anji', name: '安吉', countyName: '安吉县' },
  { key: 'wuxing', name: '吴兴', countyName: '吴兴区' },
  { key: 'nanxun', name: '南浔', countyName: '南浔区' },
] as const

export type RegionKey = (typeof REGION_OPTIONS)[number]['key']

/** 格点场范围（略大于湖州市界，靠裁边裁剪到边界内） */
export const GRID_EXTENT = {
  west: 119.0,
  east: 120.48,
  south: 30.28,
  north: 31.3,
}

const GRID_NX = 74
const GRID_NY = 62

/**
 * 生成辐射格点场：南高北低 + 若干波瓣，随小时/日期轻微变化。
 * 没有实时辐射格点接口，这里用确定性算法生成，保证每次渲染一致、可复现。
 */
export function buildRadiationGrid(hour: number, dayOffset = 0): WeatherGridJson {
  const { west, east, south, north } = GRID_EXTENT
  const lonStep = (east - west) / (GRID_NX - 1)
  const latStep = (north - south) / (GRID_NY - 1)
  const phase = (hour % 24) * 0.22 + dayOffset * 0.6

  const values: number[] = []
  for (let row = 0; row < GRID_NY; row += 1) {
    // 行序 south -> north（与卫星灰度图解析结果的行序一致）
    const lat = south + row * latStep
    const southRate = (lat - south) / (north - south)
    for (let col = 0; col < GRID_NX; col += 1) {
      const lon = west + col * lonStep
      let value = 480 - southRate * 232
      value += 34 * Math.sin((lon - west) * 7.6 + phase)
      value += 20 * Math.cos((lat - south) * 10.5 - phase * 0.8)
      value += 13 * Math.sin((lon + lat) * 4.4 + phase * 0.5)
      values.push(Math.round(value * 10) / 10)
    }
  }

  return {
    element: 'RAD',
    fileName: '',
    title: '',
    reportTime: '',
    nx: GRID_NX,
    ny: GRID_NY,
    startLon: west,
    endLon: east,
    startLat: south,
    endLat: north,
    lonStep,
    latStep,
    v: values,
  }
}
