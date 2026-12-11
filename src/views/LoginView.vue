<template>
  <div class="login-page" :style="pageStyle">
    <div
      class="login-stage"
      :style="stageStyle"
    >
      <section class="login-card">
        <h1 class="login-title">湖州气象服务平台</h1>

        <div class="login-form">
          <label class="field">
            <span class="field-icon">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M10 10.2a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8zm0 1.5c-3.1 0-6 1.5-6 4.2v.6h12v-.6c0-2.7-2.9-4.2-6-4.2z"
                />
              </svg>
            </span>
            <input
              v-model="username"
              class="field-input"
              type="text"
              placeholder="请输入账号"
              autocomplete="username"
              @keyup.enter="handleLogin"
            />
          </label>

          <label class="field">
            <span class="field-icon">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M6.2 8.4V6.6a3.8 3.8 0 0 1 7.6 0v1.8h.5c.7 0 1.2.5 1.2 1.2v5.6c0 .7-.5 1.2-1.2 1.2H5.7c-.7 0-1.2-.5-1.2-1.2V9.6c0-.7.5-1.2 1.2-1.2h.5zm1.6 0h4.4V6.6a2.2 2.2 0 0 0-4.4 0v1.8z"
                />
              </svg>
            </span>
            <input
              v-model="password"
              class="field-input"
              type="password"
              placeholder="请输入密码"
              autocomplete="current-password"
              @keyup.enter="handleLogin"
            />
          </label>

          <button class="sign-in" :disabled="loading" @click="handleLogin">
            {{ loading ? '登录中…' : '登录' }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { getPasswordPolicy, loginApi, wasPasswordPolicyFetchFailed } from '@/api/auth'
import { useUserStore } from '@/store'
import bgImage from '@/assets/login/login-bg.png'

/** 设计稿基准尺寸（与参考图 1:1） */
const DESIGN_W = 1880
const DESIGN_H = 935

const scale = ref(1)

function updateScale() {
  // 视口按 cover 铺满背景图，画布按同一比例缩放定位卡片，
  // 两者使用同一基准尺寸，因此卡片永远落在背景图的同一相对位置。
  const s = Math.max(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H)
  scale.value = Number.isFinite(s) && s > 0 ? s : 1
}

// 登录表单状态
const username = ref('')
const password = ref('')
const loading = ref(false)

const router = useRouter()
const userStore = useUserStore()

const stageStyle = computed(() => ({
  width: `${DESIGN_W}px`,
  height: `${DESIGN_H}px`,
  transform: `translate(-50%, -50%) scale(${scale.value})`,
}))

/** 背景图铺满整个视口（cover），画布只负责元素定位，避免任何纯色边 */
const pageStyle = computed(() => ({
  backgroundImage: `url(${bgImage})`,
}))

// App.vue 用 keep-alive 缓存路由组件，登录页被缓存后退出登录再回来会残留上次的账号密码
onActivated(() => {
  username.value = ''
  password.value = ''
  loading.value = false
})

onMounted(() => {
  updateScale()
  window.addEventListener('resize', updateScale)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateScale)
})

async function handleLogin() {
  const account = username.value.trim()
  const pwd = password.value

  if (!account) {
    ElMessage.warning('请输入账号')
    return
  }
  if (!pwd) {
    ElMessage.warning('请输入密码')
    return
  }

  loading.value = true
  try {
    // 先确认密码传输策略：网络失败时 auth.ts 会重试一次再降级明文，
    // 这里针对「策略获取失败」给出明确预警，与「服务端明确关闭 RSA」区分开。
    await getPasswordPolicy()
    if (wasPasswordPolicyFetchFailed()) {
      ElMessage.warning('安全传输策略获取失败，已使用明文方式登录，请确认当前网络安全')
    }

    const result = await loginApi({ username: account, password: pwd })

    if (!result.token) {
      ElMessage.error('登录失败：未获取到令牌')
      return
    }

    userStore.setAuth({
      token: result.token,
      refreshToken: result.refreshToken,
      userInfo: result.userInfo,
      permissions: result.permissions,
    })

    ElMessage.success('登录成功')
    router.push('/')
  } catch (error) {
    // 接口异常提示由响应拦截器统一弹出；本地校验类错误（如加密失败）在这里兜底
    if (error instanceof Error && !error.message.includes('请求')) {
      ElMessage.error(error.message)
    }
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-page {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background-color: #cfe2f4;
  background-repeat: no-repeat;
  background-position: center center;
  background-size: cover;
}

.login-stage {
  position: absolute;
  left: 50%;
  top: 50%;
  transform-origin: center center;
}

/* ───────────── 登录卡片：x 966→1505 / y 294→672 ───────────── */
.login-card {
  position: absolute;
  left: 966px;
  top: 294px;
  box-sizing: border-box;
  width: 540px;
  height: 378px;
  padding: 36px 41px 0;
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: 8px;
  background: linear-gradient(
    180deg,
    rgba(204, 228, 250, 0.62),
    rgba(216, 235, 255, 0.55)
  );
  box-shadow:
    0 16px 44px rgba(24, 62, 120, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
}

/* ───────────── 标题：ink 337→374，字宽 373（8 字） ───────────── */
.login-title {
  margin: -2px 0 0;
  color: #173a77;
  font-family: 'Microsoft YaHei', 'PingFang SC', 'Source Han Sans SC', sans-serif;
  font-size: 41px;
  font-weight: 700;
  line-height: 53px;
  letter-spacing: 6.4px;
  text-align: center;
  white-space: nowrap;
  text-indent: 6.4px;
}

.login-form {
  padding-top: 24px;
}

/* ───────────── 输入框：x 1008→1464（456）/ 高 48 / 间距 26 ───────────── */
.field {
  display: flex;
  align-items: center;
  position: relative;
  box-sizing: border-box;
  width: 456px;
  height: 48px;
  margin-bottom: 25px;
  border-radius: 5px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(24, 62, 120, 0.06);
}

.field:last-of-type {
  margin-bottom: 23px;
}

.field-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-left: 14px;
  flex: 0 0 auto;
  color: #3e79ff;
}

.field-icon svg {
  width: 20px;
  height: 20px;
  fill: currentColor;
}

.field-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0 16px 0 22px;
  border: 0;
  outline: none;
  background: transparent;
  color: #2b3440;
  font-family: 'Microsoft YaHei', 'PingFang SC', 'Source Han Sans SC', sans-serif;
  font-size: 14px;
}

.field-input::placeholder {
  color: #a8abb2;
}

.field-input:-webkit-autofill,
.field-input:-webkit-autofill:hover,
.field-input:-webkit-autofill:focus {
  -webkit-text-fill-color: #2b3440;
  box-shadow: 0 0 0 1000px #ffffff inset;
  transition: background-color 99999s ease-in-out 0s;
}

/* ───────────── 登录按钮：x 1008→1464 / y 552→599 ───────────── */
.sign-in {
  display: block;
  width: 456px;
  height: 48px;
  border: 0;
  border-radius: 5px;
  background: #3a7aea;
  color: #ffffff;
  font-family: 'Microsoft YaHei', 'PingFang SC', 'Source Han Sans SC', sans-serif;
  font-size: 15px;
  letter-spacing: 2px;
  cursor: pointer;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
}

.sign-in:hover:not(:disabled) {
  background: #2f6bdc;
  box-shadow: 0 6px 18px rgba(58, 122, 234, 0.35);
}

.sign-in:active:not(:disabled) {
  background: #2a61c9;
}

.sign-in:disabled {
  opacity: 0.72;
  cursor: not-allowed;
}
</style>
