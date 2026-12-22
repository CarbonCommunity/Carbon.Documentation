<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, useTemplateRef } from 'vue'
import FolderPicker from '../rust-files/FolderPicker.vue'
import { useRustFiles } from '../rust-files/use-rust-files'
import { number } from './format'

/** Rust's folder for every page that draws in 3D: which one it is, another one, or none. */
const props = defineProps<{ /** Someone came here for this block. */ isWanted?: boolean }>()

// Looking at the settings is no reason to read gigabytes. A folder picked here stays open for the page after it.
const files = useRustFiles(30_000, false)
const { folder, step, found, indexed, library, known, error, forget } = files

const root = useTemplateRef('root')
onMounted(() => {
  if (props.isWanted) root.value?.scrollIntoView({ block: 'center' })
})
</script>

<template>
  <section ref="root" class="block" aria-labelledby="game-files">
    <h3 id="game-files">Rust’s files on this computer</h3>
    <p role="status">
      <template v-if="step">Opening <b>{{ folder }}</b><template v-if="step === 'index'">, {{ number(indexed) }} of {{ number(found) }} files</template></template>
      <template v-else-if="library"><b>{{ folder }}</b> is open, with {{ number(library.prefabCount) }} prefabs.</template>
      <template v-else-if="known"><b>{{ known }}</b> is picked. It opens when a page needs it.</template>
      <template v-else>Pick the folder Rust is installed in to see the map, players and entities in 3D. With Steam that’s steamapps › common › Rust. A Ferrite client works too.</template>
    </p>
    <p v-if="error" class="problem" role="alert">{{ error }}</p>
    <FolderPicker :files="files">
      <button v-if="library || known || step" type="button" class="button small quiet" title="Unloads the files and forgets the folder" @click="forget"><X :size="15" /> Remove</button>
    </FolderPicker>
    <p class="small-text">For every server and page. The files are read here and never uploaded.</p>
  </section>
</template>

<style scoped>
p {
  margin-bottom: 12px;
}

.small-text {
  margin: 12px 0 0;
}

.problem {
  color: var(--warn);
}
</style>
