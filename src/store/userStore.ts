import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { clearAuthCookie, hasAuthCookie } from '@/utils/authCookie'

export interface UserInfo {
  id?: string | number
  name?: string
  avatar?: string
  role?: string
  [key: string]: unknown
}

const TOKEN_KEY = 'token'
const REFRESH_TOKEN_KEY = 'refreshToken'
const USER_KEY = 'userInfo'
const PERMISSIONS_KEY = 'permissions'

function readJSON<T>(key: string): T | null {
  const raw = localStorage.getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export const useUserStore = defineStore('user', () => {
  const token = ref<string>(localStorage.getItem(TOKEN_KEY) || '')
  const refreshToken = ref<string>(localStorage.getItem(REFRESH_TOKEN_KEY) || '')
  const userInfo = ref<UserInfo | null>(readJSON<UserInfo>(USER_KEY))
  const permissions = ref<string[]>(readJSON<string[]>(PERMISSIONS_KEY) || [])

  /** 真正决定登录态的是后端 Cookie，localStorage.token 只是 UI 缓存 */
  const isLoggedIn = computed(() => hasAuthCookie())

  function setToken(value: string) {
    token.value = value
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  }

  function setRefreshToken(value: string) {
    refreshToken.value = value
    if (value) localStorage.setItem(REFRESH_TOKEN_KEY, value)
    else localStorage.removeItem(REFRESH_TOKEN_KEY)
  }

  function setUserInfo(value: UserInfo | null) {
    userInfo.value = value
    if (value) localStorage.setItem(USER_KEY, JSON.stringify(value))
    else localStorage.removeItem(USER_KEY)
  }

  function setPermissions(value: string[]) {
    permissions.value = value || []
    if (value && value.length) localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(value))
    else localStorage.removeItem(PERMISSIONS_KEY)
  }

  /** 登录成功后一次性写入认证态 */
  function setAuth(payload: {
    token: string
    refreshToken?: string
    userInfo?: UserInfo | null
    permissions?: string[]
  }) {
    setToken(payload.token)
    if (payload.refreshToken) setRefreshToken(payload.refreshToken)
    setUserInfo(payload.userInfo ?? null)
    setPermissions(payload.permissions ?? [])
  }

  /** 是否拥有某权限码（权限清单为空时默认放行，避免误拦） */
  function hasPermission(code: string) {
    if (!permissions.value.length) return true
    return permissions.value.includes(code)
  }

  function logout() {
    token.value = ''
    refreshToken.value = ''
    userInfo.value = null
    permissions.value = []
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(REFRESH_TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    localStorage.removeItem(PERMISSIONS_KEY)
    clearAuthCookie()
  }

  return {
    token,
    refreshToken,
    userInfo,
    permissions,
    isLoggedIn,
    setToken,
    setRefreshToken,
    setUserInfo,
    setPermissions,
    setAuth,
    hasPermission,
    logout,
  }
})
