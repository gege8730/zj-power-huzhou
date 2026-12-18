<template>
  <div class="materials-root">
    <TopHeader variant="page" />

    <div class="materials-body">
      <section class="material-panel">
        <div class="panel-head">
          <span class="panel-chevron" />
          <span class="panel-heading">重要材料</span>

          <div class="material-search">
            <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m16.5 16.5 4 4" />
            </svg>
            <input
              v-model="keyword"
              class="search-input"
              type="text"
              placeholder="搜索文件名 / 时间"
              aria-label="搜索重要材料"
            />
            <button v-if="keyword" class="search-clear" type="button" aria-label="清空搜索" @click="keyword = ''">
              ×
            </button>
          </div>
        </div>

        <div class="material-tabs">
          <button
            v-for="tab in tabs"
            :key="tab"
            class="material-tab"
            :class="{ active: tab === activeTab }"
            type="button"
            :disabled="loading"
            @click="switchTab(tab)"
          >
            <i v-if="loading && tab === activeTab" class="tab-spinner" />
            {{ tab }}
          </button>
        </div>

        <div class="material-list custom-scrollbar">
          <div
            v-for="file in pagedFiles"
            :key="file.key"
            class="material-card"
            :class="{ active: file.key === activeKey }"
            role="button"
            tabindex="0"
            @click="selectFile(file)"
            @keyup.enter="selectFile(file)"
          >
            <img class="material-icon" src="../assets/word.png" alt="" />
            <div class="material-info">
              <div class="material-title">{{ file.title }}</div>
              <div class="material-time">{{ file.updateTime }}</div>
            </div>
          </div>

          <div v-if="errorMessage" class="material-error">
            <span>{{ errorMessage }}</span>
            <button type="button" class="retry-btn" @click="retryLoad">重试</button>
          </div>
          <div v-else-if="!pagedFiles.length" class="material-empty">
            <i v-if="loading" class="list-spinner" />
            {{ loading ? '加载中…' : '暂无数据' }}
          </div>
        </div>

        <div ref="footRef" class="material-foot">
          <span class="foot-total">共{{ filteredFiles.length }}条</span>
          <span class="foot-page">第{{ currentPage }}页/共{{ totalPages }}页</span>
          <div class="foot-pager">
            <button class="pager-btn pager-arrow" type="button" :disabled="currentPage <= 1" @click="goPage(currentPage - 1)">
              <svg viewBox="0 0 24 24"><path d="m14 6-6 6 6 6" /></svg>
            </button>
            <button
              v-for="item in pagerItems"
              :key="`${item.key}`"
              class="pager-btn"
              :class="{ active: item.value === currentPage, ellipsis: item.value === null }"
              type="button"
              :disabled="item.value === null"
              @click="item.value && goPage(item.value)"
            >
              {{ item.value ?? '...' }}
            </button>
            <button class="pager-btn pager-arrow" type="button" :disabled="currentPage >= totalPages" @click="goPage(currentPage + 1)">
              <svg viewBox="0 0 24 24"><path d="m10 6 6 6-6 6" /></svg>
            </button>
          </div>
        </div>
      </section>

      <section class="viewer-panel" v-loading="previewLoading">
        <iframe
          v-if="previewSrc"
          class="pdf-frame"
          :src="previewSrc"
          title="PDF 预览"
          @load="previewLoading = false"
          @error="previewLoading = false"
        />
        <div v-else class="viewer-empty">暂无可预览文件</div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import TopHeader from '@/components/common/TopHeader.vue'
import { getTyphoonReportList, getHzTownFile } from '@/api/weather'

interface MaterialItem {
  key: string
  title: string
  updateTime: string
  url: string
}

interface TyphoonReportItem {
  fileName?: string
  typhoonNo?: string
  reportTime?: string
  fileUrl?: string
}

