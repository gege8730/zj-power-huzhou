import floodIcon from '@/assets/industry/flood.png'
import geohazardIcon from '@/assets/industry/geohazard.png'
import safetyIcon from '@/assets/industry/safety.png'
import cultureIcon from '@/assets/industry/culture.png'

/** 行业底座的一个行业项 */
export interface IndustryBaseItem {
  key: string
  label: string
  icon: string
}

/** 行业底座图标：山洪 / 地质 / 安全 / 文旅 */
export const INDUSTRY_ICONS = {
  flood: floodIcon,
  geohazard: geohazardIcon,
  safety: safetyIcon,
  culture: cultureIcon,
} as const

/** 行业项顺序与设计稿一致 */
export const INDUSTRY_BASE_ITEMS: IndustryBaseItem[] = [
  { key: 'flood', label: '山洪灾害', icon: INDUSTRY_ICONS.flood },
  { key: 'geohazard', label: '地质灾害', icon: INDUSTRY_ICONS.geohazard },
  { key: 'safety', label: '安全生产', icon: INDUSTRY_ICONS.safety },
  { key: 'culture', label: '文化旅游', icon: INDUSTRY_ICONS.culture },
]

/** 全部行业 key，用于「全选」与初始化 */
export const INDUSTRY_BASE_KEYS = INDUSTRY_BASE_ITEMS.map((item) => item.key)
