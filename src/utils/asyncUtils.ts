/**
 * 通用异步工具：防抖、GET 去重、重试退避、401 爆发去重。
 * 供两个 axios 客户端与其它模块复用，无第三方依赖。
 */

/** 交互类请求（搜索联想等需要快速失败的场景）的短超时，单位 ms */
export const INTERACTIVE_TIMEOUT_MS = 8000

/**
 * 生成带短超时的请求配置片段，可展开进 get/post 的 config。
 *
 * 用法：
 *   get('/api/search', { q }, shortTimeout())
 *   // 调用方若已显式给 timeout，则保留调用方的值
 */
export function shortTimeout<T extends Record<string, any>>(config?: T): T & { timeout: number } {
  return {
    ...(config || {}),
    timeout: (config && config.timeout) || INTERACTIVE_TIMEOUT_MS,
  } as T & { timeout: number }
}

type AnyFn = (...args: any[]) => any

export interface Debounced<T extends AnyFn> {
  (...args: Parameters<T>): void
  cancel(): void
  flush(): void
}

/**
 * 标准尾部防抖；immediate=true 时改为首次立即执行、尾部不再重复执行。
 * 返回的函数带 cancel/flush，组件卸载时调用 cancel 清理定时器。
 */
export function debounce<T extends AnyFn>(fn: T, wait = 300, immediate = false): Debounced<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  let receiver: unknown = undefined

  const wrapped = function (this: unknown, ...args: Parameters<T>) {
    receiver = this
    lastArgs = args
    const callNow = immediate && timer === null
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (!immediate && lastArgs) fn.apply(receiver, lastArgs)
      lastArgs = null
    }, wait)
    if (callNow) fn.apply(this, args)
  } as Debounced<T>

  wrapped.cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    lastArgs = null
  }
  wrapped.flush = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
      if (lastArgs) fn.apply(receiver, lastArgs)
      lastArgs = null
    }
  }
  return wrapped
}

/** 选项式防抖工厂，语义化参数，等价于 debounce，便于跨模块复用 */
export function createDebounced<T extends AnyFn>(
  fn: T,
  options: { delay?: number; immediate?: boolean } = {},
): Debounced<T> {
  return debounce(fn, options.delay ?? 300, options.immediate ?? false)
}

/**
 * 创建一个「仅去重当前在飞的同键请求」的运行器（只用于幂等 GET）。
 * key 建议包含 method + url + params + data；不同 axios 实例各建一个，
 * 避免 baseURL 不同的请求互相命中。
 */
export function createInFlightDedupe<T>() {
  const inflight = new Map<string, Promise<T>>()
  return {
    run(key: string, factory: () => Promise<T>): Promise<T> {
      const existing = inflight.get(key)
      if (existing) return existing
      const promise = factory().finally(() => {
        inflight.delete(key)
      })
      inflight.set(key, promise)
      return promise
    },
    clear() {
      inflight.clear()
    },
  }
}

/**
 * 幂等 GET 的重试退避：base 300/600ms，带 ±30% 抖动，最多重试 1 次。
 * 仅在「网络错误 / 5xx」时由 axios 拦截器调用；业务码错误不重试。
 */
export function backoffDelay(attempt = 0): Promise<void> {
  const base = 300 * (attempt + 1)
  const jitter = base * (0.7 + Math.random() * 0.6)
  return new Promise((resolve) => setTimeout(resolve, jitter))
}

export interface AuthExpiryGate<A extends any[]> {
  (...args: A): boolean
  /** 无感刷新成功拿到新 token 后调用，允许下一轮过期重新走提示流程 */
  reset(): void
}

/**
 * 401 爆发去重：同一页面生命周期内只有首个 expired 响应执行 onFirst
 * （弹一次提示 + 清登录态 + 跳登录页），其余并发请求只静默拒绝。
 * 跳转会 reload 页面，模块状态随之重置；刷新成功时可手动 reset。
 */
export function createAuthExpirySingleFlight<A extends any[]>(onFirst: (...args: A) => void): AuthExpiryGate<A> {
  let handled = false
  const gate = ((...args: A) => {
    if (handled) return false
    handled = true
    onFirst(...args)
    return true
  }) as AuthExpiryGate<A>
  gate.reset = () => {
    handled = false
  }
  return gate
}