const TYPHOON_TAB = '台风报告单'
const TABS = ['气象信息快报', '电力中长期预报', TYPHOON_TAB]
const PAGE_SIZE = 9
/** 城镇天气文件模块编码：气象信息快报 / 电力中长期预报 */
const MODULE_MAP: Record<string, string> = {
  气象信息快报: 'HZ_QXXXKB_PDF',
  电力中长期预报: 'HZ_ZY_DIANLI_PDF',
}

const tabs = ref<string[]>(TABS)
const activeTab = ref(TABS[0])
const keyword = ref('')
const currentPage = ref(1)
/** 每个 tab 各自的文件列表，切换 tab 不再清空 */
const tabFiles = ref<Record<string, MaterialItem[]>>({})
const loading = ref(false)
/** 最新一次加载的错误信息，非空时在列表区域显示错误态与重试入口 */
const errorMessage = ref('')
/** 预览 iframe 的加载态；load/error 事件或 15s 超时后清除 */
const previewLoading = ref(false)
const activeKey = ref('')
let previewLoadTimer: number | undefined
const PREVIEW_LOAD_TIMEOUT_MS = 15000

function formatTitle(fileName: string) {
  return fileName.replace(/\.pdf$/i, '').replace(/_/g, '-')
}

/** 台风报告单 reportTime 是 12 位数字（202609061100），城镇文件 date 是 2026/11/17 10:15:14 */
function formatTime(reportTime: string) {
  const raw = (reportTime || '').trim()
  if (!raw) return ''
  const slash = raw.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{1,2})/)
  if (slash) {
    const [, y, mo, d, h, mi] = slash
    const pad = (v: string) => v.padStart(2, '0')
    return `${y}年${pad(mo)}月${pad(d)}日${pad(h)}时${pad(mi)}分更新`
  }
  const text = raw.replace(/\D/g, '')
  if (text.length < 12) return ''
  const [y, mo, d, h, mi] = [text.slice(0, 4), text.slice(4, 6), text.slice(6, 8), text.slice(8, 10), text.slice(10, 12)]
  return `${y}年${mo}月${d}日${h}时${mi}分更新`
}

function toFileUrl(raw: string | undefined, fileName: string) {
  const url = raw || `/hz/api/typhoon/report/file/${fileName}`
  if (/^https?:/.test(url)) return url
  if (import.meta.env.PROD && url.startsWith('/hz/api')) return `/sph-main${url}`
  return url
}

function mapFiles(list: TyphoonReportItem[]): MaterialItem[] {
  return list.map((item, index) => {
    const fileName = item.fileName || ''
    return {
      key: `${fileName || index}`,
      title: fileName ? formatTitle(fileName) : String(item.typhoonNo ?? `材料${index + 1}`),
      updateTime: formatTime(item.reportTime || ''),
      url: toFileUrl(item.fileUrl, fileName),
    }
  })
}

interface TownFileItem {
  name?: string
  path?: string
  date?: string
}

/**
 * 城镇天气文件（气象信息快报 / 电力中长期预报）的 path 是绝对地址
 * https://g.hz121.com.cn/sjc_file/xxx.pdf。
 * 之前走 /hz-file 同源代理是因为 pdfjs 内部用 fetch 受 CORS 限制；
 * 现在改用 iframe 交给浏览器原生 PDF 插件加载，iframe 不受 CORS 限制，
 * 直接返回绝对地址即可，生产无需 nginx 配 /hz-file location。
 */
function toTownFileUrl(raw: string | undefined) {
  return (raw || '').trim()
}

function mapTownFiles(list: TownFileItem[]): MaterialItem[] {
  return list.map((item, index) => {
    const name = item.name || ''
    return {
      key: `${item.path || name || index}`,
      title: name ? name.replace(/\.pdf$/i, '') : `材料${index + 1}`,
      updateTime: formatTime(item.date || ''),
      url: toTownFileUrl(item.path),
    }
  })
}

