<template>
  <div class="not-found">
    <div class="not-found-code">404</div>
    <div class="not-found-text">页面不存在或已被移除</div>
    <button class="not-found-btn" @click="router.replace('/')">返回首页</button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<style scoped>
.not-found {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.2rem;
  background: radial-gradient(circle at 50% 40%, #0d2440 0%, #060c16 70%);
  color: #d8f3ff;
  z-index: 9999;
}
.not-found-code {
  font-size: clamp(5rem, 12vw, 10rem);
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.08em;
  color: #91ddf1;
  text-shadow: 0 0 2rem rgba(145, 221, 241, 0.45);
}
.not-found-text {
  font-size: 1.1rem;
  letter-spacing: 0.1em;
  color: #a8c8e0;
}
.not-found-btn {
  margin-top: 0.6rem;
  padding: 0.55rem 1.8rem;
  border: 1px solid rgba(145, 221, 241, 0.7);
  border-radius: 4px;
  background: linear-gradient(180deg, rgba(145, 221, 241, 0.95), rgba(84, 176, 212, 0.95));
  color: #0a1f30;
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
}
.not-found-btn:hover {
  filter: brightness(1.12);
}
</style>
