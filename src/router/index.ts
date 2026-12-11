import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { getUserInfoApi } from '@/api/auth'
import { useUserStore } from '@/store'
import { hasAuthCookie, isAuthExpiredMessage } from '@/utils/authCookie'

declare module 'vue-router' {
  interface RouteMeta {
    /** 仪表盘场景：常规要素 / 强对流专题 */
    scene?: 'home' | 'convection'
  }
}

/** 首页与强对流专题共用同一个视图，场景由路由决定 */
const DashboardView = () => import('@/views/DashboardView.vue')

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
  },
  {
    path: '/',
    name: 'dashboard',
    component: DashboardView,
    meta: { scene: 'home' },
    // 兼容旧链接 /?scene=convection
    beforeEnter: (to) => {
      if (to.query.scene !== 'convection') return true
      const query = { ...to.query }
      delete query.scene
      return { path: '/convection', query }
    },
  },
  {
    path: '/convection',
    name: 'convection',
    component: DashboardView,
    meta: { scene: 'convection' },
  },
  {
    path: '/materials',
    name: 'materials',
    component: () => import('@/views/MaterialsView.vue'),
  },
  {
    // 台风页内嵌在平台框架里（保留顶部导航），内容用 iframe 加载同域的浙江台风网
    path: '/typhoon',
    name: 'typhoon',
    component: () => import('@/views/TyphoonView.vue'),
  },
  {
    path: '/newenergy',
    name: 'newenergy',
    component: () => import('@/views/NewEnergyView.vue'),
  },
  {
    path: '/geohazard',
    name: 'geohazard',
    component: () => import('@/views/GeohazardView.vue'),
  },
  {
    path: '/queryPivot',
    name: 'queryPivot',
    component: () => import('@/views/QueryPivotView/index.vue'),
    redirect: '/queryPivot/assess',
    children: [
      {
        path: 'query',
        name: 'query',
        component: () => import('@/views/QueryPivotView/query/index.vue'),
      },
      {
        path: 'assess',
        name: 'assess',
        component: () => import('@/views/QueryPivotView/assess/index.vue'),
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
  },
]

/**
 * 路由模式由 VITE_APP_ROUTER_MODE 控制：
 * - hash（默认）：刷新始终只请求部署根目录，不依赖服务器回退，
 *   地址形如 /sph-main/hz_qx/#/login
 * - history：地址干净（/sph-main/hz_qx/login），但服务器必须配置 SPA 回退：
 *     try_files $uri $uri/ /sph-main/hz_qx/index.html;
 *   否则刷新任何子路径都会返回 nginx 404
 */
const routerMode = import.meta.env.VITE_APP_ROUTER_MODE === 'history' ? 'history' : 'hash'

// 改成 hash 模式前的外部旧链接（/?scene=convection）没有 hash 段，迁移到 #/convection
if (routerMode === 'hash' && typeof window !== 'undefined' && !window.location.hash) {
  const legacyScene = new URLSearchParams(window.location.search).get('scene')
  if (legacyScene === 'convection') {
    window.location.replace(`${import.meta.env.BASE_URL}#/convection`)
  }
}

const router = createRouter({
  history:
    routerMode === 'history'
      ? createWebHistory(import.meta.env.BASE_URL)
      : createWebHashHistory(import.meta.env.BASE_URL),
  routes,
})

/**
 * 登录守卫：
 * - 未登录只能访问 /login，其余一律踢回登录页
 * - 已登录访问 /login 自动回首页
 * - 已登录但本地没有用户信息（例如刷新页面后清过缓存）时，后台补拉一次用户信息，
 *   不 await、不阻塞导航；只有「凭证失效」才在后台踢回登录页
 */
router.beforeEach((to) => {
  // 后端唯一真相是 Cookie（hzqx-token），localStorage.token 只是 UI 缓存。
  // 只看 token 会让「token 在、Cookie 已过期」的会话进入页面后才被接口踢走。
  const authed = hasAuthCookie()

  if (to.path === '/login') {
    return authed ? '/' : true
  }

  if (!authed) return '/login'

  const userStore = useUserStore()
  // 登录时已把用户信息落库，正常刷新不会走到这里；真拿不到时尽力补一次，
  // 但绝不让首屏导航等这个接口 —— 后端未提供该接口时不能阻塞有效会话。
  if (!userStore.userInfo) {
    getUserInfoApi()
      .then((res) => {
        const info = res?.DS as Record<string, unknown> | null
        if (info) {
          userStore.setUserInfo(info)
          if (Array.isArray(info.permissions)) {
            userStore.setPermissions(info.permissions as string[])
          }
        }
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : ''
        if (isAuthExpiredMessage(message)) {
          // 后台发现凭证失效：注销并跳登录页（此时导航已完成，跳转会覆盖当前页）
          userStore.logout()
          router.push('/login')
        }
        // 接口缺失（-1006）等非鉴权问题：放行，交给页面自身的接口错误提示
      })
  }

  return true
})

export default router
