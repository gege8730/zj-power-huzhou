<template>
  <header
    class="top-header"
    :class="{ 'top-header--page': variant === 'page' }"
  >
    <div class="date-block">
      <div class="time">{{ currentTime }}</div>
      <div class="date">{{ date }}</div>
    </div>
    <div class="week">{{ week }}</div>
    <div class="left_tab">
      <div class="home" :class="{ active: isHome }" @click="goHome">
        <!-- <img src="../../assets/home/home.png" alt="首页"> -->
        <span>首页</span>
      </div>
      <div class="home" :class="{ active: isConvection }" @click="enterConvection">
        <span>强对流</span>
      </div>
      <div class="home" :class="{ active: isNewEnergy }" @click="goNewEnergy">
        <span>新能源</span>
      </div>
      <div class="home" :class="{ active: isTyphoon }" @click="goTyphoon">
        <span>台风</span>
      </div>
    </div>
    <div class="right_tab">
      <div
        class="query_pivot"
        :class="{ active: isGeohazard }"
        @click="router.push('/geohazard')"
      >
        <span>地质灾害</span>
      </div>
      <div
        class="query_pivot"
        :class="{ active: isMaterials }"
        @click="router.push('/materials')"
      >
        <span>重要材料</span>
      </div>
      <div
        class="query_pivot"
        :class="{ active: isQueryPivot }"
        @click="router.push('/queryPivot/query')"
      >
        <!-- <img src="../../assets/home/doc.png" alt="数据查询"> -->
        <span>数据查询</span>
      </div>
    </div>

    <div class="header-actions">
      <div ref="userMenuRef" class="user-menu">
        <button
          ref="userTriggerRef"
          class="user-trigger"
          type="button"
          @click="toggleUserMenu"
        >
          <span class="user-avatar">
            <svg class="user-icon" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="5.2" r="2.85" fill="currentColor" />
              <path
                d="M8 9.5c-3.05 0-5.5 1.95-5.5 4.4 0 .6.48 1.1 1.08 1.1h8.84c.6 0 1.08-.5 1.08-1.1 0-2.45-2.45-4.4-5.5-4.4z"
                fill="currentColor"
              />
            </svg>
          </span>
          <span class="user-name">{{ userText }}</span>
          <svg
            class="user-caret"
            :class="{ open: userMenuOpen }"
            viewBox="0 0 12 12"
            aria-hidden="true"
          >
            <path
              d="M2.6 4.4 6 7.8l3.4-3.4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <!-- 头部 overflow:hidden 会裁掉下拉，故挂到 body 上用 fixed 定位。
             不用 <transition>：退出登录时组件会立刻失活，离场动画停在中间态，
             teleport 的节点会残留在登录页上。 -->
        <teleport to="body">
          <div
            v-if="userMenuOpen"
            ref="dropdownRef"
            class="user-dropdown"
            :style="dropdownStyle"
          >
              <button class="user-dropdown-item" type="button" @click="handleLogout">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <g
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.35"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M9.5 2H5A1.4 1.4 0 0 0 3.6 3.4v9.2A1.4 1.4 0 0 0 5 14h4.5" />
                    <path d="M6.8 8h6.6" />
                    <path d="M11.2 5.6 13.6 8l-2.4 2.4" />
                  </g>
                </svg>
                <span>退出登录</span>
              </button>
          </div>
        </teleport>
      </div>
      <button
        class="fullscreen-btn"
        type="button"
        :class="{ active: layoutStore.isMapFullscreen }"
        :aria-label="layoutStore.isMapFullscreen ? '退出全屏' : '全屏'"
        :title="layoutStore.isMapFullscreen ? '退出全屏' : '全屏'"
        @click="layoutStore.toggleMapFullscreen()"
      >
        <svg class="fullscreen-icon" viewBox="0 0 16 16" aria-hidden="true">
          <g
            v-if="!layoutStore.isMapFullscreen"
            fill="none"
            stroke="currentColor"
            stroke-width="1.35"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M2 6V3.4A1.4 1.4 0 0 1 3.4 2H6" />
            <path d="M10 2h2.6A1.4 1.4 0 0 1 14 3.4V6" />
            <path d="M14 10v2.6a1.4 1.4 0 0 1-1.4 1.4H10" />
            <path d="M6 14H3.4A1.4 1.4 0 0 1 2 12.6V10" />
          </g>
          <g
            v-else
            fill="none"
            stroke="currentColor"
            stroke-width="1.35"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M6 2v2.6A1.4 1.4 0 0 1 4.6 6H2" />
            <path d="M14 6h-2.6A1.4 1.4 0 0 1 10 4.6V2" />
            <path d="M10 14v-2.6a1.4 1.4 0 0 1 1.4-1.4H14" />
            <path d="M2 10h2.6A1.4 1.4 0 0 1 6 11.4V14" />
          </g>
        </svg>
        <span>{{ layoutStore.isMapFullscreen ? "退出全屏" : "全屏" }}</span>
      </button>
    </div>
  </header>
