<script setup lang="ts">
import { computed, ref } from 'vue'
import BasePanel from '@/components/common/BasePanel.vue'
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
  <BasePanel title="行业底座" class-name="industry-panel" body-class="industry-body">
    <template #title-extra>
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
    </template>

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
  </BasePanel>
</template>

<style scoped>
.industry-panel {
  width: 100%;
  height: 100%;
  min-height: 0;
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
}

.industry-row {
  display: flex;
  align-items: center;
  gap: clamp(0.3rem, 0.38vw, 0.45rem);
  width: 100%;
  padding: clamp(0.14rem, 0.38vh, 0.26rem) clamp(0.35rem, 0.42vw, 0.5rem);
  font-family: inherit;
  font-size: clamp(0.78rem, 0.78vw, 0.95rem);
  color: #eaf6ff;
  text-align: left;
  border: 1px solid rgba(42, 156, 238, 0.34);
  background: rgba(17, 75, 143, 0.65);
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.industry-row:hover,
.industry-row:focus-visible {
  outline: none;
  border-color: rgba(94, 200, 255, 0.9);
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
  width: clamp(0.82rem, 0.88vw, 1.05rem);
  height: clamp(0.82rem, 0.88vw, 1.05rem);
  flex: 0 0 auto;
  color: #ffffff;
  border: 1px solid rgba(110, 190, 255, 0.75);
  border-radius: 0.16rem;
  background: rgba(9, 38, 78, 0.7);
}

.industry-check.is-checked {
  border-color: #2f93ff;
  background: linear-gradient(180deg, #3aa4ff, #1c6fe0);
  box-shadow: 0 0 0.4rem rgba(58, 164, 255, 0.55);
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

/* BasePanel 的 body 带全局 padding，行业底座行更紧凑 */
:deep(.industry-body) {
  padding: clamp(0.4rem, 0.7vh, 0.6rem) clamp(0.45rem, 0.5vw, 0.6rem);
}
</style>
