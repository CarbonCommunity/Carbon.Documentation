<script setup lang="ts">
import { X } from '@lucide/vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import type { useBundles } from './use-bundles'

const props = defineProps<{ bundles: ReturnType<typeof useBundles> }>()

const { files, step, missing, error, problems } = props.bundles
const { folder, library, forget } = files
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
      <FolderPicker :files="files"><button type="button" class="button small quiet" @click="forget"><X :size="15" /> Remove</button></FolderPicker>
    </template>
    <template v-else-if="!step">
      <p>Have Rust on this computer? Pick the folder it’s installed in to see buildings, rocks, trees and real ground. The files are read here and never uploaded.</p>
      <FolderPicker :files="files" />
      <p class="where">Steam › steamapps › common › Rust, or a Ferrite client’s folder</p>
    </template>
    <p v-else>Reading {{ folder }}</p>
    <p v-if="error" class="problem" role="alert">{{ error }}</p>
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

.where {
  color: var(--faint);
  font-size: 12.5px;
}

.problem {
  color: var(--warn);
}
</style>
