<script setup lang="ts">
/** What a section shows when there is nothing to list yet: loading, empty, not allowed or failed. */
defineProps<{ title: string; text?: string; isLoading?: boolean }>()
</script>

<template>
  <div class="notice" :role="isLoading ? 'status' : undefined">
    <span v-if="isLoading" class="bar" />
    <p class="title">{{ title }}</p>
    <p v-if="text">{{ text }}</p>
    <div v-if="$slots.default" class="actions"><slot /></div>
  </div>
</template>

<style scoped>
.notice {
  max-width: 520px;
  margin: 0 auto;
  padding: 36px 16px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
  text-wrap: pretty;
}

.title {
  margin-bottom: 4px;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 12px;
}

.bar {
  display: block;
  position: relative;
  width: 96px;
  height: 2px;
  margin: 0 auto 12px;
  overflow: hidden;
  background: var(--line);
}

.bar::after {
  content: '';
  position: absolute;
  inset: 0 60% 0 0;
  background: var(--ember);
  animation: slide 1.1s var(--ease) infinite alternate;
}

@keyframes slide {
  to {
    transform: translateX(150%);
  }
}
</style>
