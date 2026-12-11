import { download, get } from './request'

/** 调试：统一打印 SCMOC 接口的请求参数与返回结果（仅开发环境，生产静默） */
function logScmocResponse(name: string, params: object, result: unknown) {
  if (!import.meta.env.DEV) return
  console.groupCollapsed(`[SCMOC接口返回] ${name}`)
  console.log('请求参数:', params)
  console.log('返回结果:', result)
  console.groupEnd()
}

export interface ScmocGridFile {
  filePath: string
  level: number
  prodCode: string
  ptime: string
  validTime: number
}

interface ScmocGridFileListParams {
  prodCode: string
  startTime?: string
  endTime?: string
  limitCnt: number
  dataType: 'png'
  dataFormat: 'json'
}

export async function getScmocGridFileList(params: ScmocGridFileListParams) {
  const response = await get<ScmocGridFile[]>(
    '/SJFW20261027105726/getNafpNwfdScmocOfGridEleTimeListByTimeRange',
    params,
  )
  logScmocResponse('1 文件列表 getNafpNwfdScmocOfGridEleTimeListByTimeRange', params, response)
  return response
}

export async function downloadScmocGridFile(params: Pick<ScmocGridFile, 'ptime' | 'filePath'>) {
  const blob = await download(
    '/SJFW20261027105726/getNafpNwfdScmocOfGetFile',
    params,
  )
  logScmocResponse('2 取PNG getNafpNwfdScmocOfGetFile', params, {
    type: blob.type,
    size: blob.size,
    blob,
  })
  return blob
}

/** GRB_BJT_PLUS 实况网格产品文件项（暴雨 RAIN / 大风 WIND） */
export interface GrbGridFile {
  filePath: string
  level: number
  prodCode: string
  ptime: string
  validTime: number
}

interface GrbGridFileListParams {
  /** 产品编码：RAIN（暴雨）/ WIND（大风） */
  prodCode: string
  /** 开始时间 yyyyMMddHHmmss */
  startTime?: string
  /** 结束时间 yyyyMMddHHmmss */
  endTime?: string
  limitCnt: number
  dataType: 'png'
  dataFormat: 'json'
}

/** GRB_BJT_PLUS 实况网格产品-按时间段要素查询数据列表 */
export async function getGrbGridFileList(params: GrbGridFileListParams) {
  const response = await get<GrbGridFile[]>(
    '/SJFW20261105153611/getZjcarasGrbBjtPlusOfGridEleTimeListByTimeRange',
    params,
  )
  logScmocResponse('GRB 文件列表 getZjcarasGrbBjtPlusOfGridEleTimeListByTimeRange', params, response)
  return response
}

/** GRB_BJT_PLUS 实况网格产品-根据路径获取灰度图（PNG） */
export async function downloadGrbGridFile(params: Pick<GrbGridFile, 'ptime' | 'filePath'>) {
  const blob = await download(
    '/SJFW20261105153611/getZjcarasGrbBjtPlusOfGetFile',
    params,
  )
  logScmocResponse('GRB 取灰度图 getZjcarasGrbBjtPlusOfGetFile', params, {
    type: blob.type,
    size: blob.size,
  })
  return blob
}

/**
 * 强对流告警（预报）要素编码。
 * 综合 CONV-RISK-LEV / 暴雨 RAT-LEV / 大风 SMG-LEV / 雷电 SSM-LEV / 冰雹 HAIL-LEV。
 */
export type ConvectionAlarmEle = 'CONV-RISK-LEV' | 'RAT-LEV' | 'SMG-LEV' | 'SSM-LEV' | 'HAIL-LEV'

/**
 * 强对流告警-按要素返回一周内的起报时间。
 * DS 为起报时间字符串数组（yyyyMMddHHmmss），按时间倒序。
 */
export async function getConvectionAlarmPtimeList(params: { ele: ConvectionAlarmEle }) {
  const response = await get<string[]>(
    '/SJFW20261112151226/getConvectionWeatherPtimeList',
    params,
  )
  logScmocResponse('强对流告警 1 起报时间 getConvectionWeatherPtimeList', params, response)
  return response
}

/** 强对流告警-返回某要素在指定起报时间下的时效列表（不传 ptime 则取最新起报时间） */
export async function getConvectionAlarmValidTimeList(params: {
  ele: ConvectionAlarmEle
  ptime?: string
}) {
  const response = await get<any[]>(
    '/SJFW20261112151226/getConvectionWeatherValidTimeList',
    params,
  )
  logScmocResponse('强对流告警 2 时效列表 getConvectionWeatherValidTimeList', params, response)
  return response
}