/** 拉取某个 tab 的数据；已拉过则跳过 */
async function loadTab(tab: string) {
  if (tabFiles.value[tab]?.length) return
  loading.value = true
  errorMessage.value = ''
  try {
    if (tab === TYPHOON_TAB) {
      const res = await getTyphoonReportList()
      const list = Array.isArray(res?.DS) ? (res.DS as TyphoonReportItem[]) : []
      tabFiles.value = { ...tabFiles.value, [tab]: mapFiles(list) }
    } else {
      const module = MODULE_MAP[tab]
      if (!module) return
      // rows 传大值一次取全：快报 269 条、电力中长期 20 条，量级很小
      const res = await getHzTownFile({ module, page: 1, rows: 500 })
      const rows = Array.isArray((res?.DS as any)?.rows) ? ((res.DS as any).rows as TownFileItem[]) : []
      tabFiles.value = { ...tabFiles.value, [tab]: mapTownFiles(rows) }
    }
  } catch (error) {
    errorMessage.value = `${tab}加载失败，请重试`
    if (import.meta.env.DEV) { console.warn(`获取${tab}失败:`, error) }
    ElMessage.error(`${tab}加载失败，请重试`)
  } finally {
    loading.value = false
  }
}

/** 切换 tab：加载中禁用按钮，避免并发请求互相覆盖 */
function switchTab(tab: string) {
  if (loading.value || tab === activeTab.value) return
  activeTab.value = tab
}

/** 错误态重试：清掉错误信息后重新拉取当前 tab */
function retryLoad() {
  errorMessage.value = ''
  void loadTab(activeTab.value)
}

function startPreviewLoad() {
  if (previewLoadTimer !== undefined) window.clearTimeout(previewLoadTimer)
  // iframe 的 load 事件可能在 v-if 渲染前就排队，这里以是否有 src 为准开启加载态
  previewLoading.value = Boolean(previewSrc.value)
  previewLoadTimer = window.setTimeout(() => {
    previewLoading.value = false
    previewLoadTimer = undefined
  }, PREVIEW_LOAD_TIMEOUT_MS)
}

const files = computed<MaterialItem[]>(() => tabFiles.value[activeTab.value] ?? [])

const filteredFiles = computed(() => {
  const key = keyword.value.trim().toLowerCase()
  if (!key) return files.value
  return files.value.filter(
    (file) => file.title.toLowerCase().includes(key) || file.updateTime.includes(key),
  )
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredFiles.value.length / PAGE_SIZE)))

const pagedFiles = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE
  return filteredFiles.value.slice(start, start + PAGE_SIZE)
})

/**
 * 左栏宽度不足以放下 9 个页码按钮（1024×640 下左栏仅约 232px）时，
 * 页码退化成「1 … 当前 … 末页」，避免按钮被面板右侧裁掉。
 * 用 ResizeObserver 量真实宽度，而不是猜视口尺寸。
 */
const compactPager = ref(false)
const footRef = ref<HTMLElement | null>(null)
let pagerObserver: ResizeObserver | null = null

function syncPagerMode() {
  const el = footRef.value
  if (!el) return
  // 实测 9 个按钮（含两段省略号）+ 两段文字需 271px，低于 275px 就收窄到「1 … 当前 … 31」
  compactPager.value = el.clientWidth < 275
}

const pagerItems = computed(() => {
  const total = totalPages.value
  const current = currentPage.value
  const items: Array<{ key: string; value: number | null }> = []
  if (total <= 7) {
    for (let page = 1; page <= total; page += 1) items.push({ key: `p${page}`, value: page })
    return items
  }
  // 窄面板（1024 宽下左栏只有 232px）放不下 9 个按钮，退化成「首 当前 尾」
  if (compactPager.value) {
    items.push({ key: 'p1', value: 1 })
    if (current > 2) items.push({ key: 'ellipsis-start', value: null })
    if (current !== 1 && current !== total) items.push({ key: `p${current}`, value: current })
    if (current < total - 1) items.push({ key: 'ellipsis-end', value: null })
    items.push({ key: `p${total}`, value: total })
    return items
  }
  items.push({ key: 'p1', value: 1 })
  if (current > 3) items.push({ key: 'ellipsis-start', value: null })
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  for (let page = start; page <= end; page += 1) items.push({ key: `p${page}`, value: page })
  if (current < total - 2) items.push({ key: 'ellipsis-end', value: null })
  items.push({ key: `p${total}`, value: total })
  return items
})

