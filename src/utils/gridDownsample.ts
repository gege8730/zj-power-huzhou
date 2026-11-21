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
 * 按最大值的步长抽样把网格压到 maxPoints 以内。
 * 行列数向上取整，越界的抽样格夹到源网格边缘，保证降采样后
 * 网格范围（startLon/endLon、startLat/endLat）与原始范围完全一致。
 */
export function downsampleGridForRender(
  source: RenderGridSource,
  missingValue: number,
  maxPoints: number = GRID_RENDER_MAX_POINTS,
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
      for (let dy = 0; dy < stride; dy++) {
        const y = Math.min(ty * stride + dy, ny - 1)
        const rowOffset = y * nx
        for (let dx = 0; dx < stride; dx++) {
          const x = Math.min(tx * stride + dx, nx - 1)
          const value = Number(v[rowOffset + x])
          if (!Number.isFinite(value) || value === missing) continue
          if (value > cellMax) cellMax = value
        }
      }
      values[ty * targetNx + tx] = cellMax === Number.NEGATIVE_INFINITY ? missing : cellMax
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
