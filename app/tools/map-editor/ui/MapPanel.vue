<script setup lang="ts">
import { ListChecks } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import HeightFiles from './HeightFiles.vue'

const emit = defineEmits<{ check: [] }>()
const editor = inject(editorKey)!
const document = computed(() => editor.document.value!)

const facts = computed(() => {
  const { size, objects, paths, grids, revision } = document.value
  void revision.value
  const count = (value: number) => value.toLocaleString('en-US')
  return [
    ['Size', `${count(size)} m`],
    ['Height map', `${count(grids.height.res)} × ${count(grids.height.res)}`],
    ['Ground, biomes, topology', `${count(grids.splat.res)} × ${count(grids.splat.res)}`],
    ['Objects', count(objects.size)],
    ['Roads, rivers and rails', count(paths.size)],
  ]
})
</script>

<template>
  <div class="panel-body">
    <label class="named name">Name <input v-model="document.name.value" class="field" maxlength="80" /></label>
    <dl><div v-for="[name, value] in facts" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></div></dl>
    <HeightFiles />
    <section>
      <h3>Check the map</h3>
      <p class="note">Looks for what keeps players from spawning, breaks loot, or can’t load.</p>
      <button type="button" class="button small main" @click="emit('check')"><ListChecks :size="15" /> Check the map</button>
    </section>
  </div>
</template>

<style scoped>
/* Names of maps are long. */
.panel-body .name {
  --columns: 42px minmax(0, 1fr);
}

dl {
  display: grid;
  gap: 3px;
  margin: 7px 0 0;
}

dl div {
  display: flex;
  justify-content: space-between;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
</style>
