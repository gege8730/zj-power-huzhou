import { defineConfig, loadEnv, type Plugin } from 'vite'
import path from 'path'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import vue from '@vitejs/plugin-vue'
import { stripConsole } from './vite-plugin-strip-console'

/**
 * @zjqx/gridfield 的 formatLabelValue 在 precision 模式下会用正则剥掉整数尾零
 * （83.0 -> 83）。湿度格点标注要求一位小数，这里仅在构建期去掉该尾零清理，
 * 让 toFixed(precision) 原样输出；其他要素不传 precision，行为不变。
 */
function preserveGridFieldLabelPrecision(): Plugin {
  return {
    name: 'preserve-gridfield-label-precision',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('@zjqx/gridfield/dist/zjqx-gridfield.js')) return null
      return {
        code: code.replace(
          "['toFixed'](_0x1fd6b4)['replace'](/\\.0+$/,'')['replace'](/(\\.\\d*?)0+$/,'$1')",
          "['toFixed'](_0x1fd6b4)",
        ),
        map: null,
      }
    },
  }
}

function stripVueUseInvalidPureAnnotations(): Plugin {
  return {
    name: 'strip-vueuse-invalid-pure-annotations',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.replace(/\\/g, '/')

      if (!normalizedId.includes('/node_modules/@vueuse/core/dist/index.js')) {
        return null
      }

      return {
        code: code.replace(/\/\*\s*#?__PURE__\s*\*\//g, ''),
        map: null,
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  const elementPlusResolver = ElementPlusResolver({ importStyle: 'css' })
  // 数据接口（/hz/api）可单独指向一套网关，便于内网后端不可达时切到公网同源接口
  const dataProxyTarget = env.VITE_APP_DATA_PROXY_TARGET || env.VITE_APP_PROXY_TARGET
  const thunderProxyTarget = env.VITE_APP_THUNDER_PROXY_TARGET || dataProxyTarget

  /**
   * 开发环境经 Vite 代理访问公网后端时，后端 Set-Cookie 带 Domain=zj121.com + Secure，
   * 浏览器在 localhost（http）下会拒绝存储该 Cookie，导致登录后业务接口仍是 -2004。
   * 这里在代理响应里剥掉 Domain / Secure / SameSite，让 Cookie 落到 localhost 域下。
   * 生产环境（szpt.zj121.com 同域）无需此处理即可携带 Cookie，但落地的是
   * Domain=.zj121.com 的 Cookie —— 登录态失效时必须在 clearAuthCookie 里带同样的
   * Domain 才能删掉，否则会「守卫判已登录 → 接口判过期 → 跳回登录页」反复横跳。
   * 本地因剥离了 Domain（host-only），不带 Domain 的清除恰好生效，所以不复现。
   */
  const rewriteCookie = (proxy: any) => {
    proxy.on('proxyRes', (proxyRes: any) => {
      const setCookies = proxyRes.headers?.['set-cookie'] as string[] | undefined
      if (!setCookies) return
      proxyRes.headers['set-cookie'] = setCookies.map((c) =>
        c
          .replace(/;\s*domain=[^;]+/gi, '')
          .replace(/;\s*secure/gi, '')
          .replace(/;\s*samesite=[^;]+/gi, '')
      )
    })
  }

  return {
    base: env.VITE_APP_BASE_URL,
    // 湿度标注精度补丁依赖 preserveGridFieldLabelPrecision 的 transform 改写库内格式化逻辑。
    // dev 默认会把 @zjqx/gridfield 预构建进 deps 缓存，从而绕过 transform（只有 build 生效）。
    // 排除预构建，让 dev 与 build 走同一条 transform，本地选中湿度同样显示 x.0。
    optimizeDeps: {
      exclude: ['@zjqx/gridfield'],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    plugins: [
      preserveGridFieldLabelPrecision(),
      stripVueUseInvalidPureAnnotations(),
      stripConsole(),
      vue(),
      AutoImport({
        resolvers: [elementPlusResolver],
        dts: 'auto-imports.d.ts',
      }),
      Components({
        dirs: ['src/components'],
        extensions: ['vue'],
        deep: true,
        resolvers: [elementPlusResolver],
        dts: 'components.d.ts',
      }),
    ],
    build: {
      chunkSizeWarningLimit: 1000,
      rolldownOptions: {
        checks: {
          pluginTimings: false,
        },
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vue-vendor',
                test: /[\\/]node_modules[\\/](?:vue|@vue)[\\/]/,
              },
              {
                name: 'element-plus',
                test: /[\\/]node_modules[\\/](?:element-plus|@element-plus|@vueuse)[\\/]/,
              },
              {
                name: 'echarts',
                test: /[\\/]node_modules[\\/]echarts[\\/]/,
              },
              {
                name: 'openlayers',
                test: /[\\/]node_modules[\\/]ol[\\/]/,
              },
              {
                name: 'gridfield',
                test: /[\\/]node_modules[\\/]@zjqx[\\/]gridfield[\\/]/,
              },
              // 不要再加 `node_modules` 兜底分组：rolldown 的 codeSplitting 会把
              // dayjs 这类 UMD 包的 CommonJS 包装函数排到调用之后，生产包首次执行就抛
              // TypeError: e is not a function，页面直接白屏（dev 模式不复现）。
              // 其余依赖交给默认分块，与兜底分组的首屏体积基本相同。
            ],
          },
        },
      } as any,
    },
    server: {
       port: 5174,
      // 根目录的 dist.zip / dist/ 会被 chokidar 监听，压缩包被占用时触发 EBUSY 让 dev 进程退出
      watch: {
        ignored: ['**/dist.zip', '**/dist/**', '**/*.zip'],
      },
      proxy: {
        '/hz/api/thunderList': {
          target: thunderProxyTarget,
          changeOrigin: true,
          secure: false,
        },
        '/hz/auth': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
          secure: false,
        },
        '/hz/api/auth': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
          secure: false,
          configure: rewriteCookie,
        },
        '/hz/api': {
          target: dataProxyTarget,
          changeOrigin: true,
          secure: false,
          configure: rewriteCookie,
        },
        // 签名网关（短临/短期/重要天气/预警统计/城镇文件）——开发走同源代理，
        // 登录 Cookie 才能带过去，否则 zjcloud-gw 会判 -2004 用户未登录
        '/zjcloud-gw': {
          target: 'https://szpt.zj121.com',
          changeOrigin: true,
          secure: false,
          rewrite: (path: string) => path.replace(/^\/zjcloud-gw/, '/sph-main/zjcloud-gw'),
          configure: rewriteCookie,
        },
        // 台风页内嵌 iframe：dev 下同源代理到公网（原站点带 X-Frame-Options: SAMEORIGIN，
        // 非同源会被浏览器拦截），生产同域无需代理
        '/sph-main/typhoon': {
          target: 'https://szpt.zj121.com',
          changeOrigin: true,
          secure: false,
        },
        // 城镇天气文件（气象信息快报 / 电力中长期预报）托管在 g.hz121.com.cn，
        // 该域不带 Access-Control-Allow-Origin，pdfjs 直接跨域取会 Failed to fetch，
        // 因此统一走同源代理。生产需在 nginx 配同名 location（见 README 备注）。
        '/hz-file': {
          target: 'https://g.hz121.com.cn',
          changeOrigin: true,
          secure: false,
          rewrite: (path: string) => path.replace(/^\/hz-file/, ''),
        },
        // 气象预警、天气图标托管在 smart.zj121.com；浏览器直连时会触发 CORS，
        // 开发环境统一走同源代理，避免地图和弹窗中图标加载失败。
        '/smart-static': {
          target: 'https://smart.zj121.com',
          changeOrigin: true,
          secure: false,
          rewrite: (path: string) => path.replace(/^\/smart-static/, ''),
        },
      },
    },
  }
})
