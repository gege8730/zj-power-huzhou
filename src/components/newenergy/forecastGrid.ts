import { computed, ref, type ComputedRef, type Ref } from 'vue'
import dayjs, { type Dayjs } from 'dayjs'
import type { NafpGridFile } from '@/api/newEnergy'
import { parseScmocPngData, type ScmocPngGrid } from '@/utils/scmocPng'

/** 服务端 ptime 为 14 位「yyyyMMddHHmmss」，dayjs 不能直接解析，这里先规范化 */
export function parsePtime(ptime: string) {
  const text = String(ptime ?? '')
  if (!/^\d{14}$/.test(text)) return dayjs(text)
  return dayjs(
    `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} `
    + `${text.slice(8, 10)}:${text.slice(10, 12)}:${text.slice(12, 14)}`,
  )
}

/** 时间轴刻度：disabled 的刻度渲染成灰态并且不可点击 */
export interface TimeTick {
  key: string
  label: string
  hour: number
  disabled?: boolean
  /** 该刻度所属日期（yyyyMMdd），预报产品按天筛选时间轴用 */
  dayKey?: string
}

/** 日期胶囊 */
export interface ForecastDay {
  key: string
  label: string
}

export interface ForecastProductOptions {
  /** 名称，用于拼错误文案与日志 */
  label: string
  /** 日志里的产品标签，例如 EC / SCMOC-ECT01 */
  tag: string
  /** 标题后缀，例如「辐射预报图」 */
  titleSuffix: string
  /** 加载提示文案 */
  loadingText: string
  /** 预报时效步长（分钟）：EC 180、SCMOC 总云 60、WSP 逐 15 分钟 15 */
  stepMinutes: number
  /** 时间轴刻度文案格式，默认「HH时」；逐 15 分钟产品用「HH:mm」 */
  tickFormat?: string
  /** 时间轴上方日期胶囊数量上限 */
  dayCount: number
  /** 胶囊起点：起报当天（当天就有时次）还是起报次日（当天只有零星时次） */
  dayStart: 'issue' | 'nextDay'
  /** 解析后的数值缩放系数：SCMOC 总云接口是百分数，除以 10 换成「成」 */
  valueScale?: number
  /** 产品元数据用「北 → 南」纬度记法时置 true，解析后要把纬度方向翻转过来 */
  flipLatitude?: boolean
  /** 数值单位，用于日志 */
  unit: string
  /** 拉取文件列表 */
  fetchList: () => Promise<NafpGridFile[] | undefined>
  /** 取产品灰度图 */
  fetchFile: (file: NafpGridFile) => Promise<Blob>
  /** 错误文案落到页面上共用的提示位 */
  error: Ref<string>
}

export interface ForecastProduct {
  options: ForecastProductOptions
  /** 起报时次的文件列表（按预报时效升序） */
  files: Ref<NafpGridFile[]>
  loading: Ref<boolean>
  /** 当前选中的日期（时间轴只显示这一天的时次） */
  selectedDay: Ref<string>
  /** 当前时次解析出的格点场 */
  grid: Ref<ScmocPngGrid | null>
  /** 起报时间文案 */
  issueLabel: ComputedRef<string>
  dayOptions: ComputedRef<ForecastDay[]>
  /** 时间轴只显示当前选中日期的时次 */
  ticks: ComputedRef<TimeTick[]>
  endTime: (file: NafpGridFile) => Dayjs
  startTime: (file: NafpGridFile) => Dayjs
  fileOf: (key: string) => NafpGridFile | undefined
  nearestTickIndex: (dayKey: string) => number
  /** 默认落点：离当前时刻最近的时次，返回它在 ticks 中的下标 */
  applyDefault: () => number
  /** 拉文件列表，返回是否拿到资料 */
  loadList: () => Promise<boolean>
  /** 加载并渲染指定文件 */
  loadFile: (filePath: string) => Promise<void>
}

/**
 * 预报类格点产品（欧洲EC 辐射、SCMOC 总云）的公共链路：
 * 文件列表 → 灰度图 → SCMOC 解码 → 格点场。
 * 时间轴刻度取「文件有效时间」（起报时间 + 预报时效），一格对应一张时段累积图。
 */