/** 强对流告警-按要素、起报时间和时效返回告警地区（等级 0 不返回） */
export async function getConvectionAlarmList(params: {
  ele: ConvectionAlarmEle
  /** 起报时间（北京时 yyyyMMddHHmmss） */
  ptime: string
  /** 时效，单位分钟 */
  validTime: number
}) {
  const response = await get<any[]>(
    '/SJFW20261112151226/getConvectionWeatherAlarmList',
    params,
  )
  logScmocResponse('强对流告警 3 告警地区 getConvectionWeatherAlarmList', params, response)
  return response
}

/**
 * 强对流告警（实况）-按要素返回一周内的时间。
 * DS 为实况时间字符串数组（yyyyMMddHHmmss），按时间倒序。
 */
export async function getConvectionLivePtimeList(params: { ele: ConvectionAlarmEle }) {
  const response = await get<string[]>(
    '/SJFW20261112151226/getConvectionWeatherLivePtimeList',
    params,
  )
  logScmocResponse('强对流告警-实况 1 时间列表 getConvectionWeatherLivePtimeList', params, response)
  return response
}

/** 强对流告警（实况）-按要素、实况时间返回告警地区（等级 0 不返回，等级 1 及以上返回） */
export async function getConvectionLiveAlarmList(params: {
  ele: ConvectionAlarmEle
  /** 实况时间（北京时 yyyyMMddHHmmss） */
  ptime: string
}) {
  const response = await get<any[]>(
    '/SJFW20261112151226/getConvectionWeatherLiveAlarmList',
    params,
  )
  logScmocResponse('强对流告警-实况 2 告警地区 getConvectionWeatherLiveAlarmList', params, response)
  return response
}

/**
 * 雷电资料-按开始/结束时间返回雷电时次。
 * 注意：接口只返回有雷电记录的时次，且实际返回顺序是倒序，使用前需要自行排序。
 */
export async function getThunderPtimeList(params: {
  /** 开始时间，北京时 yyyyMMddHHmmss */
  startTime: string
  /** 结束时间，北京时 yyyyMMddHHmmss */
  endTime: string
  dataFormat?: 'json'
  /** 限制条数，接口默认 10 */
  limitCnt?: number
}) {
  const response = await get<string[]>(
    // 雷电时次换到新服务：baseURL 已含 /sph-main/zjcloud-gw，这里只写服务号目录 + 方法名
    '/SJFW20261112181446/getStaThunderEleTimeListByTimeRange',
    params,
  )
  logScmocResponse('雷电 1 时次 getStaThunderEleTimeListByTimeRange', params, response)
  return response
}

/** 雷达图像文件项（getRadarImgList 返回的 DS.DS 元素） */
export interface RadarImageItem {
  FileFormat: string
  /** 纯文件名，形如 Z9571_20261113011200Z_COMP_00_COMP_S_MAX.png；取图时直接传它 */
  FileName: string
  /** UTC 时间，形如 20261113011200Z，展示时需要 +8 小时换成北京时 */
  FileTime: string
  Type: string
  /** 对象存储相对路径，形如 MAX/xxx.png；直接传给 getRadarFile 会 404 */
  Url: string
}

/** 雷达产品类型：服务端目前只认这一种，其他取值都返回 500 */
export const RADAR_IMAGE_DATATYPE = 'RADA_L3_MST_ZJJXH_MAX_PNG'

interface RadarImageListPayload {
  DS: RadarImageItem[]
  ProductCategory: string
  RetrunCode: number
  RetrunMessage: string
}

/**
 * 雷达图像文件列表。
 *
 * 两个坑（已实测）：
 * 1. 真实数组在 DS.DS 里（双层嵌套，内层键名也是 DS），不是 DS 本身；
 * 2. startTime / endTime 实际不生效，服务端固定返回最近 21 帧（约 1 小时，3 分钟一帧）。
 */
export async function getRadarImgList(params: {
  datatype: string
  /** 开始时间 yyyyMMddHHmmss（服务端目前不生效，仍按文档传） */
  startTime: string
  /** 结束时间 yyyyMMddHHmmss（服务端目前不生效，仍按文档传） */
  endTime: string
}) {
  const response = await get<RadarImageListPayload>(
    '/SJFW20260730104839/getRadarImgList',
    params,
  )
  logScmocResponse('雷达 1 文件列表 getRadarImgList', params, response)
  return response
}

