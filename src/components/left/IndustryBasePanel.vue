<script setup lang="ts">
import { computed, ref } from 'vue'
import { INDUSTRY_BASE_ITEMS, INDUSTRY_BASE_KEYS } from '@/components/left/industryBaseShared'

interface Props {
  /** 已勾选的行业 key 列表 */
  modelValue: string[]
}

const props = defineProps<Props>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: string[]): void
  (event: 'change', value: string[]): void
}>()

/** 设计稿标题条右侧的折叠箭头 */
const collapsed = ref(false)

const checkedKeys = computed(() => new Set(props.modelValue))

const allChecked = computed(() => INDUSTRY_BASE_ITEMS.every((item) => checkedKeys.value.has(item.key)))

/** 部分选中时全选框显示横杠 */
const partial = computed(() => !allChecked.value && checkedKeys.value.size > 0)

const commit = (keys: string[]) => {
  emit('update:modelValue', keys)
  emit('change', keys)
}

const toggleItem = (key: string) => {
  commit(
    checkedKeys.value.has(key)
      ? props.modelValue.filter((item) => item !== key)
      : [...props.modelValue, key],
  )
}

const toggleAll = () => {
  commit(allChecked.value ? [] : [...INDUSTRY_BASE_KEYS])
}
</script>

<template>
  <section class="industry-panel">
    <header class="industry-header">
      <span>行业底座</span>
      <button
        class="industry-collapse"
        type="button"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? '展开行业底座' : '收起行业底座'"
        @click="collapsed = !collapsed"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" :class="{ 'is-collapsed': collapsed }">
          <path
            d="M3.6 10.2 8 5.8l4.4 4.4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </header>

    <div v-show="!collapsed" class="industry-inner">
      <button
        class="industry-row industry-row--all"
        type="button"
        role="checkbox"
        :aria-checked="allChecked"
        @click="toggleAll"
      >
        <span class="industry-row__label">全选</span>
        <span class="industry-check" :class="{ 'is-checked': allChecked, 'is-partial': partial }" aria-hidden="true">
          <svg v-if="allChecked" viewBox="0 0 16 16" focusable="false">
            <path
              d="M3.2 8.4 6.3 11.5 12.8 5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.1"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span v-else-if="partial" class="industry-check__dash"></span>
        </span>
      </button>

      <ul class="industry-list">
        <li v-for="item in INDUSTRY_BASE_ITEMS" :key="item.key">
          <button
            class="industry-row"
            type="button"
            role="checkbox"
            :aria-checked="checkedKeys.has(item.key)"
            @click="toggleItem(item.key)"
          >
            <img class="industry-row__icon" :src="item.icon" :alt="item.label" />
            <span class="industry-row__label">{{ item.label }}</span>
            <span class="industry-check" :class="{ 'is-checked': checkedKeys.has(item.key) }" aria-hidden="true">
              <svg v-if="checkedKeys.has(item.key)" viewBox="0 0 16 16" focusable="false">
                <path
                  d="M3.2 8.4 6.3 11.5 12.8 5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.1"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.industry-panel {
  width: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  /* 与「地区选择 / 地图」控制组同一套面板外观 */
  padding: clamp(0.45rem, 0.85vh, 0.55rem) 0.65rem clamp(0.5rem, 0.9vh, 0.65rem);
  background: rgba(0, 57, 103, 0.9);
  border-width: 1px 1px 1px 0;
  border-style: solid;
  border-color: #336ec799;
  box-shadow: inset 1px 0 #67a3ff;
  border-radius: 0.37vh 0.37vh 0.21vw 0.21vw;
}

.industry-header {
  min-height: 1.25rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  color: #f7fbff;
  font-size: clamp(0.72rem, 0.73vw, 0.9rem);
  font-weight: 800;
  white-space: nowrap;
}

.industry-collapse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: clamp(1rem, 1.05vw, 1.25rem);
  height: clamp(1rem, 1.05vw, 1.25rem);
  padding: 0;
  color: #9fd8ff;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.industry-collapse svg {
  width: 100%;
  height: 100%;
  transition: transform 0.2s ease;
}

.industry-collapse svg.is-collapsed {
  transform: rotate(180deg);
}

.industry-inner {
  display: flex;
  flex-direction: column;
  gap: clamp(0.2rem, 0.5vh, 0.36rem);
  min-height: 0;
  overflow-y: auto;
}

.industry-row {
  display: flex;
  align-items: center;
  gap: clamp(0.3rem, 0.38vw, 0.45rem);
  width: 100%;
  padding: clamp(0.14rem, 0.38vh, 0.26rem) clamp(0.35rem, 0.42vw, 0.5rem);
  font-family: inherit;
  font-size: clamp(0.68rem, 0.68vw, 0.82rem);
  color: #d8f2ff;
  text-align: left;
  border: 1px solid rgba(29, 141, 233, 0.5);
  border-radius: 0.12rem;
  background: rgba(3, 52, 104, 0.55);
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.industry-row:hover,
.industry-row:focus-visible {
  outline: none;
  border-color: rgba(60, 190, 255, 0.85);
  background: rgba(28, 106, 190, 0.82);
}

.industry-row--all {
  justify-content: space-between;
  font-weight: 600;
}

.industry-row__icon {
  width: clamp(1rem, 1.06vw, 1.28rem);
  height: clamp(1rem, 1.06vw, 1.28rem);
  flex: 0 0 auto;
  border-radius: 50%;
}

.industry-row__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.industry-check {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: clamp(0.82rem, 0.82vw, 0.95rem);
  height: clamp(0.82rem, 0.82vw, 0.95rem);
  flex: 0 0 auto;
  color: #ffffff;
  /* 与地图控制组的勾选框同一套写意 */
  border: 1px solid #1dbdff;
  background: rgba(0, 42, 89, 0.8);
}

.industry-check.is-checked {
  border-color: #1dbdff;
  background: #1295ff;
  box-shadow: none;
}

.industry-check svg {
  width: 100%;
  height: 100%;
}

.industry-check__dash {
  width: 55%;
  height: 2px;
  border-radius: 1px;
  background: #9fd8ff;
}

.industry-list {
  display: flex;
  flex-direction: column;
  gap: clamp(0.16rem, 0.4vh, 0.3rem);
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