</template>
<script setup lang="ts">
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { ref, onActivated, onDeactivated, onMounted, onUnmounted } from "vue";
import { useRouter, useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { useLayoutStore, useUserStore } from "@/store";
import { logoutApi, clearPasswordPolicyCache } from "@/api/auth";
import { computed } from "vue";

defineProps<{
  variant?: "dashboard" | "page";
}>();

dayjs.locale("zh-cn");
const currentTime = ref(dayjs().format("HH:mm:ss"));
const date = ref(dayjs().format("YYYY年MM月DD日"));
const week = ref(dayjs().format("dddd"));
const router = useRouter();
const route = useRoute();
const layoutStore = useLayoutStore();
const userStore = useUserStore();
let timer: number;

// 右上角用户显示：后端返回 realName（管理员），依次兼容 name / realName / username，最后回退 id
const userText = computed(() => {
  const info = userStore.userInfo as Record<string, unknown> | null;
  if (!info) return "未登录";
  const display = info.name || info.realName || info.nickname || info.username;
  if (display) return String(display);
  const id = info.userId ?? info.id;
  if (id != null) return `用户${id}`;
  return "未登录";
});

// 头像下拉：点击头像展开，点击外部收起
const userMenuRef = ref<HTMLElement | null>(null);
const userTriggerRef = ref<HTMLElement | null>(null);
const dropdownRef = ref<HTMLElement | null>(null);
const userMenuOpen = ref(false);
const dropdownPos = ref({ top: 0, right: 0 });

// 头部 overflow:hidden，下拉必须 teleport 到 body 并用 fixed 跟着头像走
const dropdownStyle = computed(() => ({
  top: `${dropdownPos.value.top}px`,
  right: `${dropdownPos.value.right}px`,
}));

function syncDropdownPos() {
  const trigger = userTriggerRef.value;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  dropdownPos.value = {
    top: rect.bottom + 7,
    right: window.innerWidth - rect.right,
  };
}

async function toggleUserMenu() {
  if (!userMenuOpen.value) syncDropdownPos();
  userMenuOpen.value = !userMenuOpen.value;
}

function closeUserMenu(event: MouseEvent) {
  if (!userMenuOpen.value) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (userMenuRef.value?.contains(target)) return;
  if (dropdownRef.value?.contains(target)) return;
  userMenuOpen.value = false;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") userMenuOpen.value = false;
}

function onViewportChange() {
  if (userMenuOpen.value) syncDropdownPos();
}

onMounted(() => {
  document.addEventListener("click", closeUserMenu);
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", onViewportChange);
  window.addEventListener("scroll", onViewportChange, true);
});

onUnmounted(() => {
  document.removeEventListener("click", closeUserMenu);
  document.removeEventListener("keydown", onKeydown);
  window.removeEventListener("resize", onViewportChange);
  window.removeEventListener("scroll", onViewportChange, true);
});

async function handleLogout() {
  // 下拉是 teleport 到 body 的，离开页面前必须先收起，否则会残留在登录页右上角
  userMenuOpen.value = false;
  try {
    await ElMessageBox.confirm("确认退出登录吗？", "提示", {
      confirmButtonText: "退出",
      cancelButtonText: "取消",
      type: "warning",
    });
  } catch {
    return; // 用户取消
  }

  try {
    // 通知后端销毁会话（失败不阻塞本地退出）
    await logoutApi();
  } catch (error) {
    // 后端未提供退出接口或网络异常时仍执行本地清理，但开发期把失败原因暴露出来
    if (import.meta.env.DEV) {
      console.warn("[TopHeader] 退出接口调用失败，继续本地清理", error);
    }
  }

  userStore.logout();
  clearPasswordPolicyCache();
  ElMessage.success("已退出登录");
  router.replace("/login");
}

// 当前路由高亮：首页/强对流按路由精确匹配，数据查询按前缀匹配
const isConvection = computed(() => route.path === "/convection");
const isHome = computed(() => route.path === "/");
const isQueryPivot = computed(() => route.path.startsWith("/queryPivot/"));
const isMaterials = computed(() => route.path.startsWith("/materials"));
const isGeohazard = computed(() => route.path.startsWith("/geohazard"));
const isTyphoon = computed(() => route.path === "/typhoon");
const isNewEnergy = computed(() => route.path === "/newenergy");

function goNewEnergy() {
  if (route.path === "/newenergy") return;
  router.push("/newenergy");
}

/** 台风页内嵌在平台内，切换路由而不是另开窗口 */
function goTyphoon() {
  if (route.path === "/typhoon") return;
  router.push("/typhoon");
}

function enterConvection() {
  if (route.path === "/convection") return;
  router.push("/convection");
}

function goHome() {
  if (route.path === "/") return;
  router.push("/");
}

function startClock() {
  clearInterval(timer);
  const syncClock = () => {
    const now = dayjs();
    currentTime.value = now.format("HH:mm:ss");
    date.value = now.format("YYYY年MM月DD日");
    week.value = now.format("dddd");
  };
  syncClock();
  timer = setInterval(() => {
    syncClock();
  }, 500);
}

onMounted(startClock);

// 页面被 keep-alive 缓存后不要在后台继续跑时钟，激活时再恢复
onDeactivated(() => {
  clearInterval(timer);
  // teleport 到 body 的下拉不随组件失活隐藏，必须手动收起
  userMenuOpen.value = false;
});

onActivated(startClock);

onUnmounted(() => {
  clearInterval(timer);
});
</script>
<style lang="less" scoped>
.top-header {
  --tab-active-bg:
    linear-gradient(
      90deg,
      transparent,
      rgba(255, 226, 120, 0.95) 50%,
      transparent
    )
    center bottom / 70% 2px no-repeat,
    linear-gradient(
      180deg,
      rgba(214, 190, 70, 0) 0%,
      rgba(214, 190, 70, 0.28) 45%,
      rgba(222, 196, 74, 0.72) 100%
    );
  /* 顶部导航选中态：字号放大 + 加粗，让当前页签和其它页签拉开差距 */
  --tab-active-font-size: clamp(1.02rem, 1.2vw, 1.3rem);
  --tab-active-font-weight: 800;
  grid-column: 1 / -1;
  grid-row: 1;
  position: relative;
  left: calc(-1 * 1 * var(--edge-x));
  width: calc(100% + 2 * var(--edge-x));
  height: calc(100%);
  display: flex;
  align-items: flex-start;
  padding: 1.15vh 0;
  background:
    url("../../assets/header.png"),
    linear-gradient(180deg, rgba(7, 62, 106, 0.86), rgba(7, 28, 62, 0.2));
  background-size: 100% 100%; /* 同时作用于两个背景 */
  background-repeat: no-repeat;
  overflow: hidden;
  z-index: 2;
}

.top-header--page {
  grid-column: auto;
  grid-row: auto;
  left: 0;
  width: 100%;
  height: var(--header-h);
  flex: 0 0 var(--header-h);
}

.top-header::before {
  content: "";
  position: absolute;
  left: 25%;
  top: 0;
  width: 150%;
  height: 96%;
  transform: translateX(-50%);
  background: linear-gradient(
    105deg,
    transparent 0%,
    transparent 35%,
    rgba(146, 146, 146, 0.08) 43%,
    rgba(81, 133, 146, 0.452) 50%,
    rgba(139, 139, 139, 0.16) 56%,
    transparent 60%,
    transparent 100%
  );
  background-size: 230% 100%;
  background-position: 135% 0;
  mix-blend-mode: screen;
  pointer-events: none;
  z-index: 1;
  animation: title-highlight-sweep 3s ease-in-out infinite;
}

@keyframes title-highlight-sweep {
  0%,
  18% {
    opacity: 0;
    background-position: 0 0;
  }
  30% {
    opacity: 1;
  }
  64% {
    opacity: 0.95;
    background-position: -135% 0;
  }
  100% {
    opacity: 0;
    background-position: -135% 0;
  }
}
.date-block {
  width: clamp(6rem, 6.4vw, 8rem);
  margin-left: clamp(2rem, 3.8vw, 4.6rem);
  text-align: center;
  color: #f4fbff;
  z-index: 2;
}

.time {
  font-size: clamp(0.9rem, 0.85vw, 1.05rem);
  line-height: 1.15;
  letter-spacing: 0.03em;
}

.date {
  font-size: clamp(0.75rem, 0.75vw, 0.95rem);
}

.week {
  margin-left: clamp(0.5rem, 1vw, 2.2rem);
  margin-top: 0.15rem;
  font-size: clamp(1rem, 1vw, 1.25rem);
  letter-spacing: 0.12em;
  z-index: 2;
}
.left_tab {
  width: clamp(26rem, 26rem, 29rem);
  height: clamp(2.2rem, 1vh, 2.3rem);
  background: url("../../assets/home/left_tab.png") no-repeat;
  background-size: 100% 100%;
  color: #bfe3ff;
  margin-top: 0.3rem;
  margin-left: clamp(2rem, 3.8vw, 2.3rem);
  padding: 0 2.4rem;
  display: flex;
}
.home {
  // margin-left: clamp(0.5rem, 1vw, 2.2rem);
  font-size: clamp(0.9rem, 1.05vw, 1.15rem);
  // letter-spacing: 0.12em;
  z-index: 2;
  // display: flex;
  // align-items: center;
  // justify-content: center;
  // gap: 0.3rem;
  width: 25%;
  // height: clamp(2.6rem,1vh, 12.32rem);
  // background: url('../../assets/home/tab_left.png') no-repeat;
  // background-size: 100% 100%;
  color: #bfe3ff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    color 0.22s ease,
    background 0.22s ease,
    box-shadow 0.22s ease;
  &:hover {
    color: #fff;
  }
  &.active {
    color: #fff;
    font-size: var(--tab-active-font-size);
    font-weight: var(--tab-active-font-weight);
    // text-shadow: 0 0 8px rgba(255, 226, 120, 0.7);
    background: var(--tab-active-bg);
  }
}
.right_tab {
  position: absolute;
  right: clamp(16.5rem, 16.5rem, 21rem);
  width: clamp(29rem, 29rem, 32rem);
  height: clamp(2.2rem, 1vh, 2.3rem);
  background: url(../../assets/home/right_tab.png) no-repeat;
  background-size: 100% 100%;
  color: #bfe3ff;
  margin-top: 0.3rem;
  padding: 0 2rem;
  display: flex;
}
.query_pivot {
  font-size: clamp(0.9rem, 1.05vw, 1.15rem);
  letter-spacing: 0.12em;
  z-index: 2;
  width: 33.333%;
  display: flex;
  align-items: center;
  justify-content: center;
  // align-items: center;
  // justify-content: center;
  // gap: 0.3rem;
  // width: clamp(9rem, 1vw, 12rem);
  // height: clamp(2.6rem, 1vh, 12.32rem);
  // background: url("../../assets/home/tab_right.png") no-repeat;
  // background-size: 100% 100%;
  color: #bfe3ff;
  cursor: pointer;
  transition:
    color 0.22s ease,
    text-shadow 0.22s ease,
    filter 0.22s ease;
  // img {
  //   width: 1rem;
  //   height: 1rem;
  //   transition: filter 0.22s ease;
  // }
  &:hover {
    color: #fff;
  }
  &.active {
    color: #fff;
    font-size: var(--tab-active-font-size);
    font-weight: var(--tab-active-font-weight);
    text-shadow: 0 0 8px rgba(255, 226, 120, 0.7);
    background: var(--tab-active-bg);
  }
}
.title-wrap {
  position: absolute;
  left: 50%;
  top: 0;
  width: clamp(42rem, 46vw, 58rem);
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  transform: translateX(-50%);
  background: linear-gradient(
    90deg,
    transparent,
    rgba(3, 60, 105, 0.85) 18%,
    rgba(3, 60, 105, 0.95) 82%,
    transparent
  );
}
h1 {
  position: relative;
  margin: 0;
  font-size: clamp(2rem, 2.08vw, 2.8rem);
  line-height: var(--header-h);
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.18em;
  white-space: nowrap;
}

.slash {
  position: absolute;
  top: 39%;
  color: #16c7ff;
  font-size: clamp(1.35rem, 1.5vw, 2rem);
  font-weight: 900;
  letter-spacing: 0.25em;
  opacity: 0.75;
}

.slash.left {
  left: 15%;
}

.slash.right {
  right: 14%;
}

.header-actions {
  position: absolute;
  right: clamp(1rem, 2vw, 2.4rem);
  top: 25%;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: clamp(0.55rem, 0.75vw, 0.9rem);
}

.user-menu {
  /* 右上角管理员头像与文字整体隐藏 */
  display: none;
}

.user-trigger {
  display: inline-flex;
  align-items: center;
  gap: 0.34rem;
  padding: 0.16rem 0.4rem 0.16rem 0.16rem;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #c3e8f8;
  font-size: clamp(0.75rem, 0.75vw, 0.95rem);
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.22s ease, background-color 0.22s ease;
}

.user-trigger:hover {
  color: #fff381;
  background: rgba(120, 200, 240, 0.12);
}

.user-avatar {
  width: clamp(1.35rem, 1.5vw, 1.7rem);
  height: clamp(1.35rem, 1.5vw, 1.7rem);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid rgba(126, 214, 246, 0.55);
  background: radial-gradient(
    circle at 50% 30%,
    rgba(86, 176, 224, 0.45),
    rgba(20, 58, 92, 0.75)
  );
  color: #d8f3ff;
  flex: 0 0 auto;
}

.user-icon {
  width: 62%;
  height: 62%;
}

.user-caret {
  width: 0.66rem;
  height: 0.66rem;
  flex: 0 0 auto;
  transition: transform 0.22s ease;
}

.user-caret.open {
  transform: rotate(180deg);
}

.user-dropdown {
  position: fixed;
  min-width: clamp(6.6rem, 8vw, 9rem);
  padding: 0.28rem;
  border-radius: 0.3rem;
  border: 1px solid rgba(96, 178, 220, 0.45);
  background: linear-gradient(
    180deg,
    rgba(16, 44, 74, 0.98),
    rgba(9, 26, 46, 0.98)
  );
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  z-index: 3000;
}

.user-dropdown-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.38rem 0.5rem;
  border: none;
  border-radius: 0.22rem;
  background: transparent;
  color: #dff8ff;
  font-size: clamp(0.72rem, 0.72vw, 0.88rem);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.user-dropdown-item svg {
  width: 0.95rem;
  height: 0.95rem;
  flex: 0 0 auto;
}

.user-dropdown-item:hover {
  color: #fff381;
  background: rgba(120, 200, 240, 0.16);
}

.user-dropdown-enter-active,
.user-dropdown-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.user-dropdown-enter-from,
.user-dropdown-leave-to {
  opacity: 0;
  transform: translateY(-0.28rem);
}

.fullscreen-btn {
  height: clamp(1.55rem, 2.5vh, 2rem);
  min-width: clamp(4.4rem, 4.4vw, 5.6rem);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.32rem;
  padding: 0 0.62rem;
  border: none;
  border-radius: 0.16rem;
  color: #dff8ff;
  font-size: clamp(0.72rem, 0.72vw, 0.9rem);
  background: transparent;
  cursor: pointer;
  transition: color 0.22s ease;
}

.fullscreen-btn:hover,
.fullscreen-btn.active {
  color: #fff381;
}

.fullscreen-icon {
  width: 0.95rem;
  height: 0.95rem;
  flex: 0 0 0.95rem;
  overflow: visible;
}
</style>
