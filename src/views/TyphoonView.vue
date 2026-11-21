<script setup lang="ts">
import TopHeader from '@/components/common/TopHeader.vue'

// 台风站点与原大屏同域，生产环境直接同源嵌入（该站返回 X-Frame-Options: SAMEORIGIN，
// 只有同源才能被 iframe 加载）；开发环境由 vite.config.ts 的同名代理转发到公网。
const TYPHOON_URL = '/sph-main/typhoon/?regionCode=330500'
</script>

<template>
  <div class="screen-root typhoon-root">
    <div class="dashboard"></div>
    <div class="typhoon-layer">
      <TopHeader variant="page" />
      <iframe class="typhoon-frame" :src="TYPHOON_URL" title="浙江台风网" />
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

.typhoon-frame {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: block;
  border: 0;
  background: #06101e;
}
</style>
