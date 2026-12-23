<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import FolderManager from '../rust-files/FolderManager.vue'

/** Rust's folder for every page that draws in 3D: which one it is, another one, or none. */
const props = defineProps<{ /** Someone came here for this block. */ isWanted?: boolean }>()

const root = useTemplateRef('root')
onMounted(() => {
  if (props.isWanted) root.value?.scrollIntoView({ block: 'center' })
})
</script>

<template>
  <section ref="root" class="block" aria-labelledby="game-files">
    <h3 id="game-files">Rust’s files on this computer</h3>
    <FolderManager />
    <p class="small-text">For every server and tool. The files are read here and never uploaded.</p>
  </section>
</template>

<style scoped>
.small-text {
  margin: 12px 0 0;
}
</style>
