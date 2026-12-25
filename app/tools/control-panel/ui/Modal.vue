<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, useTemplateRef } from 'vue'

/** A dialog that is open as long as it is rendered. */
defineProps<{ title: string; isWide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" :class="{ wide: isWide }" :aria-label="title" @close="emit('close')" @cancel.prevent="emit('close')" @mousedown.self="emit('close')">
    <div class="box">
      <header>
        <h2>{{ title }}</h2>
        <button type="button" class="close" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
      </header>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(520px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  overflow-y: auto;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 32px 90px rgb(0 0 0 / 0.6);
}

dialog.wide {
  width: min(900px, calc(100vw - 24px));
}

dialog::backdrop {
  background: rgb(10 9 9 / 0.7);
}

.box {
  padding: 20px 24px 24px;
}

header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

h2 {
  font-size: 20px;
}

.close {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  margin: -4px -8px 0 0;
  border-radius: var(--radius);
  color: var(--faint);
}

@media (pointer: coarse) {
  .close {
    width: 44px;
    height: 44px;
    margin: -10px -14px 0 0;
  }
}

@media (max-width: 800px) {
  .box {
    padding: 16px 16px 20px;
  }
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}
</style>
