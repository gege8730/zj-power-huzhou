/**
 * 登录态 Cookie 清理工具。
 *
 * 后端鉴权走 Cookie（hzqx-token / hzqx-token-dev / JSESSIONID），
 * 而不是 Authorization 头。因此只清 localStorage 的 token 是不够的：
 * 过期的 Cookie 会一直随请求带上，后端持续返回 -2002/-2003，形成死循环。
 *
 * 生产环境后端 Set-Cookie 带 Domain=zj121.com（同域 szpt.zj121.com 下原样落到浏览器），
 * 清除时必须带相同的 Domain 才能覆盖；本地 dev 经 Vite rewriteCookie 剥掉 Domain 后
 * 是 host-only Cookie，需不带 Domain 清除。因此按 Domain + Path 组合逐个置过期。
 */

const AUTH_COOKIE_NAMES = ['hzqx-token', 'hzqx-token-dev', 'JSESSIONID']
const AUTH_COOKIE_PATHS = ['/', '/sph-main', '/sph-main/hz', '/hz', '/hz/api']
// 空字符串 = 不带 Domain（host-only，本地 dev 被 Vite 剥掉 Domain 后的形态）；
// 生产后端 Set-Cookie 带 Domain=zj121.com，需带父域/同域各写一次才能覆盖。
const AUTH_COOKIE_DOMAINS = ['', 'zj121.com', 'szpt.zj121.com']

/**
 * 后端「登录态失效」业务码（两个 axios 拦截器 + 路由守卫统一口径）：
 * - 401         标准未授权
 * - -2002       登录凭证已失效（退出后 / token 失效）
 * - -2003       登录凭证已过期（实测后端真实码，旧代码漏掉导致卡首页死循环）
 * - -2004       用户未登录（Cookie 缺失/被清，但 localStorage.token 还在时会命中）
 */
const AUTH_EXPIRED_CODES = new Set(['401', '-2002', '-2003', '-2004'])

/** 判断业务码是否表示登录态失效（两个 axios 拦截器统一用此口径） */
export function isAuthExpiredCode(code: string | number): boolean {
  return AUTH_EXPIRED_CODES.has(String(code))
}

/** 判断错误消息是否表示登录态失效（路由守卫用） */
export function isAuthExpiredMessage(message: string): boolean {
  return /登录已过期|登录凭证已失效|登录凭证已过期|未登录/.test(message)
}

/** 清除所有登录相关 Cookie（含当前文档中实际存在的同名 Cookie） */
export function clearAuthCookie() {
  if (typeof document === 'undefined') return

  const names = new Set<string>(AUTH_COOKIE_NAMES)
  document.cookie.split(';').forEach((item) => {
    const eq = item.indexOf('=')
    if (eq > 0) {
      const name = item.slice(0, eq).trim()
      if (name) names.add(name)
    }
  })

  for (const name of names) {
    for (const domain of AUTH_COOKIE_DOMAINS) {
      for (const path of AUTH_COOKIE_PATHS) {
        const domainAttr = domain ? `; Domain=${domain}` : ''
        document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=${path}${domainAttr}`
      }
    }
  }
}

/** 是否仍持有登录态 Cookie */
export function hasAuthCookie(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split(';').some((item) => {
    const name = item.split('=')[0].trim()
    return name === 'hzqx-token' || name === 'hzqx-token-dev'
  })
}
