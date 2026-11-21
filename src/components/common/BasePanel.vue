<template>
  <section class="panel" :class="className">
    <div v-if="title" class="panel-title">
      <span class="panel-title-text" :data-title="title">{{ title }}</span>
      <div v-if="$slots['title-extra']" class="panel-title-extra">
        <slot name="title-extra" />
      </div>
    </div>
    <div class="panel-body custom-scrollbar" :class="bodyClass">
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
defineProps<{
  title?: string
  className?: string
  bodyClass?: string
}>()
</script>

<style>
.panel-title-extra {
  position: relative;
  margin-left: auto;
  padding-right: clamp(0.5rem, 0.62vw, 0.75rem);
  display: flex;
  align-items: center;
  font-style: normal;
  font-weight: 400;
  letter-spacing: 0;
  white-space: nowrap;
}
</style>