const currentFile = computed(() => filteredFiles.value.find((file) => file.key === activeKey.value) || pagedFiles.value[0] || null)
const currentSrc = computed(() => currentFile.value?.url || '')

/**
 * iframe 交给浏览器原生 PDF 插件渲染，规避 pdfjs worker 在生产因 .mjs MIME 缺失而加载失败。
 *
 * 台风报告单原始页宽 794pt，气象信息快报/电力中长期预报是 595pt（都 A4 比例）。
 * 浏览器插件的 % 是相对 100%=页宽，所以同一 105% 下台风会比城镇宽 794/595≈1.33 倍，
 * 视觉大小不一致；反过来 view=FitH 虽视觉一致，但百分比会变成 105% vs 139%。
 * 这里按用户选择「视觉一致优先」：台风用 79%（≈595/794×105），城镇用 105%，
 * 两者渲染宽度都约 625px，且都不会占满查看器。
 */
const previewSrc = computed(() => {
  const url = currentSrc.value
  if (!url) return ''
  const isTyphoon = /typhoon\/report\/file/i.test(url)
  const zoom = isTyphoon ? 79 : 105
  return `${encodeURI(url)}#toolbar=1&navpanes=0&scrollbar=1&zoom=${zoom}`
})

watch(previewSrc, () => {
  startPreviewLoad()
})

function goPage(page: number) {
  const next = Math.min(Math.max(1, page), totalPages.value)
  currentPage.value = next
}

function selectFile(file: MaterialItem) {
  activeKey.value = file.key
}

watch(keyword, () => {
  // 搜索条件变化后回到第一页，避免停留在超出结果范围的页码上
  currentPage.value = 1
})

watch(filteredFiles, (list) => {
  if (currentPage.value > totalPages.value) currentPage.value = 1
  if (list.length && !list.some((file) => file.key === activeKey.value)) {
    activeKey.value = list[0].key
  }
})

watch(activeTab, (tab) => {
  currentPage.value = 1
  keyword.value = ''
  activeKey.value = ''
  void loadTab(tab)
})

onMounted(() => {
  void loadTab(activeTab.value)
  nextTick(() => {
    syncPagerMode()
    if (footRef.value && typeof ResizeObserver !== 'undefined') {
      pagerObserver = new ResizeObserver(syncPagerMode)
      pagerObserver.observe(footRef.value)
    }
  })
})

onBeforeUnmount(() => {
  pagerObserver?.disconnect()
  pagerObserver = null
  if (previewLoadTimer !== undefined) window.clearTimeout(previewLoadTimer)
})
</script>

<style scoped>
.materials-root {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(circle at 50% 12%, rgba(0, 118, 178, 0.28), transparent 45%),
    linear-gradient(180deg, #07192d 0%, #06101e 100%);
}

.materials-body {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0.6vw 0.85vw 1.1vw;
  gap: 1vw;
}

/* ---------- 左侧材料面板 ---------- */
.material-panel {
  flex: 0 0 clamp(14rem, 22.7vw, 27rem);
  /* 标题是 nowrap 长文件名，不写 min-width:0 会把面板撑到 min-content 宽（实测 657px） */
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: linear-gradient(180deg, rgba(15, 70, 130, 0.78), rgba(6, 35, 77, 0.76));
  border: 1px solid rgba(42, 156, 238, 0.28);
  border-radius: 0.16rem;
}

.panel-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  height: 1.72vw;
  min-height: 1.9rem;
  padding: 0 0.6vw 0 0.85vw;
  background: linear-gradient(90deg, rgba(28, 91, 157, 0.95), rgba(19, 64, 121, 0.74), rgba(19, 64, 121, 0.14));
}

