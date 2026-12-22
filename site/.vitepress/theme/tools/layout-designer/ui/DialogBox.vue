<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, ref, useId } from 'vue'

defineProps<{ title: string; wide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
const id = useId()

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" :class="{ wide }" :aria-labelledby="id" @close="emit('close')" @mousedown.self="dialog?.close()" @keydown.stop>
      <header>
        <h2 :id="id">{{ title }}</h2>
        <button type="button" class="button quiet small" aria-label="Close" @click="dialog?.close()"><X :size="17" /></button>
      </header>
      <div class="body"><slot :close="() => dialog?.close()" /></div>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog {
  width: min(460px, calc(100vw - 32px));
  max-height: min(820px, calc(100dvh - 48px));
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 32px 90px rgb(0 0 0 / 0.6);
}

dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog.wide {
  width: min(780px, calc(100vw - 32px));
}

dialog::backdrop {
  background: rgb(10 9 9 / 0.7);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 14px 0 24px;
}

h2 {
  font-size: 19px;
}

.body {
  padding: 12px 24px 24px;
  overflow-y: auto;
}
</style>
