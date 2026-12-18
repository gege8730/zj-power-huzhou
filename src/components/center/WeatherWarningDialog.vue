<template>
  <el-dialog
    v-model="warningStore.dialogVisible"
    class="weather-warning-dialog"
    width="58vw"
    :show-close="true"
    :close-on-click-modal="false"
    append-to-body
  >
    <template #header>
      <div class="warning-dialog-title">预警信号详情</div>
    </template>
    <div class="warning-dialog-body" v-if="warningStore.currentWarning">
      <aside class="warning-list">
        <div class="warning-list-title">预警列表</div>
        <button
          v-for="(item, index) in warningStore.sortedWarnings"
          :key="item.identifier || index"
          class="warning-list-item"
          :class="{ active: item.identifier === warningStore.currentWarning.identifier }"
          type="button"
          @click="warningStore.openWarning(item)"
        >
          <span class="warning-rank">{{ index + 1 }}</span>
          <img :src="resolveWarningIcon(item)" alt="" />
          <span class="warning-name">{{ item.info?.headline || item.display_type_name || '气象预警' }}</span>
          <span class="warning-time">{{ formatTime(item.sendTime || item.info?.effective) }}</span>
        </button>
      </aside>
      <section class="warning-detail">
        <div class="warning-detail-head">
          <img :src="resolveWarningIcon(warningStore.currentWarning)" alt="" />
          <div>
            <h3>{{ warningStore.currentWarning.info?.headline || warningStore.currentWarning.display_type_name || '气象预警' }}</h3>
            <p>{{ formatTime(warningStore.currentWarning.sendTime || warningStore.currentWarning.info?.effective) }}</p>
          </div>
        </div>

        <div class="detail-row">
          <span>发布单位</span>
          <p>{{ warningStore.currentWarning.sender || '-' }}</p>
        </div>
        <div class="detail-row">
          <span>影响区域</span>
          <p>{{ warningStore.currentWarning.info?.area?.areaDesc || '-' }}</p>
        </div>
        <div class="detail-row">
          <span>预警内容</span>
          <p>{{ warningStore.currentWarning.info?.description || warningStore.currentWarning.code?.method?.[0]?.message || '-' }}</p>
        </div>
        <div class="detail-row">
          <span>防御指南</span>
          <p class="multiline">{{ warningStore.currentWarning.info?.defences || warningStore.currentWarning.info?.instruction || '-' }}</p>
        </div>
      </section>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import { useWarningStore } from '@/store'
import { resolveWarningIcon } from '@/utils/warningIcon'

const warningStore = useWarningStore()

function formatTime(time?: string) {
  if (!time) return ''
  const value = dayjs(String(time).replace('+08:00', ''))
  return value.isValid() ? value.format('YYYY-MM-DD HH:mm') : time
}
</script>

<style>
.weather-warning-dialog.el-dialog {
  background: linear-gradient(180deg, rgba(3, 44, 97, 0.98), rgba(0, 24, 65, 0.98)) !important;
  border: 1px solid rgba(73, 184, 255, 0.55);
  box-shadow: 0 0 2rem rgba(0, 120, 255, 0.35);
}

.weather-warning-dialog .el-dialog__header {
  padding: 0.85rem 1rem;
  margin: 0;
  border-bottom: 1px solid rgba(81, 174, 255, 0.3);
}

.weather-warning-dialog .el-dialog__body {
  padding: 0;
}

.weather-warning-dialog .el-dialog__headerbtn .el-dialog__close {
  color: #dff8ff;
}

.warning-dialog-title {
  color: #dff8ff;
  font-size: 1.05rem;
  font-weight: 800;
  letter-spacing: 0.06em;
}

.warning-dialog-body {
  height: min(58vh, 33rem);
  display: grid;
  grid-template-columns: 36% 1fr;
  color: #e6f8ff;
}

.warning-list {
  padding: 0.8rem;
  border-right: 1px solid rgba(81, 174, 255, 0.28);
  overflow-y: auto;
}

.warning-list-title {
  margin-bottom: 0.55rem;
  color: #fff381;
  font-weight: 700;
}

.warning-list-item {
  width: 100%;
  min-height: 3rem;
  display: grid;
  grid-template-columns: 1.3rem 2rem 1fr;
  grid-template-rows: 1fr 1fr;
  align-items: center;
  column-gap: 0.45rem;
  margin-bottom: 0.45rem;
  padding: 0.35rem 0.45rem;
  border: 1px solid rgba(55, 159, 255, 0.28);
  background: rgba(0, 66, 130, 0.55);
  color: #dff8ff;
  text-align: left;
  cursor: pointer;
}

.warning-list-item.active,
.warning-list-item:hover {
  border-color: rgba(255, 227, 62, 0.75);
  background: rgba(19, 112, 207, 0.72);
}

.warning-rank {
  grid-row: 1 / span 2;
  color: #fff381;
  text-align: center;
}

.warning-list-item img {
  grid-row: 1 / span 2;
  width: 2rem;
  height: 2rem;
  object-fit: cover;
}

.warning-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.82rem;
}

.warning-time {
  color: rgba(223, 248, 255, 0.7);
  font-size: 0.72rem;
}

.warning-detail {
  padding: 1rem 1.2rem;
  overflow-y: auto;
}

.warning-detail-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.warning-detail-head img {
  width: 3rem;
  height: 3rem;
  object-fit: cover;
  border: 1px solid rgba(255, 227, 62, 0.55);
}

.warning-detail-head h3 {
  margin: 0 0 0.35rem;
  color: #fff381;
  font-size: 1.05rem;
}

.warning-detail-head p {
  margin: 0;
  color: rgba(223, 248, 255, 0.72);
}

.detail-row {
  display: grid;
  /* 标签是固定四个汉字（发布单位/影响区域/预警内容/防御指南），用 5rem 在窄屏
     会放不下、把字挤成两行，改成按内容宽度给列，只让正文列伸缩 */
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0.7rem;
  margin-bottom: 0.75rem;
  line-height: 1.7;
}

.detail-row span {
  white-space: nowrap;
}

.detail-row span {
  color: #76d8ff;
  font-weight: 700;
}

.detail-row p {
  margin: 0;
}

.detail-row .multiline {
  white-space: pre-line;
}
</style>