.panel-chevron {
  flex: 0 0 auto;
  width: 0.55vw;
  height: 0.55vw;
  min-width: 0.5rem;
  min-height: 0.5rem;
  margin-right: 0.55vw;
  border-top: 0.15vw solid #f6d95e;
  border-right: 0.15vw solid #f6d95e;
  transform: rotate(45deg);
}

.panel-heading {
  flex: 0 0 auto;
  color: #fff;
  font-size: 1.06vw;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-shadow: 0 0 0.5vw rgba(120, 220, 255, 0.55);
}

.material-search {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 55%;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 0.35vw;
  height: 1.35vw;
  min-height: 1.5rem;
  padding: 0 0.4vw;
  background: rgba(13, 51, 96, 0.9);
  border: 1px solid rgba(53, 183, 224, 0.5);
  border-radius: 0.16rem;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.material-search:focus-within {
  border-color: rgba(86, 200, 255, 0.95);
  box-shadow: 0 0 0.5rem rgba(60, 180, 255, 0.28);
}

.search-icon {
  flex: 0 0 auto;
  width: 0.75vw;
  height: 0.75vw;
  min-width: 0.7rem;
  min-height: 0.7rem;
  fill: none;
  stroke: rgba(140, 205, 245, 0.9);
  stroke-width: 2;
  stroke-linecap: round;
}

.search-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  color: #e6f4ff;
  font-size: clamp(0.6rem, 0.72vw, 0.9rem);
  background: transparent;
  border: 0;
  outline: none;
}

.search-input::placeholder {
  color: rgba(160, 196, 232, 0.85);
}

.search-clear {
  flex: 0 0 auto;
  width: 0.9vw;
  height: 0.9vw;
  min-width: 0.9rem;
  min-height: 0.9rem;
  padding: 0;
  color: rgba(180, 214, 245, 0.9);
  font-size: 0.85vw;
  line-height: 1;
  background: transparent;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}

.search-clear:hover {
  color: #fff;
}

.material-tabs {
  flex: 0 0 auto;
  display: flex;
  gap: 1.22vw;
  padding: 0.6vw 0.9vw 0.55vw;
}

.material-tab {
  flex: 0 0 auto;
  height: 1.6vw;
  min-height: 1.7rem;
  padding: 0 0.48vw;
  color: #cfe2f5;
  font-size: clamp(0.6rem, 0.69vw, 0.9rem);
  line-height: 1;
  white-space: nowrap;
  background: rgba(0, 73, 133, 0.92);
  border: 1px solid rgba(0, 126, 200, 0.55);
  border-radius: 0.16rem;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}

.material-tab:disabled {
  cursor: not-allowed;
  opacity: 0.72;
}

.material-tab:hover {
  color: #fff;
  border-color: rgba(86, 200, 255, 0.85);
}

.tab-spinner,
.list-spinner {
  display: inline-block;
  width: 0.8em;
  height: 0.8em;
  margin-right: 0.35em;
  vertical-align: -0.05em;
  border: 2px solid rgba(120, 210, 255, 0.35);
  border-top-color: #7fdcff;
  border-radius: 50%;
  animation: material-spin 0.8s linear infinite;
}

@keyframes material-spin {
  to { transform: rotate(360deg); }
}

.material-tab.active {
  color: #fff;
  background: linear-gradient(180deg, rgba(16, 122, 210, 0.98), rgba(11, 96, 176, 0.98));
  border-color: rgba(120, 210, 255, 0.85);
  box-shadow: inset 0 0 0.5rem rgba(80, 200, 255, 0.35);
}

.material-list {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0.56vw;
  padding: 0 0.85vw 0.2vw;
  overflow-y: auto;
}

.material-card {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.7vw;
  height: 3.23vw;
  min-height: 2.5rem;
  padding: 0 0.7vw;
  background: rgba(5, 42, 86, 0.92);
  border: 1px solid rgba(24, 108, 180, 0.75);
  border-radius: 0.16rem;
  cursor: pointer;
  outline: none;
}

