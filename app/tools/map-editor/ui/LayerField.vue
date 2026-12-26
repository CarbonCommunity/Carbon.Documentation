<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed } from 'vue'
import type { Layer } from '../model/layers'

/** Which grounds, biomes or topologies count, as the bits of a number. */
const props = defineProps<{ label: string; layers: Layer[]; /** Nothing chosen means all of them. */ isAllByDefault?: boolean }>()
const value = defineModel<number>({ required: true })

const every = computed(() => (props.layers.length === 31 ? 0x7fffffff : (1 << props.layers.length) - 1))
const isAll = computed(() => (value.value & every.value) === every.value)
/** A few of them all show. Topologies are too many for that. */
const isShort = computed(() => props.layers.length < 10)
const has = (x: Layer) => (value.value & (1 << x.index)) !== 0
const chosen = computed(() => (isAll.value ? [] : props.layers.filter(has)))
const others = computed(() => (isAll.value ? props.layers : props.layers.filter((x) => !has(x))))

function flip(layer: Layer) {
  const next = (value.value & every.value) ^ (1 << layer.index)
  value.value = props.isAllByDefault && (next === 0 || next === every.value) ? -1 : next
}

function add(event: Event) {
  const select = event.target as HTMLSelectElement
  const bit = 1 << Number(select.value)
  value.value = isAll.value ? bit : (value.value & every.value) | bit
  select.value = ''
}
</script>

<template>
  <div class="layers" role="group" :aria-label="label">
    <template v-if="isShort"><button v-for="x in layers" :key="x.index" type="button" :aria-pressed="has(x)" @click="flip(x)"><i :style="{ background: x.color }" />{{ x.name }}</button></template>
    <template v-else>
      <span v-if="isAll" class="none">Anywhere</span>
      <span v-else-if="!chosen.length" class="none">{{ isAllByDefault ? 'Nowhere' : 'Nothing' }}</span>
      <button v-for="x in chosen" :key="x.index" type="button" aria-pressed="true" :title="`Take ${x.name} out. ${x.about ?? ''}`" @click="flip(x)"><i :style="{ background: x.color }" />{{ x.name }}<X :size="11" /></button>
      <select v-if="others.length" aria-label="Add one" @change="add"><option value="">Add…</option><option v-for="x in others" :key="x.index" :value="x.index">{{ x.name }}</option></select>
    </template>
  </div>
</template>

<style scoped>
.layers {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

button,
select {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border: 0;
  border-radius: 0;
  background: var(--well);
  color: var(--faint);
  font-size: 12.5px;
}

button:hover,
select:hover {
  background: var(--hover);
}

button[aria-pressed='true'] {
  background: var(--raised);
  color: var(--text);
}

button:not([aria-pressed='true']) i {
  opacity: 0.3;
}

i {
  width: 8px;
  height: 8px;
}

select {
  width: 72px;
}

.none {
  align-self: center;
  padding-right: 6px;
  color: var(--muted);
}
</style>
