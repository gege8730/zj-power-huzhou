import { get as signedGet } from './request'

/**
 * 众创平台「行业风险点」接口前缀。
 * 与预警类接口（SJFW20261020110628）不是同一批，路径里的 SJFW 段由平台分配。
 * 注意：这两个接口**只支持 GET**，用 POST 会返回 -1001「请求方法不支持: POST」。
 */
const SIG_PREFIX = '/SJFW20260630162529'

/** 查询行业领域列表：返回 id（行业 ID）+ sectorName（行业名称）+ sort */
export function getIndustrySectors() {
  return signedGet(`${SIG_PREFIX}/getQJDsectors`)
}

/**
 * 查询行业风险点：一次返回全省全部行业的点（实测 8.2 万条 / 约 8MB，后端不接受
 * industrySectorId、regionCode 等服务端过滤参数），所以由前端按行业 ID 与湖州区划码筛选。
 * 单次响应约 5–6 秒，这里把超时放宽到 30 秒，避免默认 15s 被掐断。
 */
export function getIndustryWarnPoints() {
  return signedGet(`${SIG_PREFIX}/getQJDwarnPoints`, undefined, { timeout: 30000 })
}
