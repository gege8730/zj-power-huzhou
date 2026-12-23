import { download, get } from './request'

/** 浙江省 FY4B 卫星辐射数据产品服务号 */
const FY4B_PREFIX = '/SJFW20261119001824'

/** 服务端返回的文件项（与 SCMOC 系列同构） */
export interface Fy4bGridFile {
  filePath: string
  level: number
  prodCode: string
  /** 观测时间 yyyyMMddHHmmss */
  ptime: string
  validTime: number
}

export interface Fy4bFileListParams {
  /** 产品编码：辐射 FY4B_SSR_SSI */
  prodCode: string
  startTime?: string
  endTime?: string
  limitCnt?: number
  dataType?: 'png'
  dataFormat?: 'json'
}

/** 按时间段查询 FY4B 网格要素文件列表 */
export async function getFy4bGridFileList(params: Fy4bFileListParams) {
  return get<Fy4bGridFile[]>(
    `${FY4B_PREFIX}/getSateFy4bAgriL2GlbOfGridEleTimeListByTimeRange`,
    params,
  )
}

/** 根据 ptime + filePath 获取灰度图（PNG） */
export async function downloadFy4bGridFile(params: { ptime: string; filePath: string }) {
  return download(`${FY4B_PREFIX}/getSateFy4bAgriL2GlbOfGetFile`, params)
}

/** 辐射站点数据服务号 */
const STA_PREFIX = '/SJFW20261112184046'

/** 按开始/结束时间返回辐射资料时次（yyyyMMddHHmmss，从早到晚） */
export async function getStaRadiationTimeList(params: { startTime: string; endTime: string }) {
  return get<string[]>(`${STA_PREFIX}/getStaEleTimeListByTimeRange`, params)
}

/** 辐射站点：市编码含下属区县，区县编码只返回本级 */
export interface StaRadiationItem {
  Station_Id_C: string
  Station_Name: string
  Lat: string
  Lon: string
  Admin_Code_CHN: string
  Datetime: string
  /** 辐射值（W/㎡） */
  V14311: string
}

/** 按时次 + 行政编码返回辐射站点数据 */
export async function getStaRadiationByTime(params: { ptime: string; adminCode: string }) {
  return get<StaRadiationItem[]>(`${STA_PREFIX}/getStaEleByTime`, params)
}

/** NAFP 系列（EC / SCMOC）预报文件：validTime 为预报时效（小时），有效时间 = ptime + validTime */
export interface NafpGridFile {
  filePath: string
  level: number
  prodCode: string
  /** 起报时间 yyyyMMddHHmmss */
  ptime: string
  /** 预报时效（小时） */
  validTime: number
}

/** EC 预报文件：本产品 3 小时间隔 */
export type EcGridFile = NafpGridFile

/** NAFP 预报文件列表查询参数：接口默认只返回很少条数，分页/时间窗都要显式传 */
export interface NafpFileListParams {
  prodCode: string
  /** 起报时间范围（yyyyMMddHHmmss），按 ptime 过滤；不传只返回最新起报时次 */
  startTime?: string
  endTime?: string
  /** 返回条数上限（接口上限小于 2000，常用 1000） */
  limitCnt?: number
}

/** SCMOC 云量预报文件：本产品 1 小时间隔 */
export type ScmocCloudFile = NafpGridFile

/** 欧洲EC 辐射预报数据服务号 */
const EC_PREFIX = '/SJFW20261119001224'

/** 按产品编码查询 EC 预报文件列表（该产品只返回当前起报时次的一串时效） */
export async function getEcRadiationFileList(params: NafpFileListParams) {
  return get<EcGridFile[]>(`${EC_PREFIX}/getNafpEcmfHresBehzOfGridEleTimeListByTimeRange`, params)
}

/** 按 ptime + filePath 取 EC 产品图 */
export async function downloadEcRadiationFile(params: { ptime: string; filePath: string }) {
  return download(`${EC_PREFIX}/getNafpEcmfHresBehzOfGetFile`, params)
}

/** SCMOC 云量预报数据服务号 */
const SCMOC_PREFIX = '/SJFW20261027105726'

/** 按产品编码查询 SCMOC 云量预报文件列表（同样只返回当前起报时次的一串时效） */
export async function getScmocCloudFileList(params: NafpFileListParams) {
  return get<ScmocCloudFile[]>(`${SCMOC_PREFIX}/getNafpNwfdScmocOfGridEleTimeListByTimeRange`, params)
}

/** 按 ptime + filePath 取 SCMOC 云量产品图 */
export async function downloadScmocCloudFile(params: { ptime: string; filePath: string }) {
  return download(`${SCMOC_PREFIX}/getNafpNwfdScmocOfGetFile`, params)
}

/** 浙江省级区域风能太阳能短期预报（WSP）数据服务号 */
const WSP_PREFIX = '/SJFW20261112180556'

/** WSP 产品文件（同样只有 ptime + validTime + filePath） */
export type WspGridFile = NafpGridFile

/**
 * 按产品编码查询 WSP 产品文件列表。
 * 产品编码 = 要素 + 步长后缀，例如 TCC_1HOR（总云，逐小时）、SWDOWN_15MIN（总辐射，逐 15 分钟）。
 */
export async function getWspProductFileList(params: NafpFileListParams) {
  return get<WspGridFile[]>(`${WSP_PREFIX}/getSevpNwprWspEnergyOfGridEleTimeListByTimeRange`, params)
}

/** 按 ptime + filePath 取 WSP 产品图 */
export async function downloadWspProductFile(params: { ptime: string; filePath: string }) {
  return download(`${WSP_PREFIX}/getSevpNwprWspEnergyOfGetFile`, params)
}
