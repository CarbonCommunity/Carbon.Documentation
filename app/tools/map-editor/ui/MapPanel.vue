<script setup lang="ts">
import { ListChecks } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey, FAR_ZONES } from '../editor'
import HeightFiles from './HeightFiles.vue'
import RangeField from './RangeField.vue'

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
    <label class="named">Name <input v-model="document.name.value" class="field" maxlength="80" /></label>
    <dl><div v-for="[name, value] in facts" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></div></dl>
    <section>
      <h3>View</h3>
      <label class="check" title="Shift S"><input v-model="editor.view.grid" type="checkbox" /> Map squares</label>
      <label class="check" title="Shift H"><input v-model="editor.view.contours" type="checkbox" /> Height lines</label>
      <label class="check" title="Shift N"><input v-model="editor.view.labels" type="checkbox" /> Monument names</label>
      <label class="check" title="Shift V"><input v-model="editor.view.zones" type="checkbox" /> Volumes and triggers</label>
      <RangeField v-if="editor.view.zones" v-model="editor.view.zoneRange" label="Volumes up to" :min="50" :max="FAR_ZONES" :step="50" unit="m" title="How far away they are drawn. All the way up shows all of them" />
      <RangeField v-model="editor.view.hour" label="Time of day" :min="6.5" :max="17.5" :step="0.25" unit="h" />
    </section>
    <HeightFiles />
    <section>
      <h3>Check the map</h3>
      <p class="note">Looks for what keeps players from spawning, breaks loot, or can’t load.</p>
      <button type="button" class="button small" @click="emit('check')"><ListChecks :size="15" /> Check the map</button>
    </section>
  </div>
</template>

<style scoped>
dl {
  display: grid;
  gap: 2px;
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
