<script setup lang="ts">
import { FolderOpen, X } from '@lucide/vue'
import { useTemplateRef } from 'vue'
import { supportsDirectoryPicker } from './bundles/folder'
import type { useBundles } from './bundles/use-bundles'

const props = defineProps<{ bundles: ReturnType<typeof useBundles> }>()

const { folder, step, library, missing, error, problems, remembered, pick, pickFromInput, reopen, forget } = props.bundles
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
  <section class="files" aria-labelledby="map3d-files">
    <h3 id="map3d-files">Rust’s models</h3>
    <template v-if="library">
      <p>
        {{ library.prefabCount.toLocaleString('en') }} prefabs from <strong>{{ folder }}</strong>
        <template v-if="library.unreadable">. {{ library.unreadable }} {{ library.unreadable === 1 ? 'file' : 'files' }} couldn’t be read</template>
      </p>
      <p v-if="missing" class="problem">{{ missing.toLocaleString('en') }} {{ missing === 1 ? 'kind' : 'kinds' }} of objects on this map couldn’t be loaded. Your game may be older or newer than the server.</p>
      <p v-for="problem in problems" :key="problem" class="problem">{{ problem }}</p>
      <div class="actions">
        <button type="button" class="button small" @click="choose"><FolderOpen :size="15" /> Change</button>
        <button type="button" class="button small quiet" @click="forget"><X :size="15" /> Remove</button>
      </div>
    </template>
    <template v-else-if="!step">
      <p>Have Rust on this computer? Pick its <code>Bundles</code> folder to see buildings, rocks, trees and real ground. The files are read here and never uploaded.</p>
      <div class="actions">
        <button v-if="remembered" type="button" class="button small" @click="reopen"><FolderOpen :size="15" /> Open {{ remembered.name }} again</button>
        <button type="button" class="button small" :class="{ quiet: remembered }" @click="choose"><FolderOpen v-if="!remembered" :size="15" /> {{ remembered ? 'Another folder' : 'Choose folder' }}</button>
      </div>
      <p class="where">Steam › steamapps › common › Rust › Bundles</p>
    </template>
    <p v-else>Reading {{ folder }}</p>
    <p v-if="error" class="problem" role="alert">{{ error }}</p>
    <input ref="input" type="file" webkitdirectory multiple hidden @change="takeFiles" />
  </section>
</template>

<style scoped>
.files {
  display: grid;
  flex: none;
  gap: 10px;
  padding: 14px 16px 16px;
  border-top: 1px solid var(--line);
}

h3 {
  font-size: 14.5px;
}

p {
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.5;
}

strong {
  color: var(--text);
  font-weight: 560;
}

code {
  color: var(--text);
  font-size: 0.92em;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.where {
  color: var(--faint);
  font-size: 12.5px;
}

.problem {
  color: var(--warn);
}
</style>
