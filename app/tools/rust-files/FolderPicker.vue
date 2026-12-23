<script setup lang="ts">
import { FolderOpen } from '@lucide/vue'
import { useTemplateRef } from 'vue'
import { supportsDirectoryPicker } from './folder'
import type { RustFiles } from './use-rust-files'

/** The buttons that open Rust's folder, in any browser. */
const props = defineProps<{ files: RustFiles }>()
const { library, remembered, refused, pick, pickFromInput, reopen } = props.files
const input = useTemplateRef('input')

function choose() {
  if (supportsDirectoryPicker) pick()
  else input.value?.click()
}

function takeFiles() {
  const files = input.value?.files
  if (files?.length) pickFromInput(files)
  if (input.value) input.value.value = ''
}
</script>

<template>
  <div class="actions">
    <button v-if="library" type="button" class="button small" @click="choose"><FolderOpen :size="15" /> Change</button>
    <template v-else>
      <button v-if="remembered" type="button" class="button small" @click="reopen"><FolderOpen :size="15" /> Open {{ remembered.name }} again</button>
      <button type="button" class="button small" :class="{ quiet: remembered }" @click="choose"><FolderOpen v-if="!remembered" :size="15" /> {{ remembered ? 'Another folder' : 'Choose folder' }}</button>
    </template>
    <slot />
    <p v-if="refused" class="refused" role="status">
      Did the browser say the folder contains system files? It does that for anything in Program Files.
      <button type="button" @click="input?.click()">Pick it the other way</button> and choose the <b>Bundles</b> folder inside Rust’s. The browser may call it an upload, but the files stay on this computer. You’ll have to pick it again on your next visit.
    </p>
    <input ref="input" type="file" webkitdirectory multiple hidden @change="takeFiles" />
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.refused {
  flex-basis: 100%;
  max-width: 38em;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.5;
}

.refused button {
  color: var(--text);
  text-decoration: underline;
}
</style>
