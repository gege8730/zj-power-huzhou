/**
 * 登录页跳转工具（同时兼容 hash / history 两种路由模式）。
 *
 * 模式由 VITE_APP_ROUTER_MODE 决定，与 router/index.ts 保持一致：
 * - hash：登录页是 /sph-main/hz_qx/#/login，刷新只请求部署根目录，不依赖服务器回退；
 * - history：登录页是 /sph-main/hz_qx/login，需要服务器配置 SPA 回退，否则刷新 404。
 */

const USE_HASH = import.meta.env.VITE_APP_ROUTER_MODE !== 'history'

/** 登录页地址（含部署 base） */
export const LOGIN_HREF = USE_HASH ? `${import.meta.env.BASE_URL}#/login` : `${import.meta.env.BASE_URL}login`

/** 当前是否已在登录页 */
export function isOnLoginPage(): boolean {
  if (typeof window === 'undefined') return false
  if (USE_HASH) {
    // hash 模式下 pathname 恒为部署根，只能看 hash
    const routePath = window.location.hash.replace(/^#/, '').split('?')[0]
    return routePath === '/login'
  }
  return window.location.pathname.replace(/\/+$/, '') === LOGIN_HREF.replace(/\/+$/, '')
}

/**
 * 跳回登录页。
 * hash 模式下只改 hash 不会重新加载文档，内存里的 Pinia 状态仍会保留，
 * 因此跳转后显式 reload 一次，保持与旧版「整页跳转」一致的干净状态。
 */
export function redirectToLogin() {
  if (typeof window === 'undefined') return
  if (isOnLoginPage()) return
  if (USE_HASH) {
    window.location.hash = '#/login'
    window.location.reload()
    return
  }
  window.location.href = LOGIN_HREF
}