export function createForecastProduct(options: ForecastProductOptions): ForecastProduct {
  const files = ref<NafpGridFile[]>([])
  const loading = ref(false)
  const selectedDay = ref('')
  const grid = ref<ScmocPngGrid | null>(null)
  /** 已解析过的格点场，来回切时次不重复下载；上限 40，避免长时间播放后无界增长 */
  const CACHE_LIMIT = 40
  const cache = new Map<string, ScmocPngGrid>()
  let serial = 0
  /** validTime 的单位：默认按小时（EC 3、SCMOC 1、WSP 0.25 都是小时），个别产品按分钟给 */
  const validTimeInMinutes = ref(false)

  const endTime = (file: NafpGridFile) =>
    parsePtime(file.ptime).add(
      validTimeInMinutes.value ? file.validTime : Math.round(file.validTime * 60),
      'minute',
    )
  const startTime = (file: NafpGridFile) => endTime(file).subtract(options.stepMinutes, 'minute')
  const fileOf = (key: string) => files.value.find((file) => file.filePath === key)

  const allTicks = computed<TimeTick[]>(() =>
    files.value.map((file) => {
      const end = endTime(file)
      return {
        key: file.filePath,
        label: end.format(options.tickFormat ?? 'HH时'),
        hour: end.hour(),
        dayKey: end.format('YYYYMMDD'),
      }
    }),
  )

  /**
   * 日期胶囊：铺满整个预报窗口（不按「有没有资料」筛），
   * 这样和 FY-4B 辐射一样始终是一排稳定的日期，某天缺资料时时间轴全灰而不让按钮消失。
   */
  const dayOptions = computed<ForecastDay[]>(() => {
    const first = files.value[0]
    // 没有资料时也铺出「今天起 N 天」的胶囊，保证空态下页面结构与有资料时一致
    if (!first) return buildDays(dayjs().startOf('day'), options.dayCount)
    const issue = parsePtime(first.ptime)
    const issueStart = options.dayStart === 'issue'
      ? issue.startOf('day')
      : issue.add(1, 'day').startOf('day')
    const today = dayjs().startOf('day')
    // 起报时间可能早于今天（WSP 最新起报仍未更新），日期胶囊从今天（不早于起报日）铺起
    const start = issueStart.isAfter(today) ? issueStart : today
    // 至少铺满 dayCount 天；资料覆盖更远时（如 WSP 14 天）一直铺到最后一个有资料的日期
    const minEnd = start.add(options.dayCount - 1, 'day')
    const lastDayKey = allTicks.value.reduce(
      (max, tick) => (tick.dayKey && tick.dayKey > max ? tick.dayKey : max),
      '',
    )
    const lastDataDay = lastDayKey
      ? dayjs(`${lastDayKey.slice(0, 4)}-${lastDayKey.slice(4, 6)}-${lastDayKey.slice(6, 8)}`)
      : null
    const end = lastDataDay && lastDataDay.isAfter(minEnd) ? lastDataDay : minEnd
    return buildDays(start, end.diff(start, 'day') + 1)
  })

  /** 有资料的日期集合，用于判断选中日期是「缺资料」还是「真没数据」 */
  const daysWithData = computed(() => new Set(allTicks.value.map((tick) => tick.dayKey)))

  /**
   * 时间轴刻度：有资料时按文件的有效时间排；
   * 选中日期在该产品窗口内但那天没有时次时，铺满骨架刻度并全部置灰；
   * 完全没资料（如 WSP 产品接口暂时返回空列表）时同样铺骨架刻度。
   */
  const ticks = computed<TimeTick[]>(() => {
    if (!files.value.length) return buildEmptyTicks()
    const list = allTicks.value.filter((tick) => tick.dayKey === selectedDay.value)
    return list.length ? list : buildEmptyTicks()
  })

  const issueLabel = computed(() => {
    const file = files.value[0]
    return file ? parsePtime(file.ptime).format('M月D日 HH时') : ''
  })

  /** 空态骨架刻度：按步长铺满选中日期，全部置灰不可选 */
  function buildEmptyTicks(): TimeTick[] {
    const days = dayOptions.value
    const dayKey = days.some((day) => day.key === selectedDay.value)
      ? selectedDay.value
      : (days[0]?.key ?? '')
    if (!dayKey) return []
    const start = dayjs(`${dayKey.slice(0, 4)}-${dayKey.slice(4, 6)}-${dayKey.slice(6, 8)}`)
    const slots = Math.max(1, Math.round((24 * 60) / options.stepMinutes))
    return Array.from({ length: slots }, (_, index) => {
      const time = start.add(index * options.stepMinutes, 'minute')
      return {
        key: `empty-${time.format('YYYYMMDDHHmm')}`,
        label: time.format(options.tickFormat ?? 'HH时'),
        hour: time.hour(),
        dayKey,
        disabled: true,
      }
    })
  }

  /** 该天里离当前时刻最近的时次下标（有效时间不晚于当前时刻的最后一个；都晚于当前时刻时取第一格） */
  const nearestTickIndex = (dayKey: string) => {
    const now = dayjs()
    const list = allTicks.value.filter((tick) => tick.dayKey === dayKey)
    let index = 0
    list.forEach((tick, cursor) => {
      const file = fileOf(tick.key)
      if (file && !endTime(file).isAfter(now)) index = cursor
    })
    return index
  }

  const applyDefault = () => {
    const now = dayjs()
    // 优先取有效时间不晚于当前时刻的最后一帧，全都晚于当前时刻时取最早一帧
    let before: NafpGridFile | undefined
    let after: NafpGridFile | undefined
    files.value.forEach((file) => {
      const end = endTime(file)
      if (!end.isAfter(now)) {
        if (!before || endTime(before).isBefore(end)) before = file
      } else if (!after || end.isBefore(endTime(after))) {
        after = file
      }
    })
    const nearest = before ?? after
    const nearestDay = nearest ? endTime(nearest).format('YYYYMMDD') : ''
    const days = dayOptions.value
    selectedDay.value = days.some((day) => day.key === nearestDay) ? nearestDay : (days[0]?.key ?? '')
    return nearestTickIndex(selectedDay.value)
  }

  const loadList = async () => {
    loading.value = true
    options.error.value = ''
    try {
      const list = await options.fetchList()
      // 接口按 ptime 过滤时可能返回多个起报批次：只保留最新一批，避免同一时次出现重复刻度
      const allFiles = [...(list ?? [])]
      const latestPtime = allFiles.reduce(
        (latest, file) => (String(file.ptime) > latest ? String(file.ptime) : latest),
        '',
      )
      files.value = allFiles
        .filter((file) => !latestPtime || String(file.ptime) === latestPtime)
        .sort((a, b) => a.validTime - b.validTime)
      if (!files.value.length) {
        grid.value = null
        // 空态也让日期胶囊停在第一天上，时间轴骨架才有归属
        selectedDay.value = dayOptions.value[0]?.key ?? ''
        options.error.value = `暂无${options.label}预报产品`
        return false
      }
      validTimeInMinutes.value = detectMinuteBasedValidTime(files.value, options.stepMinutes)
      return true
    } catch (error) {
      console.error(`[新能源] ${options.label}文件列表获取失败`, error)
      files.value = []
      grid.value = null
      options.error.value = `${options.label}文件列表获取失败`
      return false
    } finally {
      loading.value = false
    }
  }

  const loadFile = async (filePath: string) => {
    const file = fileOf(filePath)
    if (!file) {
      grid.value = null
      return
    }
    const current = ++serial
    const cached = cache.get(file.filePath)
    if (cached) {
      // 上一次请求已被这次切换作废，它的 finally 不会再清标志，这里补一次
      loading.value = false
      grid.value = cached
      logFrame(file, cached, options, validTimeInMinutes.value)
      return
    }

    loading.value = true
    options.error.value = ''
    try {
      const blob = await options.fetchFile(file)
      const parsed = await parseScmocPngData(blob)
      if (current !== serial) return
      normalizeProductGrid(parsed, options)
      cache.set(file.filePath, parsed)
      // 超出上限时按插入顺序淘汰最旧的条目，保留当前时次
      while (cache.size > CACHE_LIMIT) {
        const oldest = [...cache.keys()].find((key) => key !== file.filePath)
        if (!oldest) break
        cache.delete(oldest)
      }
      grid.value = parsed
      logFrame(file, parsed, options, validTimeInMinutes.value)
    } catch (error) {
      if (current !== serial) return
      console.error(`[新能源] ${options.label}产品图解析失败`, error)
      grid.value = null
      options.error.value = `${options.label}产品图解析失败`
    } finally {
      if (current === serial) loading.value = false
    }
  }

  return {
    options,
    files,
    loading,
    selectedDay,
    grid,
    issueLabel,
    dayOptions,
    ticks,
    endTime,
    startTime,
    fileOf,
    nearestTickIndex,
    applyDefault,
    loadList,
    loadFile,
  }
}

