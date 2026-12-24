<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { readableName } from '../model/prefabs'
import PrefabCard from './PrefabCard.vue'

/** As many prefabs next to each other as fit. Only those on screen exist: there are tens of thousands. */
const props = defineProps<{ paths: string[]; chosen: ReadonlySet<string>; marked: ReadonlySet<string>; thumbnails: Thumbnails | null }>()
defineEmits<{ choose: [path: string]; mark: [path: string]; grab: [path: string, event: PointerEvent] }>()

/** Of a tile with the gap below it (px). The narrowest is as wide as it is high. */
const HEIGHT = 106
const LEAST = 100
const GAP = 4
const root = useTemplateRef('root')
const width = ref(240)
const height = ref(400)
const scroll = ref(0)
const columns = computed(() => Math.max(1, Math.floor((width.value + GAP) / (LEAST + GAP))))
const first = computed(() => Math.max(0, Math.floor(scroll.value / HEIGHT) - 1) * columns.value)
const shown = computed(() => props.paths.slice(first.value, first.value + (Math.ceil(height.value / HEIGHT) + 3) * columns.value))

const names = computed(() => {
  const counts = new Map<string, number>()
  for (const x of props.paths) counts.set(readableName(x), (counts.get(readableName(x)) ?? 0) + 1)
  return counts
})

const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => {
  width.value = contentRect.width
  height.value = contentRect.height
})
onMounted(() => observer?.observe(root.value!))
onBeforeUnmount(() => observer?.disconnect())
watch(() => props.paths, () => root.value && (root.value.scrollTop = scroll.value = 0))
</script>

<template>
  <div ref="root" class="prefab-grid" @scroll.passive="scroll = root!.scrollTop">
    <div :style="{ height: `${Math.ceil(paths.length / columns) * HEIGHT}px` }">
      <div class="cards" :style="{ transform: `translateY(${(first / columns) * HEIGHT}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }">
        <PrefabCard v-for="x in shown" :key="x" :path="x" :thumbnails="thumbnails" :is-chosen="chosen.has(x)" :is-marked="marked.has(x)" :is-double="names.get(readableName(x))! > 1" @choose="$emit('choose', x)" @mark="$emit('mark', x)" @grab="$emit('grab', x, $event)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.prefab-grid {
  flex: 1;
  min-height: 0;
  padding: 0 6px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.cards {
  display: grid;
  grid-auto-rows: 102px;
  gap: 4px;
}
</style>
