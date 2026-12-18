/**
 * 本地气象预警信号图标：替代接口 icon_url / icon_url2（smart.zj121.com 远程图）。
 * 图标按「灾种-等级」命名放在 src/assets/warning，等级取 info.severity（Red/Orange/Yellow/Blue）。
 * 灾种名以接口 info.disaName 为准，另收录同义写法；匹配不到时回退通用等级图。
 */
import type { WarningItem } from '@/store/warningStore'

const iconModules = import.meta.glob<string>('../assets/warning/*.png', {
  eager: true,
  import: 'default',
})

/** 本地图标表：key = `${灾种}-${等级}`，等级为 red/orange/yellow/blue */
const ICONS: Record<string, string> = {}
for (const [path, url] of Object.entries(iconModules)) {
  ICONS[path.split('/').pop()!.replace(/\.png$/, '')] = url
}

const SEVERITY_KEY: Record<string, string> = {
  red: 'red',
  orange: 'orange',
  yellow: 'yellow',
  blue: 'blue',
}

/** 灾种名 → 本地图标前缀（精确匹配优先） */
const TYPE_BY_NAME: Record<string, string> = {
  台风: 'typhoon',
  暴雨: 'rainstorm',
  大暴雨: 'rainstorm',
  特大暴雨: 'rainstorm',
  暴雪: 'snowstorm',
  大雪: 'snowstorm',
  中雪: 'snowstorm',
  小雪: 'snowstorm',
  寒潮: 'coldwave',
  大风: 'gale',
  雷雨大风: 'thunderstorm-gale',
  雷暴大风: 'thunderstorm-gale',
  雷电: 'thunder',
  高温: 'hightemp',
  干旱: 'drought',
  冰雹: 'hail',
  霜冻: 'frost',
  霾: 'haze',
  道路结冰: 'roadicing',
  低温: 'lowtemp',
  降温: 'lowtemp',
  大雾: 'fog',
  浓雾: 'fog',
  雾: 'fog',
  洪水: 'flood',
  山洪: 'flood',
  地质灾害: 'geological',
}

/** 关键词兜底：按顺序首个命中生效（长词在前，避免「大风」吃掉「雷暴大风」） */
const TYPE_BY_KEYWORD: Array<[string, string]> = [
  ['雷暴大风', 'thunderstorm-gale'],
  ['雷雨大风', 'thunderstorm-gale'],
  ['道路结冰', 'roadicing'],
  ['特大暴雨', 'rainstorm'],
  ['大暴雨', 'rainstorm'],
  ['暴雨', 'rainstorm'],
  ['暴雪', 'snowstorm'],
  ['台风', 'typhoon'],
  ['寒潮', 'coldwave'],
  ['高温', 'hightemp'],
  ['干旱', 'drought'],
  ['冰雹', 'hail'],
  ['霜冻', 'frost'],
  ['低温', 'lowtemp'],
  ['降温', 'lowtemp'],
  ['大雾', 'fog'],
  ['浓雾', 'fog'],
  ['洪水', 'flood'],
  ['山洪', 'flood'],
  ['地质', 'geological'],
  ['雷电', 'thunder'],
  ['大风', 'gale'],
  ['霾', 'haze'],
  ['雪', 'snowstorm'],
  ['雾', 'fog'],
  ['雨', 'rainstorm'],
]

function severityKey(severity?: string): string {
  return SEVERITY_KEY[String(severity || '').trim().toLowerCase()] ?? ''
}

/** 灾种名 → 图标前缀；识别不到返回空串 */
export function warningIconType(name?: string | null): string {
  const key = String(name || '').trim()
  if (!key) return ''
  if (TYPE_BY_NAME[key]) return TYPE_BY_NAME[key]
  const hit = TYPE_BY_KEYWORD.find(([word]) => key.includes(word))
  return hit ? hit[1] : ''
}

/**
 * 解析一条预警的本地图标 URL。
 * 精确「灾种-等级」→ 同灾种最高可用等级 → 通用等级图 → common-unknown，
 * 保证任何情况下都有图可显示，不再依赖远程 icon_url。
 */
export function resolveWarningIcon(item?: WarningItem | null): string {
  const type = warningIconType(item?.info?.disaName || item?.display_type_name)
  const level = severityKey(item?.info?.severity)
  if (type && level && ICONS[`${type}-${level}`]) return ICONS[`${type}-${level}`]
  if (type) {
    const fallback = ['red', 'orange', 'yellow', 'blue'].find((k) => ICONS[`${type}-${k}`])
    if (fallback) return ICONS[`${type}-${fallback}`]
  }
  if (level && ICONS[`common-${level}`]) return ICONS[`common-${level}`]
  return ICONS['common-unknown'] ?? ''
}