/**
 * 雷达图像文件（4000×4000 带透明通道的 PNG）。
 * filePath 必须是 FileName（纯文件名），传 Url（MAX/xxx.png）会返回 404。
 */
export async function downloadRadarFile(params: { filePath: string }) {
  const blob = await download('/SJFW20260730104839/getRadarFile', params)
  logScmocResponse('雷达 2 取PNG getRadarFile', params, {
    type: blob.type,
    size: blob.size,
  })
  // responseType 是 blob，服务端出错时返回的 JSON 也会被当成 blob 返回，
  // 这里挡一下，避免把错误 JSON 当图片贴到地图上
  if (!blob.type.startsWith('image/')) {
    throw new Error('雷达图片获取失败')
  }
  return blob
}

/** 雷达外推要素：组合反射率 Cref（值域 6-180，时次间隔 6 分钟） */
export const RADAR_FORECAST_PROD_CODE = 'Cref'

/** 雷达外推产品文件项（getRadaForBehzCrefOfGridEleTimeListByTimeRange 返回的 DS 元素） */
export interface RadarForecastFile {
  filePath: string
  prodCode: string
  /** 起报时次，北京时 yyyyMMddHHmmss */
  ptime: string
  /** 预报时效（分钟），Cref 间隔 6 分钟 */
  validTime: number
  level?: number
}

interface RadarForecastFileListParams {
  /** 要素名，目前只有 Cref */
  prodCode: string
  /** 开始时间 yyyyMMddHHmmss */
  startTime?: string
  /** 结束时间 yyyyMMddHHmmss */
  endTime?: string
  /** 最大返回条数，默认 50 */
  limitCnt?: number
  /** 预报时效 */
  validTime?: number
  dataFormat?: 'json'
}

/** 雷达外推产品-按时间段要素查询数据列表 */
export async function getRadarForecastFileList(params: RadarForecastFileListParams) {
  const response = await get<RadarForecastFile[]>(
    '/SJFW20260920145655/getRadaForBehzCrefOfGridEleTimeListByTimeRange',
    params,
  )
  logScmocResponse('雷达外推 1 文件列表 getRadaForBehzCrefOfGridEleTimeListByTimeRange', params, response)
  return response
}

/**
 * 雷达外推产品-根据路径获取灰度图。
 *
 * 两个坑（按接口文档）：
 * 1. filePath 与 ptime 都是必填，缺一个都取不到图；
 * 2. filePath 里的 "/" 要换成 "@"（服务端约定），这里统一转好再发请求。
 */
export async function downloadRadarForecastFile(params: { filePath: string; ptime: string }) {
  const requestParams = {
    ...params,
    filePath: params.filePath.replace(/\//g, '@'),
  }
  const blob = await download(
    '/SJFW20260920145655/getRadaForBehzCrefOfGetFile',
    requestParams,
  )
  logScmocResponse('雷达外推 2 取灰度图 getRadaForBehzCrefOfGetFile', requestParams, {
    type: blob.type,
    size: blob.size,
  })
  // responseType 是 blob，服务端出错时返回的 JSON 也会被当成 blob，
  // 这里挡一下，避免把错误 JSON 当 PNG 送去解析
  if (!blob.type.startsWith('image/')) {
    throw new Error('雷达外推图片获取失败')
  }
  return blob
}

/** 雷电资料单条记录 */
export interface ThunderEleItem {
  /** 发生时间，形如 2026-11-12 05:32:23 */
  Datetime?: string
  Lat?: string | number
  Lon?: string | number
  /** 雷电流强度：正数为正闪，负数为负闪 */
  Lit_Current?: string | number
  Lit_Prov?: string
  Lit_City?: string
  Lit_Cnty?: string
  /** 雷电类型：1 为地闪，其余（含 0）按云闪处理 */
  V73001?: string | number
  Admin_Code_CHN?: string
  [key: string]: any
}

/**
 * 雷电资料-按一个时次和行政编码返回雷电记录。
 * 市级编码（末两位 00）只返回本级的落点，跨市记录需传 330000。
 */
export async function getThunderEleByTime(params: {
  /** 时次，北京时 yyyyMMddHHmmss */
  ptime: string
  /** 行政编码，6 位 */
  adminCode: string
  dataFormat?: 'json'
}) {
  const response = await get<ThunderEleItem[]>(
    // 与雷电时次同属新服务；旧目录 /surfstationThunder 已返回 401
    '/SJFW20261112181446/getStaThunderEleByTime',
    params,
  )
  logScmocResponse('雷电 2 雷电记录 getStaThunderEleByTime', params, response)
  return response
}
