import type { HazardForecastResult } from '@/types/geohazard'
import dayjs from 'dayjs'

/**
 * 地质灾害气象风险预警（按日期取风险县列表）。
 *
 * 后端接口尚未提供，当前统一返回空数据 —— 页面按「当前暂无风险」状态渲染。
 * 接口就绪后把实现换成下面这行即可（axios 拦截器已统一处理登录态与错误提示）：
 *
 *   return get<HazardForecastResult>('/api/hazard/forecast', { date })
 */
export async function getHazardForecast(date: string): Promise<HazardForecastResult> {
  return {
    date,
    publishTime: `${dayjs(date).format('YYYY-MM-DD')} 16:00`,
    counties: [],
  }
}
