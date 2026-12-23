import { get } from '@/api/index'
import type { HazardForecastResult } from '@/types/geohazard'
import dayjs from 'dayjs'

/**
 * 地质灾害气象风险预警（按日期取风险县列表）。
 * 走轻量（无签名）客户端请求 GET /api/hazard/forecast?date=YYYY-MM-DD。
 * 接口尚未部署或暂时不可用时降级为空风险列表，避免地质灾害页因此无法打开。
 */

/** 最近一次拉取是否失败，UI 可在需要时据此区分「无风险」与「拉取失败」 */
let lastFetchFailed = false

/** 最近一次 getHazardForecast 是否因接口/网络失败而走了空数据兜底 */
export function wasLastHazardForecastFailed(): boolean {
  return lastFetchFailed
}

/** 空数据兜底（保留原有发布时间格式，页面无数据时也可正常展示） */
function emptyForecast(date: string): HazardForecastResult {
  return {
    date,
    publishTime: `${dayjs(date).format('YYYY-MM-DD')} 16:00`,
    counties: [],
  }
}

export async function getHazardForecast(date: string): Promise<HazardForecastResult> {
  try {
    const res = await get<HazardForecastResult>(
      '/api/hazard/forecast',
      { date },
      { skipErrorHandler: true },
    )
    const data = res?.DS
    if (data && Array.isArray(data.counties)) {
      lastFetchFailed = false
      return data
    }
    lastFetchFailed = true
    return emptyForecast(date)
  } catch (error) {
    lastFetchFailed = true
    console.warn('[getHazardForecast] 风险预警接口不可用，使用空风险兜底', error)
    return emptyForecast(date)
  }
}
