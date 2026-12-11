<template>
  <div class="pdf-viewer">
    <div class="pdf-toolbar">
      <button class="tb-btn tb-menu" type="button" title="缩略图" @click="thumbVisible = !thumbVisible">
        <svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
      </button>

      <span class="tb-file" :title="fileName">{{ fileName }}</span>

      <div class="tb-page">
        <input
          v-model="pageInput"
          class="tb-page-input"
          type="text"
          @keyup.enter="jumpToInput"
          @blur="jumpToInput"
        />
        <span class="tb-page-total">/ {{ totalPages }}</span>
      </div>

      <div class="tb-zoom">
        <button class="tb-btn" type="button" title="缩小" @click="zoomOut">
          <svg viewBox="0 0 24 24"><path d="M5 12h14" /></svg>
        </button>
        <span class="tb-zoom-value">{{ zoomText }}</span>
        <button class="tb-btn" type="button" title="放大" @click="zoomIn">
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>

      <span class="tb-sep" />

      <button class="tb-btn" :class="{ on: fitWidth }" type="button" title="适应宽度" @click="toggleFit">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M7 10v4M17 10v4" /></svg>
      </button>
      <button class="tb-btn" type="button" title="旋转" @click="rotate">
        <svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v5h5" /></svg>
      </button>

      <span class="tb-sep" />

      <button class="tb-btn is-disabled" type="button" title="手写批注：功能开发中" disabled>
        <svg viewBox="0 0 24 24"><path d="M5 19c4-1 5-6 8-9s4-4 6-4" /><path d="M4 21h12" /></svg>
      </button>

      <span class="tb-sep" />

      <button class="tb-btn is-disabled" type="button" title="撤销：批注功能开发中，暂无可撤销的操作" disabled>
        <svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5" /><path d="M4 12h9a6 6 0 0 1 0 12" /></svg>
      </button>
      <button class="tb-btn is-disabled" type="button" title="重做：批注功能开发中，暂无可重做的操作" disabled>
        <svg viewBox="0 0 24 24"><path d="m15 7 5 5-5 5" /><path d="M20 12h-9a6 6 0 0 0 0 12" /></svg>
      </button>

      <span class="tb-spacer" />

      <button class="tb-btn is-disabled" type="button" title="添加文件：功能开发中" disabled>
        <svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M12 12v5M9.5 14.5h5" /></svg>
      </button>
      <button class="tb-btn" type="button" title="下载" @click="download">
        <svg viewBox="0 0 24 24"><path d="M12 4v11" /><path d="m8 11 4 4 4-4" /><path d="M4 20h16" /></svg>
      </button>
      <button class="tb-btn" type="button" title="打印" @click="printFile">
        <svg viewBox="0 0 24 24"><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="7" rx="1.5" /><path d="M7 16h10v4H7z" /></svg>
      </button>
      <button class="tb-btn is-disabled" type="button" title="更多：功能开发中" disabled>
        <svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="12" cy="18" r="1.4" /></svg>
      </button>
    </div>

    <div class="pdf-stage">
      <aside v-if="thumbVisible" class="pdf-thumbs">
        <div
          v-for="page in totalPages"
          :key="page"
          class="pdf-thumb"
          :class="{ active: page === currentPage }"
          @click="jumpPage(page)"
        >
          <canvas :ref="(el) => setThumbRef(el as HTMLCanvasElement | null, page)" />
          <span class="pdf-thumb-no">{{ page }}</span>
        </div>
      </aside>

      <div ref="scrollRef" class="pdf-scroll">
        <div class="pdf-page-wrap">
          <canvas ref="canvasRef" class="pdf-canvas" />
        </div>
        <div v-if="loading" class="pdf-tip">文档加载中…</div>
        <div v-else-if="errorText" class="pdf-tip is-error">{{ errorText }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const props = defineProps<{
  src: string
  fileName?: string
}>()

// 必须用 shallowRef：pdfjs 的文档对象用了私有字段（#pagePromises 等），
// 被 Vue 深度代理后访问私有字段会抛
// "Cannot read private member #xxx from an object whose class did not declare it"
const doc = shallowRef<any>(null)
const loading = ref(false)
const errorText = ref('')
const currentPage = ref(1)
const totalPages = ref(0)
const pageInput = ref('1')
const scale = ref(1)
const fitWidth = ref(false)
const rotation = ref(0)
const thumbVisible = ref(true)

const canvasRef = ref<HTMLCanvasElement | null>(null)
const scrollRef = ref<HTMLDivElement | null>(null)
const thumbRefs = new Map<number, HTMLCanvasElement>()
const baseWidth = ref(612)

let renderTask: any = null
/** 每次 load 自增；异步回流时比对，防止上一份文档的渲染覆盖当前文档 */
let loadToken = 0

const zoomText = computed(() => `${Math.round(scale.value * 100)}%`)

function setThumbRef(el: HTMLCanvasElement | null, page: number) {
  if (el) thumbRefs.set(page, el)
}

async function load() {
  if (!props.src) return
  loading.value = true
  errorText.value = ''
  const token = ++loadToken
  try {
    if (doc.value) {
      try { doc.value.destroy() } catch { /* ignore */ }
      doc.value = null
    }
    const task = pdfjs.getDocument({ url: props.src })
    const loaded = await task.promise
    // 期间又切了文件：丢弃这次结果，避免旧文档覆盖新文档
    if (token !== loadToken) {
      try { loaded.destroy() } catch { /* ignore */ }
      return
    }
    doc.value = loaded
    totalPages.value = loaded.numPages
    currentPage.value = 1
    pageInput.value = '1'
    const first = await loaded.getPage(1)
    baseWidth.value = first.getViewport({ scale: 1 }).width
    fitWidth.value = true
    await nextTick()
    await renderPage()
    await nextTick()
    void renderThumbs()
  } catch (error) {
    if (token === loadToken) {
      const message = (error as Error).message || ''
      // 数据源本身缺文件时后端会返回 404，这属于资料缺失而非加载故障，提示要能指导用户换一份看
      errorText.value = /404/.test(message)
        ? '该文件暂不可用（服务端缺少该 PDF），请选择其它文件'
        : `文档加载失败：${message}`
    }
  } finally {
    if (token === loadToken) loading.value = false
  }
}

function computeScale(viewWidth: number) {
  if (!fitWidth.value) return scale.value
  const available = viewWidth - 32
  const next = Math.max(0.2, Math.min(3, available / baseWidth.value))
  scale.value = next
  return next
}

async function renderPage() {
  if (!doc.value || !canvasRef.value) return
  const page = await doc.value.getPage(currentPage.value)
  const viewWidth = scrollRef.value?.clientWidth || 900
  const target = computeScale(viewWidth)
  const viewport = page.getViewport({ scale: target, rotation: rotation.value })
  const canvas = canvasRef.value
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.floor(viewport.width * ratio)
  canvas.height = Math.floor(viewport.height * ratio)
  canvas.style.width = `${Math.floor(viewport.width)}px`
  canvas.style.height = `${Math.floor(viewport.height)}px`
  if (renderTask) {
    try { renderTask.cancel() } catch { /* ignore */ }
  }
  renderTask = page.render({
    canvasContext: ctx,
    viewport,
    transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
  })
  try {
    await renderTask.promise
  } catch {
    /* 渲染被取消 */
  }
}

async function renderThumbs() {
  if (!doc.value) return
  for (let pageNo = 1; pageNo <= Math.min(totalPages.value, 40); pageNo += 1) {
    const el = thumbRefs.get(pageNo)
    if (!el) continue
    const page = await doc.value.getPage(pageNo)
    const viewport = page.getViewport({ scale: 1 })
    const target = 96 / viewport.width
    const scaled = page.getViewport({ scale: target })
    const ratio = window.devicePixelRatio || 1
    el.width = Math.floor(scaled.width * ratio)
    el.height = Math.floor(scaled.height * ratio)
    el.style.width = `${Math.floor(scaled.width)}px`
    el.style.height = `${Math.floor(scaled.height)}px`
    const ctx = el.getContext('2d')
    if (!ctx) continue
    await page.render({
      canvasContext: ctx,
      viewport: scaled,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
    }).promise
  }
}

async function jumpPage(input?: number | string) {
  const target = typeof input === 'number' ? input : Number.parseInt(String(input ?? pageInput.value), 10)
  if (!Number.isFinite(target)) {
    pageInput.value = String(currentPage.value)
    return
  }
  const next = Math.min(Math.max(1, Math.floor(target)), totalPages.value || 1)
  currentPage.value = next
  pageInput.value = String(next)
  await renderPage()
}

/** 输入框回车/失焦：按当前输入值跳页 */
function jumpToInput() {
  void jumpPage(pageInput.value)
}

function zoomIn() {
  fitWidth.value = false
  scale.value = Math.min(3, scale.value + 0.1)
  void renderPage()
}

function zoomOut() {
  fitWidth.value = false
  scale.value = Math.max(0.2, scale.value - 0.1)
  void renderPage()
}

function toggleFit() {
  fitWidth.value = !fitWidth.value
  void renderPage()
}

function rotate() {
  rotation.value = (rotation.value + 90) % 360
  void renderPage()
}

function download() {
  const a = document.createElement('a')
  a.href = props.src
  a.download = props.fileName || ''
  a.target = '_blank'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function printFile() {
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  frame.src = props.src
  document.body.appendChild(frame)
  frame.onload = () => {
    try {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    } finally {
      setTimeout(() => frame.remove(), 2000)
    }
  }
}

function onResize() {
  if (fitWidth.value) void renderPage()
}

watch(() => props.src, () => { void load() }, { immediate: true })
watch(thumbVisible, () => { if (thumbVisible.value) void nextTick().then(renderThumbs) })

window.addEventListener('resize', onResize)
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  // 卸载时取消正在进行的渲染，避免渲染任务继续回调已销毁的 canvas
  if (renderTask) {
    try { renderTask.cancel() } catch { /* ignore */ }
    renderTask = null
  }
  // 释放缩略图 canvas 的引用，避免长时间挂载/卸载后残留 DOM 引用
  thumbRefs.clear()
  if (doc.value) {
    try { doc.value.destroy() } catch { /* ignore */ }
  }
})
</script>

