<script setup lang="ts">
import { FileUp } from '@lucide/vue'
import { ref } from 'vue'
import { notify } from '../state/dialogs'
import { importJson } from '../state/files'
import DialogBox from './DialogBox.vue'

defineEmits<{ close: [] }>()

const text = ref('')
const error = ref('')
const isOver = ref(false)

function add(content: string, close: () => void) {
  try {
    notify(importJson(content))
    close()
  } catch (reason) {
    error.value = (reason as Error).message
  }
}

async function addFile(file: File | undefined, close: () => void) {
  if (file) add(await file.text(), close)
}
</script>

<template>
  <DialogBox v-slot="{ close }" title="Import layouts" @close="$emit('close')">
    <div class="import">
      <label class="drop" :class="{ over: isOver }" @dragover.prevent="isOver = true" @dragleave="isOver = false" @drop.prevent="((isOver = false), addFile($event.dataTransfer?.files[0], close))">
        <FileUp :size="20" />
        <span>Pick a file, or drop it here</span>
        <input type="file" accept=".json,application/json,text/plain" class="sr-only" @change="addFile(($event.target as HTMLInputElement).files?.[0], close)" />
      </label>
      <label class="paste">
        Or paste the text
        <textarea v-model="text" class="field" rows="5" spellcheck="false" />
      </label>
      <p>Takes layouts saved from here, and the JSON a plugin gets from <code>ToJson()</code> on its CUI. Nothing you have is replaced.</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="button" class="button primary" :disabled="!text.trim()" @click="add(text, close)">Import the text</button>
    </div>
  </DialogBox>
</template>

<style scoped>
.import {
  display: grid;
  gap: 16px;
}

.drop {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 84px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius);
  color: var(--muted);
  cursor: pointer;
}

.drop:hover,
.drop.over,
.drop:focus-within {
  border-color: var(--ember);
  color: var(--text);
}

.paste {
  display: grid;
  gap: 6px;
  font-size: 14px;
  font-weight: 560;
}

textarea {
  font-family: var(--mono);
  font-size: 12.5px;
  resize: vertical;
}

p {
  color: var(--muted);
  font-size: 14px;
}

.error {
  color: var(--bad);
}

.button {
  justify-self: end;
}
</style>
