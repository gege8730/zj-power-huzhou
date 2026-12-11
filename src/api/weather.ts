import { get, post } from './index'
import { get as signedGet, post as signedPost } from './request'

/** 众创平台签名接口的水果前缀（短临/短期/重要天气） */
const SIG_PREFIX = '/SJFW20261020110628'

/** 短临预报（未来 3 小时）：走带签名的公网 zjcloud-gw */
export function getThreeHourWea(params: { areaCode: string }) {
    return signedPost(`${SIG_PREFIX}/getThreeHourWea`, params)
}

/** 短期预报：走带签名的公网 zjcloud-gw */
export function getShortWea(params: { areaCode: string }) {
    return signedPost(`${SIG_PREFIX}/getShortWea`, params)
}

/** 重要气象信息（重要天气文本）：走带签名的公网 zjcloud-gw */
export function getImpWea(params: { areaCode: string }) {
    return signedPost(`${SIG_PREFIX}/getImpWea`, params)
}

/** 预警发布情况统计（省/市/县三级）：GET 请求，走带签名的公网 zjcloud-gw */
export function getWarningReleaseStatistics(params: { areaCode: string }) {
    return signedGet('/WARNING_SIGNAL/getWarningReleaseStatistics', params)
}

/**
 * 浙江省范围生效的预警信号（含行业预警：地质 / 山洪 / 内涝 …）。
 * POST 走带签名的公网 zjcloud-gw；返回的 DS 与 /api/warningNow 同源，
 * 每条的经纬度信息在 info.area（polygon / circle / geocode），可直接用于地图落点。
 *
 * @param alarmType 类型编码；不传表示不限类型（一次取回全部灾种，前端再按灾种名分类）
 */
export function getEffectiveWarningSignals(params: {
    alarmType?: number
    inCludeCancel?: boolean
    isChildren?: boolean
    includeExternal?: boolean
} = {}) {
    return signedPost('/WARNING_SIGNAL/getEffectiveWarningSignals', params)
}

/**
 * 城镇天气数据文件列表（气象信息快报 / 电力中长期预报）。
 * 注意：接口虽是 POST，但参数必须放在 query 上，放 body 会报 -7002「模块不能为空」；
 * 签名里的 params 取同一组 query，body 为空串。
 */
export function getHzTownFile(params: { module: string; page?: number; rows?: number }) {
    return signedPost(`${SIG_PREFIX}/getHZtownFile`, undefined, { params })
}
/** 获取要素时间轴 */
export function getTimeList(params: { ncType: string; ele: string; startTime:string; endTime:string;}) {
    return post('/api/listDataByTimeRange', params)
}
/** 获取要素文件内容 */
export function getDataFile(params: { filePath: string; region: string;}) {
    return get('/api/getDataFile', params)
}
/**获取相似日 */
export function hzSmailDay(params: { type: string;}) {
    return get('/api/hzSmailDay', params)
}
/**获取短期预报 */
export function getDqByHz() {
    return get('/api/getDqByHz')
}
/**七天预报：走带签名的公网 zjcloud-gw */
export function getLongWea(params: { areaCode: string }) {
    return signedPost(`${SIG_PREFIX}/getLongWea`, params)
}
/**七天预报（湖州市）：areaCode=330500 */
export function getLongWeaHz() {
    return getLongWea({ areaCode: '330500' })
}
/**获取雷达 */
export function radarList(params: { begintime: string;endtime: string;}) {
    return get('/api/radarList', params)
}
/**获取地闪 */
export function getThunderList(params: { litCity: string;}) {
    return get('/api/thunderList', params)
}
/**获取当前气象预警（areaCode 为 12 位行政区码，如 330500000000；area 为兼容旧调用的中文区域名） */
export function getWarn(params: { area?: string; areaCode?: string }) {
    return get('/api/warningNow', params)
}
/**获取色标配置 */
export function seBiaoByCategory(params: { category: string;}) {
    return get('/api/seBiaoByCategory', params)
}
/**获取短临告警 */
export function getShortTermWarning(params: { time: string; adminCode: string; }) {
    return post('/api/strongconv/townShortWarning', params)
}
/**获取输电线路覆冰分布图 */
export function getElectricLine() {
    return get('/api/hzElectricLine')
}
/**获取台风报告单 */
export function getTyphoonReportList() {
    return get('/api/typhoon/report/list')
}