.material-card:hover {
  background: rgba(10, 66, 128, 0.95);
}

.material-card.active {
  background: linear-gradient(90deg, rgba(10, 66, 128, 0.98), rgba(8, 56, 112, 0.98));
  border-color: rgba(56, 194, 234, 0.95);
  box-shadow: inset 0 0 0.7rem rgba(56, 194, 234, 0.22);
}

.material-icon {
  flex: 0 0 auto;
  width: 1.7vw;
  height: 1.7vw;
  min-width: 1.6rem;
  min-height: 1.6rem;
}

.material-info {
  min-width: 0;
}

.material-title {
  overflow: hidden;
  color: #eaf6ff;
  font-size: 0.95rem;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.material-time {
  margin-top: 0.12vw;
  color: #3fd3fb;
  font-size: 0.6vw;
}

.material-empty {
  padding: 2vw 0;
  color: rgba(180, 214, 240, 0.7);
  font-size: 0.85vw;
  text-align: center;
}

.material-error {
  padding: 2vw 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.8rem;
  color: #ff9a9a;
  font-size: 0.85vw;
  text-align: center;
}

.retry-btn {
  padding: 0.3rem 0.9rem;
  color: #eaf6ff;
  font-size: 0.8vw;
  background: rgba(0, 90, 160, 0.9);
  border: 1px solid rgba(86, 200, 255, 0.75);
  border-radius: 0.16rem;
  cursor: pointer;
}

.retry-btn:hover {
  background: rgba(10, 110, 190, 0.95);
}

.material-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: clamp(0.25rem, 0.4vw, 0.75rem);
  height: 2.9vw;
  min-height: 2.9rem;
  padding: 0 clamp(0.35rem, 0.55vw, 0.85rem);
  border-top: 1px solid rgba(41, 91, 162, 0.9);
  /* 页码多到 9 个按钮时不再撑破面板（此前右溢出 9px，被外层裁掉） */
  overflow: hidden;
}

.foot-total,
.foot-page {
  color: #cfe2f5;
  font-size: clamp(0.6rem, 0.68vw, 0.8rem);
  white-space: nowrap;
}

.foot-pager {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: clamp(0.1rem, 0.22vw, 0.42rem);
  margin-left: auto;
}

.pager-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: clamp(1.05rem, 1.15vw, 1.5rem);
  height: clamp(1.05rem, 1.15vw, 1.5rem);
  min-height: 1.05rem;
  padding: 0 clamp(0.1rem, 0.2vw, 0.35rem);
  color: #cfe2f5;
  font-size: clamp(0.58rem, 0.66vw, 0.8rem);
  line-height: 1;
  background: rgba(5, 69, 128, 0.65);
  border: 1px solid rgba(46, 139, 206, 0.7);
  border-radius: 0.12rem;
  cursor: pointer;
}

.pager-btn:hover:not(:disabled) {
  color: #fff;
  border-color: rgba(86, 200, 255, 0.9);
}

.pager-btn.active {
  color: #fff;
  background: linear-gradient(180deg, rgba(30, 140, 226, 0.98), rgba(16, 106, 190, 0.98));
  border-color: rgba(120, 210, 255, 0.9);
}

.pager-btn.ellipsis {
  cursor: default;
  background: transparent;
  border-color: transparent;
}

.pager-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.pager-arrow {
  padding: 0;
}

.pager-arrow svg {
  width: 0.85vw;
  height: 0.85vw;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* ---------- 右侧 PDF 查看器（iframe 交给浏览器原生渲染） ---------- */
.viewer-panel {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid rgba(192, 208, 220, 0.62);
  border-radius: 0.16rem;
  background: #2e2e2e;
}

.pdf-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: none;
  background: #2f2f2f;
}

.viewer-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: rgba(220, 240, 255, 0.7);
  font-size: 0.9rem;
}
</style>