/** 从某天起连续 N 天的日期胶囊 */
function buildDays(start: Dayjs, count: number): ForecastDay[] {
  return Array.from({ length: count }, (_, offset) => {
    const day = start.add(offset, 'day')
    return { key: day.format('YYYYMMDD'), label: day.format('M月D日') }
  })
}

/**
 * validTime 的单位在不同产品间不一致：
 * - EC 与 SCMOC 按小时给（3、6、9… / 1、2、3…）
 * - WSP 系列（含 1 小时步长的云量）按分钟给（60、120…2940 / 15、30…735）
 * 用相邻两个时次的差值同时比对「按分钟」和「按小时」两种解释，命中哪种就用哪种。
 */
function detectMinuteBasedValidTime(files: NafpGridFile[], stepMinutes: number) {
  if (files.length < 2) {
    // 单文件无法比差值：WSP 总云按分钟（60、120…），EC/SCMOC 按小时（≤48）
    const firstValidTime = Number(files[0]?.validTime)
    if (Number.isFinite(firstValidTime) && firstValidTime > 48) return true
    return stepMinutes < 60
  }
  const delta = Math.abs(files[1].validTime - files[0].validTime)
  if (delta <= 0) return stepMinutes < 60
  // 差值本身就是步长（分钟）：WSP 的 60 / 15
  if (Math.abs(delta - stepMinutes) < 1e-6) return true
  // 差值 × 60 才是步长（分钟）：EC 的 3h、SCMOC 的 1h
  if (Math.abs(delta * 60 - stepMinutes) < 1e-6) return false
  return stepMinutes < 60
}

