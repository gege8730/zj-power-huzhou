<template>
  <div class="control-groups">
    <section
      v-for="group in controlStore.visibleGroups"
      :key="group.key"
      class="control-panel neon-border"
      :class="{ collapsed: !controlStore.shouldShowItems(group.key), disabled: controlStore.isGroupDisabled(group.key) }"
    >
      <header>
        <span>{{ group.title }}</span>
        <span
          v-if="group.switchable"
          class="switch"
          :class="{ on: controlStore.isGroupEnabled(group.key), disabled: controlStore.isGroupDisabled(group.key) }"
          @click="controlStore.toggleGroup(group.key)"
        >
          <i />
        </span>
        <button
          v-else-if="controlStore.isGroupCollapsible(group.key)"
          class="collapse-toggle"
          :class="{ collapsed: group.collapsed }"
          type="button"
          :aria-label="group.collapsed ? '展开' : '收起'"
          @click="controlStore.toggleGroupCollapse(group.key)"
        >
          <span class="collapse-arrow">⌃</span>
        </button>
      </header>
      <div
        v-show="controlStore.shouldShowItems(group.key)"
        class="check-grid"
        :class="{ 'area-grid': group.kind === 'radio', 'lightning-grid': group.key === 'lightning' }"
      >
        <template v-if="group.kind === 'radio'">
          <span
            v-for="item in group.items"
            :key="item.key"
            class="area-item"
            :class="{ active: item.checked }"
            @click="controlStore.selectRegionItem(item.key)"
          >
            {{ item.name }}
          </span>
        </template>
        <template v-else-if="group.key === 'lightning'">
          <label
            v-for="item in group.items"
            :key="`${group.key}-${item.key}`"
            class="check-item lightning-item"
            :class="{ disabled: !controlStore.isGroupEnabled(group.key) }"
            @click="controlStore.toggleItem(item.key)"
          >
            <span class="checkbox" :class="{ checked: item.checked }"></span>
            <span class="lightning-icons" :class="{ 'has-polarity': polarityOf(item.key) !== '' }">
              <img
                class="lightning-icon positive"
                :class="{ active: polarityOf(item.key) === 'positive' }"
                :src="item.key === 'lightningGround' ? groundPositiveIcon : cloudPositiveIcon"
                alt="正值"
              />
              <img
                class="lightning-icon negative"
                :class="{ active: polarityOf(item.key) === 'negative' }"
                :src="item.key === 'lightningGround' ? groundNegativeIcon : cloudNegativeIcon"
                alt="负值"
              />
            </span>
            <span class="lightning-name">{{ item.name }}</span>
          </label>
        </template>
        <template v-else>
          <label
            v-for="item in group.items"
            :key="`${group.key}-${item.key}`"
            class="check-item"
            :class="{ disabled: !controlStore.isItemEnabled(item.key) }"
            @click="controlStore.toggleItem(item.key)"
          >
            <span class="checkbox" :class="{ checked: item.checked }"></span>
            {{ item.name }}
          </label>
        </template>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useMapControlGroupStore } from '@/store'
import type { MapControlItemKey } from '@/store/mapControlGroupStore'
import type { LayerGroup } from '../../types/dashboard'
import groundPositiveIcon from '@/assets/svg/ground-positive.svg'
import groundNegativeIcon from '@/assets/svg/ground-negative.svg'
import cloudPositiveIcon from '@/assets/svg/cloud-positive.svg'
import cloudNegativeIcon from '@/assets/svg/cloud-negative.svg'

const props = defineProps<{
  groups: LayerGroup[]
}>()

const controlStore = useMapControlGroupStore()

/** 取某一行的极性高亮状态：地闪/云闪分别对应自己的极性 */
const polarityOf = (key: MapControlItemKey) => {
  if (key === 'lightningGround') return controlStore.lightningPolarity.ground
  if (key === 'lightningCloud') return controlStore.lightningPolarity.cloud
  return ''
}

onMounted(() => {
  controlStore.initFromGroups(props.groups)
})

watch(() => props.groups, (groups) => {
  controlStore.initFromGroups(groups)
}, { deep: true })
</script>

<style scoped>
/* 定位交给 MapStage 的 .left-stack 纵向流：这里只负责自身宽度与面板间距。
   position: relative 让 z-index 照旧生效（仍是 .map-stage 里的定位元素，压在地图画布之上）。 */
.control-groups {
  position: relative;
  /* 宽度由 MapStage 的 .left-stack 统一给出，确保与下方「功能选择」左右边缘齐平 */
  width: var(--left-stack-width, clamp(8.5rem, 10.7vw, 10.2rem));
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 0;
  z-index: 5;
  pointer-events: auto;
}

