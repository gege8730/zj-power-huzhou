import { get, post } from './index'
import { rsaEncryptPKCS1 } from '@/utils/rsa'

/**
 * 认证中心接口（对应后端 hz-v3-api-docs「认证中心」分组）。
 *
 * 路径与后端文档一致，挂在 VITE_APP_BASE_API（= /hz）之下，开发环境由 Vite 代理转发：
 *   GET  /api/auth/public-key  获取密码传输策略与 RSA 公钥
 *   POST /api/auth/login       账号密码登录
 *   GET  /api/auth/userInfo    当前登录用户信息
 *   POST /api/auth/logout      退出登录
 *
 * 说明：登录/公钥接口要不要带应用签名（appKey/appSecret）取决于网关配置。
 * 这里走 ./index 的轻量客户端（不带签名）；若网关要求签名，把本文件改成从 './request' 导入即可。
 */

/** 获取密码传输策略 */
export interface PasswordPolicy {
  /** 是否启用 RSA 加密传输 */
  rsaEnabled?: boolean
  /** rsaEnabled 为 true 时返回的公钥（PEM 或 Base64）；关闭时为 null */
  publicKey?: string | null
}

export interface LoginPayload {
  username: string
  password: string
}

export interface AuthUserInfo {
  id?: string | number
  name?: string
  avatar?: string
  role?: string
  [key: string]: unknown
}

/** 登录返回（后端 ResponseDTOLoginResultVO，字段名做了兼容取值） */
export interface LoginResult {
  token?: string
  accessToken?: string
  refreshToken?: string
  userInfo?: AuthUserInfo
  permissions?: string[]
  [key: string]: unknown
}

/** 缓存公钥，避免每次登录都请求一次（服务重启后需要重新获取） */
let cachedPolicy: PasswordPolicy | null = null
/** 最近一次策略获取是否因网络/接口失败走了明文兜底（区别于「服务端明确关闭 RSA」） */
let lastPolicyFetchFailed = false

/**
 * 最近一次 getPasswordPolicy 是否因获取失败而降级为明文。
 * UI（登录页）可据此提示用户「加密策略获取失败，已使用明文」，
 * 与「服务端明确返回 rsaEnabled=false」的正常关闭区分开。
 */
export function wasPasswordPolicyFetchFailed(): boolean {
  return lastPolicyFetchFailed
}

/** 获取密码传输策略与 RSA 公钥 */
export async function getPasswordPolicy(force = false): Promise<PasswordPolicy> {
  if (cachedPolicy && !force) return cachedPolicy
  // 网络失败先重试一次，仍失败才降级为明文，避免瞬时抖动导致静默明文提交
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await get<PasswordPolicy>('/api/auth/public-key', undefined, { skipErrorHandler: true })
      const policy = (res?.DS as PasswordPolicy) || {}
      // 服务端明确返回关闭 RSA 属于正常策略，不算获取失败
      lastPolicyFetchFailed = false
      cachedPolicy = policy
      return policy
    } catch {
      if (attempt === 1) break
    }
  }
  // 两次都失败：降级明文，但置位标志让 UI 能提示，不再「静默」降级
  lastPolicyFetchFailed = true
  cachedPolicy = { rsaEnabled: false, publicKey: null }
  return cachedPolicy
}

/** 按后端策略处理密码：启用 RSA 时加密成 Base64，否则原样提交 */
export async function preparePassword(password: string): Promise<string> {
  const policy = await getPasswordPolicy()
  if (!policy.rsaEnabled || !policy.publicKey) {
    return password
  }
  try {
    return rsaEncryptPKCS1(password, policy.publicKey)
  } catch {
    // 加密失败不静默提交明文（后端若要求密文会拒绝），直接抛出让登录中断并提示
    throw new Error('密码加密失败，请刷新页面重试')
  }
}

/** 账号密码登录 */
export async function loginApi(payload: LoginPayload) {
  const password = await preparePassword(payload.password)
  const res = await post<LoginResult>(
    '/api/auth/login',
    { username: payload.username, password },
    { skipErrorHandler: true },
  )
  const data = (res?.DS || {}) as LoginResult
  return {
    token: data.token || data.accessToken || '',
    refreshToken: data.refreshToken || '',
    userInfo: data.userInfo || null,
    permissions: data.permissions || [],
  }
}

/** 获取当前登录用户信息（登录响应里已带 userInfo，此接口为刷新兜底） */
export function getUserInfoApi() {
  return get<AuthUserInfo>('/api/auth/userInfo', undefined, { skipErrorHandler: true })
}

/** 退出登录（请求头带 token，通知后端销毁） */
export function logoutApi() {
  return post('/api/auth/logout')
}

/** 清除公钥缓存（退出登录后调用，避免换账号用到过期公钥） */
export function clearPasswordPolicyCache() {
  cachedPolicy = null
  lastPolicyFetchFailed = false
}
