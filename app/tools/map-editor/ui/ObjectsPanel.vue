<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, inject, ref } from 'vue'
import { editorKey } from '../editor'
import { readableName } from '../model/prefabs'

/** What is on the map, by kind of prefab. */
const editor = inject(editorKey)!
const query = ref('')

const kinds = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  void editor.prefabs.isKnown.value
  const counts = new Map<number, number>()
  for (const { prefab } of document?.objects.values() ?? []) counts.set(prefab, (counts.get(prefab) ?? 0) + 1)
  return [...counts].map(([prefab, count]) => {
    const path = editor.prefabs.pathOf(prefab) ?? ''
    return { prefab, count, path, name: path ? readableName(path) : `Prefab ${prefab}` }
  }).sort((a, b) => a.name.localeCompare(b.name))
})
const found = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return kinds.value.filter((x) => words.every((w) => `${x.path} ${x.name}`.toLowerCase().includes(w)))
})
const chosen = computed(() => new Set(editor.selected.value.map((x) => x.prefab)))

const allOf = (prefab: number) => [...editor.document.value!.objects.values()].filter((x) => x.prefab === prefab)

/** One after the other with each click. */
function next(prefab: number) {
  const all = allOf(prefab)
  const [key] = editor.selection.value
  const at = all[(all.findIndex((x) => x.key === key) + 1) % all.length]
  editor.tool.value = 'select'
  editor.select([at.key])
  editor.focus(at.position, at.category === 'Monument' ? 160 : 35)
}

function selectAll(prefab: number) {
  editor.tool.value = 'select'
  editor.selection.value = new Set(allOf(prefab).map((x) => x.key))
}
</script>

<template>
  <div class="panel-body">
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Find on this map" aria-label="Find on this map" /></div>
    <ul v-if="found.length" class="items tall">
      <li v-for="x in found.slice(0, 300)" :key="x.prefab">
        <button type="button" :aria-pressed="chosen.has(x.prefab)" :title="`${x.path}\nClick to go to the next one`" @click="next(x.prefab)"><span>{{ x.name }}</span></button>
        <button type="button" class="count" :title="`Select all ${x.count}`" @click="selectAll(x.prefab)">{{ x.count.toLocaleString('en-US') }}</button>
      </li>
    </ul>
    <p v-if="found.length > 300" class="note">{{ (found.length - 300).toLocaleString('en-US') }} more kinds. Search to find them.</p>
    <p v-else-if="!found.length" class="note">{{ kinds.length ? 'Nothing on this map has that in its path.' : 'There are no objects on this map yet.' }}</p>
  </div>
</template>

<style scoped>
.search {
  position: relative;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 7px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

.count {
  min-width: 38px;
  padding: 0 6px;
  border-radius: 3px;
  color: var(--faint);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.count:hover {
  color: var(--text);
}
</style>
