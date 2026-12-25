<script setup lang="ts">
import { X } from '@lucide/vue'
import { nextTick, onMounted, onUnmounted, useTemplateRef } from 'vue'

/**
 * Details of what is picked in a list. Beside the list where there is room, over it on small screens.
 * Open as long as it is rendered.
 */
defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef('dialog')
const wide = matchMedia('(min-width: 1100px)')
let opener: Element | null = null

function show() {
  dialog.value?.close()
  if (wide.matches) dialog.value?.show()
  else dialog.value?.showModal()
}

onMounted(() => {
  opener = document.activeElement
  show()
  wide.addEventListener('change', show)
})
onUnmounted(() => {
  wide.removeEventListener('change', show)
  void nextTick(() => {
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
  })
})
</script>

<template>
  <dialog ref="dialog" :aria-label="title" @cancel.prevent="emit('close')" @keydown.esc.prevent.stop="emit('close')" @mousedown.self="emit('close')">
    <div class="inner">
      <header>
        <h2 :title="title">{{ title }}</h2>
        <button type="button" class="close" @click="emit('close')"><X :size="16" /> Close</button>
      </header>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  position: relative;
  inset: auto;
  width: 420px;
  max-width: none;
  height: 100%;
  max-height: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 0;
  border-left: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
}

dialog:focus-visible {
  outline: none;
}

dialog:modal {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(460px, 100vw);
  height: 100dvh;
  box-shadow: 0 0 90px rgb(0 0 0 / 0.6);
}

dialog::backdrop {
  background: rgb(10 9 9 / 0.7);
}

.inner {
  padding: 0 20px 28px;
}

header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 -20px;
  padding: 12px 12px 12px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

h2 {
  overflow: hidden;
  font-size: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.close {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-height: 32px;
  padding: 0 8px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13.5px;
}

@media (pointer: coarse) {
  header {
    padding-block: 6px;
  }

  .close {
    min-height: 44px;
    padding-inline: 12px;
  }
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}
</style>
