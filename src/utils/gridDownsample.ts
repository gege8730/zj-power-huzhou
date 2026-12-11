/**
 * 大网格渲染降采样。
 *
 * GRB_BJT_PLUS 实况（暴雨 RAIN / 大风 WIND）是 0.01° 网格，751×901 约 67.7 万格点，
 * 直接交给 gridfield 渲染单帧会产生数秒长任务。这里在交给渲染层之前按目标格点数
 * 做步长抽样，每个目标格取源格最大值 —— 降水、大风都需要保留极值，
 * 取平均会把落区冲淡。
 *
 * 只在格点数超过阈值时生效，小网格（如 SCMOC 153×143）原样返回。
 */

/** 渲染层单帧可接受的格点数上限，实测 4 万左右不会产生长任务 */
export const GRID_RENDER_MAX_POINTS = 40000

export interface RenderGridSource {
  /** 网格经度个数 */
  nx: number
  /** 网格纬度个数 */
  ny: number
  startLon: number
  startLat: number
  lonStep: number
  latStep: number
  /** 要素值，行序为南 → 北 */
  v: ArrayLike<number>
}

export interface DownsampledGrid extends RenderGridSource {
  v: number[]
  /** 抽样步长，1 表示未降采样 */
  stride: number
}

/**
 * 抽样聚合方式：
 * - max：保留块内极值，用于降水/大风这类「极值有意义」的要素；
 * - mean：块内均值，用于辐射、云量这类物理上连续的平滑场，
 *   取最大值会把平滑场搓成阶梯状的块，等值线随之变得棱角分明。
 */
export type DownsampleMode = 'max' | 'mean'

export interface GridCropExtent {
  west: number
  east: number
  south: number
  north: number
}

/**
 * 按经纬度范围裁切网格（行列对齐，不做插值）。
 *
 * 产品原图常常覆盖整个华东/全国，而页面只显示（并且只裁边到）湖州市界。
 * 先把可视范围以外的大片格点裁掉，再交给渲染层：格点数大幅下降，
 * 就可以不做步长抽样，等值线与填色都能保持原始分辨率。
 * 与范围无交集时返回 null，由调用方回退到原网格。
 * latStep 允许为负（行序北→南），裁剪结果沿用源网格的行序语义。
 */
export function cropGridToExtent(
  source: RenderGridSource,
  extent: GridCropExtent,
  margin = 0,
): DownsampledGrid | null {
  const { nx, ny, startLon, startLat, lonStep, latStep, v } = source
  if (!nx || !ny || v.length < nx * ny || lonStep === 0 || latStep === 0) return null

  const colStart = Math.max(0, Math.floor((extent.west - margin - startLon) / lonStep))
  const colEnd = Math.min(nx - 1, Math.ceil((extent.east + margin - startLon) / lonStep))

  // 纬度方向按 latStep 的符号换算成行号，负数（北→南）也能正确取区间
  const rowA = Math.floor((extent.south - margin - startLat) / latStep)
  const rowB = Math.ceil((extent.north + margin - startLat) / latStep)
  const rowStart = Math.max(0, Math.min(rowA, rowB))
  const rowEnd = Math.min(ny - 1, Math.max(rowA, rowB))

  if (colEnd - colStart < 1 || rowEnd - rowStart < 1) return null

  const croppedNx = colEnd - colStart + 1
  const croppedNy = rowEnd - rowStart + 1
  const values = new Array<number>(croppedNx * croppedNy)
  for (let row = 0; row < croppedNy; row++) {
    const sourceOffset = (rowStart + row) * nx + colStart
    const targetOffset = row * croppedNx
    for (let col = 0; col < croppedNx; col++) {
      values[targetOffset + col] = Number(v[sourceOffset + col])
    }
  }

  return {
    nx: croppedNx,
    ny: croppedNy,
    startLon: startLon + colStart * lonStep,
    startLat: startLat + rowStart * latStep,
    lonStep,
    latStep,
    v: values,
    stride: 1,
  }
}

/**
 * 按最大值的步长抽样把网格压到 maxPoints 以内。
 * 行列数向上取整，越界的抽样格夹到源网格边缘，保证降采样后
 * 网格范围（startLon/endLon、startLat/endLat）与原始范围完全一致。
 */
export function downsampleGridForRender(
  source: RenderGridSource,
  missingValue: number,
  maxPoints: number = GRID_RENDER_MAX_POINTS,
  mode: DownsampleMode = 'max',
): DownsampledGrid {
  const { nx, ny, startLon, startLat, lonStep, latStep, v } = source
  const total = nx * ny

  if (!nx || !ny || total <= maxPoints || v.length < total) {
    return {
      nx,
      ny,
      startLon,
      startLat,
      lonStep,
      latStep,
      v: Array.from(v),
      stride: 1,
    }
  }

  const stride = Math.ceil(Math.sqrt(total / maxPoints))
  const targetNx = Math.ceil(nx / stride)
  const targetNy = Math.ceil(ny / stride)
  const values = new Array<number>(targetNx * targetNy)
  const missing = Number(missingValue)

  for (let ty = 0; ty < targetNy; ty++) {
    for (let tx = 0; tx < targetNx; tx++) {
      let cellMax = Number.NEGATIVE_INFINITY
      let cellSum = 0
      let cellCount = 0
      for (let dy = 0; dy < stride; dy++) {
        const y = Math.min(ty * stride + dy, ny - 1)
        const rowOffset = y * nx
        for (let dx = 0; dx < stride; dx++) {
          const x = Math.min(tx * stride + dx, nx - 1)
          const value = Number(v[rowOffset + x])
          if (!Number.isFinite(value) || value === missing) continue
          if (value > cellMax) cellMax = value
          cellSum += value
          cellCount++
        }
      }
      const pick = mode === 'mean'
        ? (cellCount ? cellSum / cellCount : Number.NEGATIVE_INFINITY)
        : cellMax
      values[ty * targetNx + tx] = pick === Number.NEGATIVE_INFINITY ? missing : pick
    }
  }

  return {
    nx: targetNx,
    ny: targetNy,
    startLon,
    startLat,
    // 抽样后格距放大到 stride 倍
    lonStep: lonStep * stride,
    latStep: latStep * stride,
    v: values,
    stride,
  }
}
