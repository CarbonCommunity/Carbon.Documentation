<script setup lang="ts">
import { PowerOff, X } from '@lucide/vue'
import { computed } from 'vue'
import FolderPicker from './FolderPicker.vue'
import { useRustFiles } from './use-rust-files'

/** Which of Rust's folders every tool reads from: another one, or none. */

// Looking at this is no reason to read gigabytes. A folder picked here stays open for the page after it.
const files = useRustFiles(30_000, false)
const { folder, step, found, indexed, library, known, error, unload, forget } = files

const count = (value: number, one: string, many: string) => `${value.toLocaleString('en-US')} ${value === 1 ? one : many}`
const about = computed(() => {
  if (!library.value) return ''
  const { bundles, unreadable, unityRevision, prefabCount, totalBytes } = library.value
  // Most of a Ferrite client is in files next to its pack, which nobody has added up.
  const kind = unityRevision ? [count(bundles, 'bundle', 'bundles'), `${(totalBytes / 2 ** 30).toFixed(1)} GB`] : ['a Ferrite pack']
  const parts = [...kind, count(prefabCount, 'prefab', 'prefabs')]
  if (unreadable) parts.push(`${count(unreadable, 'file', 'files')} couldn’t be read`)
  return parts.join(', ')
})
</script>

<template>
  <div class="manager">
    <p role="status">
      <template v-if="step">Opening <b>{{ folder }}</b><template v-if="step === 'index'">, {{ indexed.toLocaleString('en-US') }} of {{ count(found, 'file', 'files') }}</template></template>
      <template v-else-if="library"><b>{{ folder }}</b> is open: {{ about }}.</template>
      <template v-else-if="known"><b>{{ known }}</b> is picked. It opens when a page needs it.</template>
      <template v-else>Pick the folder Rust is installed in to look through its assets and see your server in 3D. With Steam that’s steamapps › common › Rust. A Ferrite client works too.</template>
    </p>
    <p v-if="error" class="problem" role="alert">{{ error }}</p>
    <FolderPicker :files="files">
      <button v-if="library" type="button" class="button small quiet" title="Frees the memory the files take. The folder stays picked and opens again when a page needs it" @click="unload"><PowerOff :size="15" /> Unload</button>
      <button v-if="library || known || step" type="button" class="button small quiet" title="Unloads the files and forgets the folder" @click="forget"><X :size="15" /> Remove</button>
    </FolderPicker>
  </div>
</template>

<style scoped>
.manager {
  display: grid;
  gap: 12px;
}

b {
  overflow-wrap: anywhere;
}

.problem {
  color: var(--warn);
}
</style>
