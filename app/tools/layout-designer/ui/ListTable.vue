<script setup lang="ts">
import { ArrowUpDown, Plus, X } from '@lucide/vue'
import { compareValues } from '../../../lib/sort'
import type { ListColumn, ListColumnKind, ListDataSource } from '../model/types'
import { updateDataSource } from '../state/sources'
import ItemPicker from './inspector/ItemPicker.vue'
import SelectInput from './inspector/SelectInput.vue'
import TextInput from './inspector/TextInput.vue'

const props = defineProps<{ source: ListDataSource }>()

const KINDS: { value: ListColumnKind; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'itemid', label: 'Item' },
  { value: 'url', label: 'Image link' },
]

const set = (patch: Partial<Pick<ListDataSource, 'typeName' | 'columns' | 'items'>>) => updateDataSource(props.source.id, patch)

function addColumn() {
  const taken = new Set(props.source.columns.map((x) => x.key))
  let n = taken.size + 1
  while (taken.has(`Column${n}`)) n++
  set({ columns: [...props.source.columns, { key: `Column${n}`, kind: 'text' }] })
}

/** The rows are stored by column name, so they move along. */
function renameColumn({ key }: ListColumn, value: string) {
  const next = value.trim()
  if (!next || props.source.columns.some((x) => x.key === next)) return
  set({
    columns: props.source.columns.map((x) => (x.key === key ? { ...x, key: next } : x)),
    items: props.source.items.map(({ [key]: moved, ...row }) => (moved === undefined ? row : { ...row, [next]: moved })),
  })
}

const setKind = (column: ListColumn, kind: ListColumnKind) => set({ columns: props.source.columns.map((x) => (x.key === column.key ? { ...x, kind } : x)) })
/** The last sorting, with the order from before it. Forgotten once a row changes. */
let sorted: { key: string; isDown: boolean; before: ListDataSource['items']; after: string } | null = null

/** Rows are shown in the order they're stored in, so this moves them. Up, down, and back to how they were. */
function sortBy({ key }: ListColumn) {
  const { items } = props.source
  const last = sorted?.after === JSON.stringify(items) ? sorted : null
  const before = last?.before ?? items
  if (last?.key === key && last.isDown) {
    sorted = null
    return set({ items: before })
  }
  const isDown = last?.key === key
  const after = [...before].sort((a, b) => compareValues(a[key], b[key], isDown))
  sorted = { key, isDown, before, after: JSON.stringify(after) }
  set({ items: after })
}

const removeColumn = ({ key }: ListColumn) => set({ columns: props.source.columns.filter((x) => x.key !== key), items: props.source.items.map(({ [key]: _, ...row }) => row) })
const setCell = (index: number, key: string, value: string) => set({ items: props.source.items.map((row, i) => (i === index ? { ...row, [key]: value } : row)) })
</script>

<template>
  <div class="table">
    <table>
      <thead>
        <tr>
          <th v-for="column in source.columns" :key="column.key" scope="col">
            <div class="head">
              <TextInput :value="column.key" label="Column name" @change="renameColumn(column, $event)" />
              <button type="button" :disabled="source.items.length < 2" :aria-label="`Sort the rows by ${column.key}`" title="Sort the rows by this column. Again turns them around, and a third time puts them back" @click="sortBy(column)"><ArrowUpDown :size="13" /></button>
              <button type="button" :disabled="source.columns.length < 2" :aria-label="`Delete the column ${column.key}`" title="Delete the column" @click="removeColumn(column)"><X :size="14" /></button>
            </div>
            <SelectInput :value="column.kind" :options="KINDS" :label="`What ${column.key} holds`" @change="setKind(column, $event)" />
          </th>
          <td><button type="button" aria-label="Add a column" title="Add a column" @click="addColumn"><Plus :size="15" /></button></td>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in source.items" :key="index">
          <td v-for="column in source.columns" :key="column.key">
            <ItemPicker v-if="column.kind === 'itemid'" :value="Number(row[column.key]) || 0" :label="`${column.key}, row ${index + 1}`" @change="setCell(index, column.key, String($event))" />
            <TextInput v-else :value="row[column.key] ?? ''" :label="`${column.key}, row ${index + 1}`" @change="setCell(index, column.key, $event)" />
          </td>
          <td><button type="button" :disabled="source.items.length < 2" :aria-label="`Delete row ${index + 1}`" title="Delete the row" @click="set({ items: source.items.filter((_, i) => i !== index) })"><X :size="14" /></button></td>
        </tr>
      </tbody>
    </table>
  </div>
  <div class="foot">
    <button type="button" class="button small" @click="set({ items: [...source.items, {}] })"><Plus :size="15" />Add a row</button>
    <label>C# type <TextInput mono :value="source.typeName" @change="$event.trim() && set({ typeName: $event.trim() })" /></label>
  </div>
</template>

<style scoped>
.table {
  overflow-x: auto;
}

table {
  border-collapse: collapse;
}

th,
td {
  min-width: 110px;
  padding: 0 4px 4px 0;
  font-weight: 400;
  vertical-align: top;
}

tr > :last-child {
  min-width: 0;
  vertical-align: middle;
}

.head {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-bottom: 4px;
}

:is(.head, td) > button {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 26px;
  color: var(--faint);
}

:is(.head, td) > button:hover:enabled {
  color: var(--text);
}

.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  color: var(--muted);
  font-size: 13.5px;
}

.foot label {
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: 190px;
  white-space: nowrap;
}
</style>
