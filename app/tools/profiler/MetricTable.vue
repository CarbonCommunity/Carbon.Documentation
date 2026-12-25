<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronRight } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import VirtualList from '../lib/VirtualList.vue'
import { signed } from './format'
import { CHANGE, type Column, type Row } from './rows'

const props = defineProps<{ rows: Row[]; columns: Column[]; label: string; nameLabel: string; isSigned?: boolean; canOpen?: boolean; hasChange?: boolean; /** The column it starts sorted by, largest first */ start: string }>()
const emit = defineEmits<{ open: [row: Row] }>()
const sort = defineModel<string>('sort', { required: true })
const isAscending = defineModel<boolean>('ascending', { required: true })

const list = ref<{ toStart: () => void }>()

const shown = computed<Column[]>(() => {
  if (!props.hasChange) return props.columns
  const main = props.columns[0]
  const change: Column = { key: CHANGE, label: 'Change', hint: `${main.label} compared to the earlier recording`, csv: '', format: (value) => (value === 0 ? 'same' : signed(value, main.format)) }
  return [main, change, ...props.columns.slice(1)]
})

const byColumn = computed(() => (sort.value === 'name' ? props.columns[0].key : sort.value))

const sorted = computed(() => {
  const direction = isAscending.value ? 1 : -1
  const key = sort.value
  if (key === 'name') return [...props.rows].sort((a, b) => direction * a.title.localeCompare(b.title, 'en'))
  const size = (row: Row) => (key === CHANGE || props.isSigned ? Math.abs(row.values[key]) : row.values[key])
  return [...props.rows].sort((a, b) => direction * (size(a) - size(b)))
})

const largest = computed(() => props.rows.reduce((max, row) => Math.max(max, Math.abs(row.values[byColumn.value])), 0))
const share = (row: Row) => (largest.value ? Math.abs(row.values[byColumn.value]) / largest.value : 0)

function sortBy(key: string) {
  const first = key === 'name'
  if (sort.value !== key) {
    sort.value = key
    isAscending.value = first
  } else if (isAscending.value === first) isAscending.value = !first
  else {
    // The third press goes back to how the list started.
    sort.value = props.start
    isAscending.value = false
  }
}

const show = (column: Column, row: Row) => (props.isSigned && column.key !== 'instanceSize' ? signed(row.values[column.key], column.format) : column.format(row.values[column.key]))
/** Narrow screens have room for the sorted column and the change. */
const isKept = (key: string) => key === byColumn.value || (props.hasChange && (key === CHANGE || (sort.value === CHANGE && key === props.columns[0].key)))
const direction = (key: string) => (sort.value !== key ? 'none' : isAscending.value ? 'ascending' : 'descending')

watch([sort, isAscending], () => list.value?.toStart())
</script>

<template>
  <div class="metrics" role="table" :aria-label="label" :aria-rowcount="rows.length + 1" :style="{ '--columns': shown.length }">
    <div role="row" class="head">
      <div role="columnheader" :aria-sort="direction('name')" class="name">
        <button type="button" @click="sortBy('name')">{{ nameLabel }} <component :is="isAscending ? ArrowUp : ArrowDown" v-if="sort === 'name'" :size="13" /></button>
      </div>
      <div v-for="column in shown" :key="column.key" role="columnheader" :aria-sort="direction(column.key)">
        <button type="button" :title="column.hint" :class="{ active: sort === column.key }" @click="sortBy(column.key)">
          <component :is="isAscending ? ArrowUp : ArrowDown" v-if="sort === column.key" :size="13" />{{ column.label }}
        </button>
      </div>
    </div>

    <VirtualList ref="list" :items="sorted" :row-height="60" :item-key="(row) => row.key" max-height="min(600px, 72dvh)">
      <template #default="{ item: row }">
        <div class="line" :class="{ opens: canOpen }">
          <div role="cell" class="name">
            <button v-if="canOpen" type="button" class="title" :title="row.full" @click="emit('open', row)">{{ row.title }}</button>
            <span v-else class="title" :title="row.full">{{ row.title }}</span>
            <small>{{ row.detail }}</small>
          </div>
          <div
            v-for="column in shown"
            :key="column.key"
            role="cell"
            class="value"
            :class="{ active: byColumn === column.key, kept: isKept(column.key), worse: (column.key === CHANGE || isSigned) && row.values[column.key] > 0, better: (column.key === CHANGE || isSigned) && row.values[column.key] < 0 }"
          >
            {{ show(column, row) }}
          </div>
          <ChevronRight v-if="canOpen" class="arrow" :size="16" />
          <span class="bar" aria-hidden="true"><span :style="{ width: `${share(row) * 100}%` }" /></span>
        </div>
      </template>
    </VirtualList>
  </div>
</template>

<style scoped>
.metrics {
  border-top: 1px solid var(--line-strong);
}

.head,
.line {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(var(--columns), minmax(84px, 108px)) 16px;
  gap: 16px;
  align-items: center;
}

.head {
  height: 38px;
  padding-right: 12px;
  border-bottom: 1px solid var(--line);
  text-align: right;
}

.head .name {
  text-align: left;
}

.head button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 540;
  white-space: nowrap;
}

.head button:hover,
.head .active {
  color: var(--text);
}

.line {
  position: relative;
  height: 100%;
  padding-right: 12px;
  border-bottom: 1px solid var(--line);
}

.line.opens:hover {
  background: var(--surface);
}

.line .name {
  min-width: 0;
  padding-bottom: 4px;
}

.title,
small {
  display: block;
  overflow: hidden;
  max-width: 100%;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title {
  font-size: 15.5px;
  font-weight: 580;
  line-height: 1.4;
}

button.title::after {
  position: absolute;
  inset: 0;
  content: '';
}

button.title:focus-visible {
  outline: none;
}

button.title:focus-visible::after {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

small {
  color: var(--faint);
  font-size: 13px;
  line-height: 1.4;
}

.value {
  color: var(--muted);
  font-size: 14.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.value.active {
  color: var(--text);
  font-weight: 600;
}

.value.worse {
  color: var(--bad);
}

.value.better {
  color: var(--good);
}

.arrow {
  color: var(--faint);
}

.bar {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 3px;
}

.bar span {
  display: block;
  height: 100%;
  background: var(--ember);
}

@media (max-width: 820px) {
  .head {
    display: none;
  }

  .line {
    display: flex;
    gap: 14px;
  }

  .line .name {
    flex: 1;
  }

  .value:not(.kept) {
    display: none;
  }
}
</style>
