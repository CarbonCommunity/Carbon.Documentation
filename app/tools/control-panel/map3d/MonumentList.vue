<script setup lang="ts">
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
    <input v-if="places.length" v-model="query" class="field" type="search" placeholder="Name or square, like D11" aria-label="Find a monument" />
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
  min-height: 0;
}

.field {
  flex: none;
  width: auto;
  min-height: 36px;
  margin: 12px;
  padding: 5px 10px;
  font-size: 14px;
}

ul {
  min-height: 0;
  padding: 0 0 8px;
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
  padding: 0 16px 4px;
  color: var(--muted);
  font-size: 12.5px;
}

li button {
  display: flex;
  gap: 12px;
  align-items: baseline;
  justify-content: space-between;
  width: 100%;
  padding: 6px 16px;
  font-size: 14.5px;
  line-height: 1.45;
  text-align: left;
}

li button:hover {
  background: var(--raised);
}

li button:focus-visible {
  outline-offset: -2px;
}

code {
  color: var(--faint);
  font-size: 12.5px;
}

p {
  padding: 12px 16px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}
</style>
