<template>
  <el-config-provider :locale="zhCn">
    <!-- 缓存路由页面：首页与数据查询之间来回切换时不再销毁重建（地图初始化、整城查询都很重） -->
    <RouterView v-slot="{ Component }">
      <keep-alive>
        <component :is="Component" />
      </keep-alive>
    </RouterView>
  </el-config-provider>
</template>

<script setup lang="ts">
import zhCn from 'element-plus/es/locale/lang/zh-cn'
</script>
