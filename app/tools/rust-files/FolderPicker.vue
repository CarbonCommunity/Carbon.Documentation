<script setup lang="ts">
import { FolderOpen } from '@lucide/vue'
import { useTemplateRef } from 'vue'
import { supportsDirectoryPicker } from './folder'
import type { RustFiles } from './use-rust-files'

/** The buttons that open Rust's Bundles folder, in any browser. */
const props = defineProps<{ files: RustFiles }>()
const { library, remembered, pick, pickFromInput, reopen } = props.files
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
    <input ref="input" type="file" webkitdirectory multiple hidden @change="takeFiles" />
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
