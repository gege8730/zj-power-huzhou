<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import TopHeader from '@/components/common/TopHeader.vue'

// 台风站点与原大屏同域，生产环境直接同源嵌入（该站返回 X-Frame-Options: SAMEORIGIN，
// 只有同源才能被 iframe 加载）；开发环境由 vite.config.ts 的同名代理转发到公网。
const TYPHOON_URL = '/sph-main/typhoon/?regionCode=330500'

/** iframe 的 load 事件不可靠（X-Frame-Options 拒绝时可能不触发），用超时兜底 */
const LOAD_TIMEOUT_MS = 15000
const loading = ref(true)
const failed = ref(false)
const frameKey = ref(0)
let loadTimer: number | undefined

function clearTimer() {
  if (loadTimer !== undefined) {
    window.clearTimeout(loadTimer)
    loadTimer = undefined
  }
}

function startLoad() {
  clearTimer()
  loading.value = true
  failed.value = false
  loadTimer = window.setTimeout(() => {
    // 超时仍未触发 load，判定为加载失败（很可能是 X-Frame-Options 拦截或站点不可达）
    loading.value = false
    failed.value = true
    loadTimer = undefined
  }, LOAD_TIMEOUT_MS)
}

function handleLoad() {
  clearTimer()
  loading.value = false
  failed.value = false
}

function handleError() {
  clearTimer()
  loading.value = false
  failed.value = true
}

function retry() {
  // 换 key 强制重建 iframe，重新走一遍加载流程
  frameKey.value += 1
  startLoad()
}

startLoad()
onBeforeUnmount(clearTimer)
</script>

<template>
  <div class="screen-root typhoon-root">
    <div class="dashboard"></div>
    <div class="typhoon-layer">
      <TopHeader variant="page" />
      <div class="typhoon-frame-wrap">
        <iframe
          :key="frameKey"
          class="typhoon-frame"
          :src="TYPHOON_URL"
          title="浙江台风网"
          @load="handleLoad"
          @error="handleError"
        />
        <div v-if="loading" class="typhoon-loading">
          <i class="typhoon-spinner" />
          <span>台风网加载中…</span>
        </div>
        <div v-else-if="failed" class="typhoon-error">
          <span>台风网加载失败，可能是站点限制嵌入或网络异常</span>
          <button type="button" class="typhoon-retry-btn" @click="retry">重试</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.typhoon-root {
  position: relative;
  overflow: hidden;
}

.typhoon-layer {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.typhoon-frame-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}

.typhoon-frame {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: block;
  border: 0;
  background: #06101e;
}

.typhoon-loading,
.typhoon-error {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.9rem;
  color: #cfe2f5;
  font-size: clamp(0.8rem, 0.9vw, 1.05rem);
  background: rgba(6, 16, 30, 0.92);
  pointer-events: none;
}

.typhoon-error {
  color: #ffb4b4;
  pointer-events: auto;
}

.typhoon-spinner {
  width: 1.6rem;
  height: 1.6rem;
  border: 3px solid rgba(120, 210, 255, 0.3);
  border-top-color: #7fdcff;
  border-radius: 50%;
  animation: typhoon-spin 0.8s linear infinite;
}

.typhoon-retry-btn {
  padding: 0.35rem 1.1rem;
  color: #eaf6ff;
  font-size: inherit;
  background: rgba(0, 90, 160, 0.9);
  border: 1px solid rgba(86, 200, 255, 0.75);
  border-radius: 0.2rem;
  cursor: pointer;
}

.typhoon-retry-btn:hover {
  background: rgba(10, 110, 190, 0.95);
}

@keyframes typhoon-spin {
  to { transform: rotate(360deg); }
}
</style>
