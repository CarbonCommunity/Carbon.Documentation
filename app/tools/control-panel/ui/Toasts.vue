<script setup lang="ts">
import { Check, Info, TriangleAlert, X } from '@lucide/vue'
import { nextTick, useTemplateRef, watch } from 'vue'
import { dismiss, toasts } from '../toasts'

const ICONS = { good: Check, bad: TriangleAlert, info: Info }
const box = useTemplateRef('box')

// As a popover it can sit above an open dialog, but only when it was shown after it.
watch(
  () => toasts.at(-1)?.id,
  async (id) => {
    await nextTick()
    if (box.value?.matches(':popover-open')) box.value.hidePopover()
    if (id !== undefined) box.value?.showPopover()
  }
)
</script>

<template>
  <div ref="box" class="toasts" popover="manual" role="status">
    <div v-for="toast in toasts" :key="toast.id" class="toast" :class="toast.kind">
      <component :is="ICONS[toast.kind]" :size="17" />
      <p>{{ toast.text }}</p>
      <button v-if="toast.action" type="button" class="button small" @click="toast.action.run(), dismiss(toast.id)">{{ toast.action.label }}</button>
      <button type="button" class="close" aria-label="Dismiss" @click="dismiss(toast.id)"><X :size="15" /></button>
    </div>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  inset: auto 16px 16px auto;
  width: min(420px, calc(100vw - 32px));
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
}

.toast {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  padding: 10px 8px 10px 14px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
}

.toast > svg {
  flex: none;
  color: var(--info);
}

.good > svg {
  color: var(--good);
}

.bad > svg {
  color: var(--bad);
}

/* At the bottom are the sections, and what is being typed. */
@media (max-width: 800px) {
  .toasts {
    inset: 0 8px auto;
    width: auto;
  }
}

p {
  flex: 1;
  min-width: 0;
  font-size: 14.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.close {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius);
  color: var(--faint);
}

.close:hover {
  color: var(--text);
}
</style>