.control-panel {
  overflow: hidden;
  transition: padding 0.18s ease, opacity 0.18s ease;
  padding: clamp(0.45rem, 0.85vh, 0.55rem) 0.65rem clamp(0.5rem, 0.9vh, 0.65rem);
  background: rgba(0, 57, 103, .9);
  border-top-left-radius: .37037037vh;
  border-top-right-radius: .37037037vh;
  border-bottom-left-radius: .20833333vw;
  border-bottom-right-radius: .20833333vw;
  box-sizing: border-box;
  border-width: 1px 1px 1px 0px;
  border-style: solid;
  border-color: #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
}

.control-panel.collapsed {
  padding-bottom: clamp(0.45rem, 0.85vh, 0.55rem);
}

.control-panel.disabled {
  opacity: 0.66;
}

header {
  min-height: 1.25rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  color: #f7fbff;
  font-size: clamp(0.72rem, 0.73vw, 0.9rem);
  font-weight: 800;
}

.switch {
  position: relative;
  width: 2.1rem;
  height: 1rem;
  border-radius: 999rem;
  background: rgba(35, 95, 164, 0.9);
  cursor: pointer;
  transition: background 0.18s ease;
}

.switch.disabled {
  cursor: not-allowed;
}

.switch i {
  position: absolute;
  top: 12%;
  left: 6%;
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  background: #bfefff;
  transition: left 0.18s ease;
}

.switch.on {
  background: #238cff;
}

.switch.on i {
  left: 59%;
}

.check-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.check-item {
  display: flex;
  align-items: center;
  gap: 0.38rem;
  color: #d8f2ff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.check-item:hover {
  color: #fff9c7;
}

.check-item.disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 雷电选择器：一行一项，复选框 + 正负图标 + 名称 */
.check-grid.lightning-grid {
  grid-template-columns: minmax(0, 1fr);
  row-gap: clamp(0.5rem, 1.1vh, 0.78rem);
}

.lightning-item {
  gap: 0.42rem;
}

.lightning-icons {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  flex: 0 0 auto;
  gap: clamp(0.38rem, 0.4vw, 0.52rem);
  margin-left: 0.08rem;
}

/* 正负图标默认正常上色；接口给出正/负值时对应那一枚点亮，另一枚压暗 */
.lightning-icon {
  width: clamp(0.85rem, 0.88vw, 1.05rem);
  height: clamp(0.85rem, 0.88vw, 1.05rem);
  object-fit: contain;
  transition: opacity 0.18s ease, filter 0.18s ease, transform 0.18s ease;
}

.lightning-icons.has-polarity .lightning-icon:not(.active) {
  opacity: 0.35;
  filter: grayscale(0.75);
}

.lightning-icon.active {
  opacity: 1;
  filter: drop-shadow(0 0 0.28rem rgba(255, 255, 255, 0.85));
  transform: scale(1.12);
}

.lightning-name {
  color: inherit;
}

.special-layout {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.special-layout .full-width {
  grid-column: 1 / -1;
}

.checkbox {
  position: relative;
  width: 0.82rem;
  height: 0.82rem;
  flex: 0 0 0.82rem;
  border: 1px solid #1dbdff;
  background: rgba(0, 42, 89, 0.8);
}

.checkbox.checked {
  background: #1295ff;
}

.checkbox.checked::after {
  content: "✓";
  position: absolute;
  left: 0.06rem;
  top: -0.34rem;
  font-size: 0.95rem;
  color: #fff;
}

.collapse-toggle {
  width: 1.15rem;
  height: 1.15rem;
  padding: 0;
  border: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #8fd4ff;
  font-size: clamp(0.72rem, 0.72vw, 0.86rem);
  line-height: 1;
  background: transparent;
  cursor: pointer;
  transition: color 0.18s ease, transform 0.18s ease;
}

.collapse-toggle:hover {
  color: #fff;
}

.collapse-toggle .collapse-arrow {
  display: inline-block;
  transform: rotate(180deg);
  transition: transform 0.18s ease;
}

.collapse-toggle.collapsed .collapse-arrow {
  transform: rotate(0deg);
}

.area-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  row-gap: 0.42rem;
  column-gap: 0.3rem;
}

.area-item {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: clamp(1.25rem, 2.3vh, 1.6rem);
  padding: 0 0.2rem;
  border: 1px solid rgba(29, 141, 233, 0.5);
  border-radius: 0.12rem;
  color: #cfeaff;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  white-space: nowrap;
  background: rgba(3, 52, 104, 0.55);
  cursor: pointer;
  user-select: none;
  transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease;
}

.area-item:hover {
  color: #fff;
  border-color: rgba(60, 190, 255, 0.85);
}

.area-item.active {
  color: #fff;
  font-weight: 700;
  border-color: #7fd0ff;
  background: linear-gradient(180deg, rgba(58, 164, 255, 0.95), rgba(16, 110, 214, 0.95));
  box-shadow: 0 0 0.5rem rgba(49, 200, 255, 0.45);
}
</style>