/**
 * 产品差异统一在解析后一次性抹平：
 * - 纬度方向：EC 元数据是「北 → 南」记法（latStep 为负），这里翻转成南 → 北
 * - 数值单位：SCMOC 总云接口是百分数，换成「成」显示
 */
function normalizeProductGrid(grid: ScmocPngGrid, options: ForecastProductOptions) {
  const { meta, values } = grid
  if (options.flipLatitude && meta.latStep < 0) {
    const north = meta.sLat
    meta.latStep = -meta.latStep
    meta.sLat = meta.eLat
    meta.eLat = north
  }
  const scale = options.valueScale
  if (!scale || scale === 1) return
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value) || value >= 9999) continue
    values[index] = value * scale
  }
}

/** 打印当前时次解析出的格点场，便于核对接口数据与渲染结果 */
function logFrame(
  file: NafpGridFile,
  grid: ScmocPngGrid,
  options: ForecastProductOptions,
  validTimeInMinutes = false,
) {
  const { meta, values } = grid
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let missing = 0
  let nonZero = 0
  let sum = 0
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value) || value >= 9999) {
      missing += 1
      continue
    }
    if (value > 0) nonZero += 1
    if (value < min) min = value
    if (value > max) max = value
    sum += value
  }
  const valid = values.length - missing
  const end = parsePtime(file.ptime).add(
    validTimeInMinutes ? file.validTime : Math.round(file.validTime * 60),
    'minute',
  )
  const start = end.subtract(options.stepMinutes, 'minute')

  // 取左上角一小块二维切片，方便肉眼确认格点场的数值结构
  const SAMPLE_ROWS = 6
  const SAMPLE_COLS = 8
  const sampleRows: number[][] = []
  for (let row = 0; row < SAMPLE_ROWS && row < meta.height; row += 1) {
    const line: number[] = []
    for (let col = 0; col < SAMPLE_COLS && col < meta.width; col += 1) {
      line.push(Math.round(values[row * meta.width + col] ?? 0))
    }
    sampleRows.push(line)
  }

  // 湖州（119.86E, 30.78N）最近的格点
  const huzhouCol = Math.round((119.86 - meta.sLon) / meta.lonStep)
  const huzhouRow = Math.round((30.78 - meta.sLat) / meta.latStep)
  const huzhouValue = huzhouRow >= 0 && huzhouRow < meta.height && huzhouCol >= 0 && huzhouCol < meta.width
    ? values[huzhouRow * meta.width + huzhouCol]
    : Number.NaN

  const result = {
    file: file.filePath,
    ptime: file.ptime,
    validTime: file.validTime + 'h',
    period: start.format('YYYY-MM-DD HH:mm') + ' ~ ' + end.format('HH:mm'),
    grid: meta.width + ' x ' + meta.height,
    lon: meta.sLon + ' ~ ' + meta.eLon + ' (step ' + meta.lonStep + ')',
    lat: meta.sLat + ' ~ ' + meta.eLat + ' (step ' + meta.latStep + ')',
    scaleFactor: meta.scaleFactor,
    addOffset: meta.addOffset,
    valueRange: Number.isFinite(min) ? min.toFixed(1) + ' ~ ' + max.toFixed(1) + ' ' + options.unit : 'all missing',
    mean: valid > 0 ? (sum / valid).toFixed(1) : '-',
    nonZero: nonZero + '/' + values.length,
    missing: missing + '/' + values.length,
    huzhou: {
      lon: meta.sLon + huzhouCol * meta.lonStep,
      lat: meta.sLat + huzhouRow * meta.latStep,
      row: huzhouRow,
      col: huzhouCol,
      value: Number.isFinite(huzhouValue) ? Math.round(huzhouValue * 10) / 10 : null,
    },
    sampleRows,
    first20Values: Array.from(values.slice(0, 20), (value) => Math.round(value)),
  }
  console.log(`[${options.tag}] 解析结果`, result)
  console.log(`[${options.tag}] 解析结果(文本)\n` + JSON.stringify(result, null, 2))
}
