<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { compareValues, useSort } from '../../../lib/sort'
import type { MapWorldInfo, Monument } from './world/map-data'
import { gridSquare } from './world/places'

const props = defineProps<{ world: MapWorldInfo | null; isLoading: boolean }>()
defineEmits<{ pick: [monument: Monument] }>()

const query = ref('')

interface Place {
  monument: Monument
  square: string
}
const sort = useSort<Place, 'name' | 'square'>(
  { name: { label: 'Name', value: (x) => x.monument.label }, square: { label: 'Square', value: (x) => x.square } },
  'name',
  (a, b) => compareValues(a.monument.label, b.monument.label) || compareValues(a.square, b.square)
)
const places = computed(() =>
  (props.world?.monuments ?? [])
    .filter((monument) => monument.label)
    .map((monument) => ({ monument, square: gridSquare(monument.position, props.world!.size) }))
)
const shown = computed(() => {
  const text = query.value.trim().toLowerCase()
  return sort.apply(text ? places.value.filter((x) => x.monument.label.toLowerCase().includes(text) || x.square.toLowerCase() === text) : places.value)
})
</script>

<template>
  <section class="monuments" aria-label="Monuments">
    <div v-if="places.length" class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Name or square, like D11" aria-label="Find a monument" /></div>
    <div v-if="shown.length > 1" class="orders" role="group" aria-label="Order by"><SortHead :sort="sort" by="name" is-plain /><SortHead :sort="sort" by="square" is-plain is-right /></div>
    <ul v-if="shown.length">
      <li v-for="{ monument, square } in shown" :key="monument.position.join()">
        <button type="button" @click="$emit('pick', monument)">
          <span>{{ monument.label }}</span
          ><code>{{ square }}</code>
        </button>
      </li>
    </ul>
    <p v-else-if="places.length">Nothing matches “{{ query.trim() }}”.</p>
    <p v-else-if="isLoading">Monuments show up here once the map has loaded.</p>
    <p v-else>The server sent no monuments for this map.</p>
  </section>
</template>

<style scoped>
.monuments {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search {
  position: relative;
  flex: none;
  padding: 2px 8px 6px;
}

.search svg {
  position: absolute;
  top: 7px;
  left: 15px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

ul {
  min-height: 0;
  padding: 0 0 6px;
  overflow-y: auto;
  list-style: none;
}

ul,
.orders {
  scrollbar-width: thin;
  scrollbar-gutter: stable;
}

.orders {
  overflow: hidden;
  display: flex;
  flex: none;
  justify-content: space-between;
  padding: 0 11px 3px;
  color: var(--faint);
  font-size: 12px;
}

li button {
  display: flex;
  gap: 10px;
  align-items: baseline;
  justify-content: space-between;
  width: 100%;
  padding: 2px 11px;
  text-align: left;
}

li button:hover {
  background: var(--hover);
}

li button:focus-visible {
  outline-offset: -2px;
}

code {
  color: var(--faint);
  font-size: 11.5px;
}

p {
  padding: 4px 11px 10px;
  color: var(--muted);
}
</style>
