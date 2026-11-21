/**
 * SCMOC 产品 PNG 数据解码。
 *
 * 格式约定：
 * - 首个像素：R = 数据区起始行，G + B × 255 = 头部长度（Base64 字符数）
 * - 头部区：从第 2 个像素起，RGB 值按自定义 Base64 表映射成字符串，
 *   解码后得到 URI 转义的 JSON 元数据
 * - 数据区：R + G × 255 + B × 65025 还原要素值，RGBA 全 255 为无效值
 *
 * 数据区行序为「北 → 南」，这里统一翻转为项目内约定的「南 → 北」，
 * 与网格接口返回的 startLat / endLat 顺序保持一致。
 */

export interface ScmocPngMeta {
  /** 是否为 UV 风场数据 */
  uvWind: boolean
  /** 数据缩放系数 */
  scaleFactor: number
  /** 数据偏移量 */
  addOffset: number
  /** 网格经度个数 */
  width: number
  /** 网格纬度个数 */
  height: number
  sLon: number
  eLon: number
  sLat: number
  eLat: number
  lonStep: number
  latStep: number
}

export interface ScmocPngGrid {
  meta: ScmocPngMeta
  /** 要素值，行序为南 → 北 */
  values: Float32Array
  /** uvWind 为 true 时的 u 分量 */
  u?: Float32Array
  /** uvWind 为 true 时的 v 分量 */
  v?: Float32Array
}

/** 无效值标记，与网格接口的缺测值保持一致 */
export const SCMOC_PNG_MISSING_VALUE = 999999

/** 解码后数值的哨兵上限：真实要素值域（降水 mm / 风速 m/s / dBZ / 概率 %）都远小于 9999，
 *  达到或超过该值的格子是产品侧的越界/缺测填充（SCMOC 系列用 9999），统一归为缺测 */
const SCMOC_PNG_INVALID_THRESHOLD = 9999

/** 自定义 Base64 字符映射表：A-Z、a-z、0-9、+、/、= */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='

/**
 * 解析 SCMOC 产品 PNG，返回元数据与要素值。
 * 概率产品为 0-100 的百分数，确定性产品为 -1（不出现）/ 正数编码（出现）。
 */
export async function parseScmocPngData(blob: Blob): Promise<ScmocPngGrid> {
  const { width, height, data } = await readPixels(blob)
  const startRow = data[0]
  const headerLength = data[1] + data[2] * 255
  if (startRow < 1 || headerLength <= 0) {
    throw new Error('PNG 头部信息无效')
  }

  const meta = decodeMeta(readHeaderChars(data, width, startRow, headerLength))
  if (!meta.width || !meta.height || !meta.scaleFactor) {
    throw new Error('PNG 元数据缺少网格信息')
  }

  const size = meta.width * meta.height
  const dataOffset = startRow * width
  if (dataOffset + size > width * height) {
    throw new Error('PNG 数据区长度不足')
  }

  const values = new Float32Array(size)
  const u = meta.uvWind ? new Float32Array(size) : null
  const v = meta.uvWind ? new Float32Array(size) : null
  const scale = meta.scaleFactor * 100

  for (let index = 0; index < size; index++) {
    const offset = (dataOffset + index) * 4
    const r = data[offset]
    const g = data[offset + 1]
    const b = data[offset + 2]
    const a = data[offset + 3]
    // 数据区行序为北 → 南，输出翻转为南 → 北
    const row = Math.floor(index / meta.width)
    const target = (meta.height - 1 - row) * meta.width + (index % meta.width)

    if (r === 255 && g === 255 && b === 255 && a === 255) {
      values[target] = SCMOC_PNG_MISSING_VALUE
      if (u && v) {
        u[target] = SCMOC_PNG_MISSING_VALUE
        v[target] = SCMOC_PNG_MISSING_VALUE
      }
      continue
    }

    if (u && v) {
      const uValue = (r + g * 255) / scale - meta.addOffset
      const vValue = (b + a * 255) / scale - meta.addOffset
      u[target] = uValue
      v[target] = vValue
      values[target] = Math.hypot(uValue, vValue)
      continue
    }

    const rawValue = (r + g * 255 + b * 65025) / scale - meta.addOffset
    // 产品侧的缺测填充不是纯白，而是数值 9999（SCMOC 系列），统一归为缺测
    values[target] = rawValue >= SCMOC_PNG_INVALID_THRESHOLD ? SCMOC_PNG_MISSING_VALUE : rawValue
  }

  const grid: ScmocPngGrid = { meta, values }
  if (u && v) {
    grid.u = u
    grid.v = v
  }
  return grid
}

/** 读出 PNG 全部像素，禁用色彩空间转换以保证 RGB 值原样保留 */
async function readPixels(blob: Blob) {
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })

  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('无法创建画布解析 PNG')

    context.drawImage(bitmap, 0, 0)
    const imageData = context.getImageData(0, 0, bitmap.width, bitmap.height)
    return { width: bitmap.width, height: bitmap.height, data: imageData.data }
  } finally {
    bitmap.close()
  }
}

/** 头部区每个像素贡献 3 个 Base64 字符，按头部长度截断 */
function readHeaderChars(
  data: Uint8ClampedArray,
  width: number,
  startRow: number,
  headerLength: number,
) {
  const end = startRow * width
  let encoded = ''
  for (let index = 1; index < end && encoded.length < headerLength; index++) {
    const offset = index * 4
    encoded += BASE64_ALPHABET[data[offset]]
      + BASE64_ALPHABET[data[offset + 1]]
      + BASE64_ALPHABET[data[offset + 2]]
  }
  const header = encoded.slice(0, headerLength)
  console.log('[SCMOC PNG] 头部 Base64', header)
  return header
}

function decodeMeta(encoded: string): ScmocPngMeta {
  const normalized = encoded.replace(/=+$/, '')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  const text = new TextDecoder().decode(bytes)
  const jsonText = text.includes('%') ? decodeURIComponent(text) : text
  return JSON.parse(jsonText) as ScmocPngMeta
}