<style scoped>
.pdf-viewer {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: #28282a;
}

.pdf-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.55vw;
  height: 4.8vw;
  max-height: 4.4rem;
  min-height: 2.9rem;
  padding: 0 1vw;
  background: #434344;
  color: #e8e8e8;
}

.tb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.85vw;
  height: 1.85vw;
  min-width: 1.35rem;
  min-height: 1.35rem;
  padding: 0;
  border: none;
  border-radius: 0.15rem;
  background: transparent;
  color: #dcdcdc;
  cursor: pointer;
}

.tb-btn svg {
  width: 68%;
  height: 68%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tb-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

.tb-btn.on {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.tb-btn.is-disabled,
.tb-btn:disabled {
  color: rgba(255, 255, 255, 0.3);
  cursor: default;
  background: transparent;
}

.tb-menu {
  margin-right: 0.15vw;
}

.tb-file {
  max-width: 21vw;
  overflow: hidden;
  margin-right: 0.4vw;
  color: #f2f2f2;
  font-size: 0.92vw;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.tb-page {
  display: flex;
  align-items: center;
  gap: 0.25vw;
}

.tb-page-input {
  width: 2.3vw;
  min-width: 1.7rem;
  height: 1.55vw;
  min-height: 1.15rem;
  padding: 0;
  border: none;
  border-radius: 0.12rem;
  background: #1c1c1c;
  color: #fff;
  font-size: 0.82vw;
  text-align: center;
  outline: none;
}

.tb-page-total {
  color: #e2e2e2;
  font-size: 0.82vw;
}

.tb-zoom {
  display: flex;
  align-items: center;
  gap: 0.2vw;
}

.tb-zoom-value {
  min-width: 3vw;
  padding: 0.1vw 0.35vw;
  border-radius: 0.12rem;
  background: #1c1c1c;
  color: #fff;
  font-size: 0.82vw;
  text-align: center;
}

.tb-sep {
  width: 1px;
  height: 1.5vw;
  margin: 0 0.35vw;
  background: rgba(255, 255, 255, 0.28);
}

.tb-spacer {
  flex: 1;
}

.pdf-stage {
  flex: 1 1 0;
  display: flex;
  min-height: 0;
}

.pdf-thumbs {
  flex: 0 0 16.4vw;
  display: flex;
  flex-direction: column;
  gap: 0.7vw;
  padding: 0.8vw 0.6vw;
  overflow-y: auto;
  background: #28292a;
}

.pdf-thumb {
  position: relative;
  align-self: center;
  padding: 0.22vw;
  border: 2px solid transparent;
  background: #fff;
  cursor: pointer;
}

.pdf-thumb.active {
  border-color: #7fb8f0;
}

.pdf-thumb canvas {
  display: block;
}

.pdf-thumb-no {
  position: absolute;
  right: 0.2vw;
  bottom: -1.1vw;
  color: #cfcfcf;
  font-size: 0.72vw;
}

.pdf-scroll {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
  background: #3c3c3d;
}

.pdf-page-wrap {
  display: flex;
  justify-content: center;
  padding: 0.9vw;
}

.pdf-canvas {
  display: block;
  background: #fff;
  box-shadow: 0 0 0.6vw rgba(0, 0, 0, 0.45);
}

.pdf-tip {
  padding: 1rem;
  color: #d8d8d8;
  font-size: 0.9vw;
  text-align: center;
}

.pdf-tip.is-error {
  color: #ff9b9b;
}
</style>
