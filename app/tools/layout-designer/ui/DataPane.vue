<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { computed } from 'vue'
import type { DataSource } from '../model/types'
import { confirmDialog } from '../state/dialogs'
import { dataSources, elements } from '../state/document'
import { addDataSource, removeDataSource, updateDataSource } from '../state/sources'
import ListTable from './ListTable.vue'
import TextInput from './inspector/TextInput.vue'

const uses = computed(() => {
  const count = new Map<string, number>()
  for (const el of elements.value) for (const id of [el.repeat?.source, ...Object.values(el.bindings ?? {})]) if (id) count.set(id, (count.get(id) ?? 0) + 1)
  return count
})

async function destroy({ id, name }: DataSource) {
  const used = uses.value.get(id)
  if (used && !(await confirmDialog({ title: `Delete “${name}”?`, text: `${used === 1 ? 'One element gets' : `${used} elements get`} its content from here and will show its own again.`, confirm: 'Delete', danger: true }))) return
  removeDataSource(id)
}
</script>

<template>
  <div class="data">
    <div v-if="!dataSources.length" class="empty">
      <p>A text you can use in many places, or a list that a container draws row by row. The names become fields in your plugin.</p>
      <div>
        <button type="button" class="button small" @click="addDataSource('text')">Add a text</button>
        <button type="button" class="button small" @click="addDataSource('list')">Add a list</button>
      </div>
    </div>
    <section v-for="source in dataSources" :key="source.id" :aria-label="source.name">
      <header>
        <TextInput :value="source.name" label="Name" @change="$event.trim() && updateDataSource(source.id, { name: $event.trim() })" />
        <span>{{ uses.get(source.id) ? `used ${uses.get(source.id)}×` : 'not used' }}</span>
        <button type="button" :aria-label="`Delete ${source.name}`" title="Delete" @click="destroy(source)"><Trash2 :size="15" /></button>
      </header>
      <TextInput v-if="source.kind === 'text'" :value="source.value" label="Text" :lines="2" @change="updateDataSource(source.id, { value: $event })" />
      <ListTable v-else :source="source" />
    </section>
  </div>
</template>

<style scoped>
.empty {
  display: grid;
  gap: 12px;
  padding: 14px;
  color: var(--muted);
  font-size: 14px;
}

.empty div {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--line);
}

header {
  display: flex;
  align-items: center;
  gap: 10px;
}

header span {
  flex: none;
  color: var(--faint);
  font-size: 12.5px;
}

header button {
  color: var(--faint);
}

header button:hover {
  color: var(--bad);
}
</style>
