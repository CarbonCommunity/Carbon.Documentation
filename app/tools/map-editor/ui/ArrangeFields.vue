<script setup lang="ts">
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, FlipHorizontal2, FlipVertical2, Layers, MoveHorizontal, MoveVertical, Rows3, UnfoldVertical, FoldVertical } from '@lucide/vue'
import { type Component, computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { editorKey } from '../editor'
import { lengthOf, routeKind, routeLabel } from '../model/routes'
import RangeField from './RangeField.vue'

/** Bringing what is selected into order, making more of it, and making it look less copied. */
const editor = inject(editorKey)!
const { selected, repeat, shuffle } = editor
const tab = ref<'order' | 'repeat' | 'vary' | null>(null)

type Action = { name: string; icon: Component; run: () => void; needs?: number }
/** West, east and so on as the map is seen from above, with north up. */
const SIDES: Action[] = [
  { name: 'West sides in line', icon: AlignStartVertical, run: () => editor.align(0, -1) },
  { name: 'Middles in line, from north to south', icon: AlignCenterVertical, run: () => editor.align(0, 0) },
  { name: 'East sides in line', icon: AlignEndVertical, run: () => editor.align(0, 1) },
  { name: 'North sides in line', icon: AlignStartHorizontal, run: () => editor.align(2, 1) },
  { name: 'Middles in line, from west to east', icon: AlignCenterHorizontal, run: () => editor.align(2, 0) },
  { name: 'South sides in line', icon: AlignEndHorizontal, run: () => editor.align(2, -1) },
  { name: 'Tops equally high', icon: ArrowUpToLine, run: () => editor.align(1, 1) },
  { name: 'Middles equally high', icon: FoldVertical, run: () => editor.align(1, 0) },
  { name: 'Bottoms equally high', icon: ArrowDownToLine, run: () => editor.align(1, -1) },
]
const MORE: Action[] = [
  { name: 'Same gaps from west to east', icon: MoveHorizontal, run: () => editor.distribute(0), needs: 3 },
  { name: 'Same gaps from north to south', icon: MoveVertical, run: () => editor.distribute(2), needs: 3 },
  { name: 'Same gaps from bottom to top', icon: UnfoldVertical, run: () => editor.distribute(1), needs: 3 },
  { name: 'Next to each other, touching', icon: Rows3, run: () => editor.lineUp() },
  { name: 'On top of each other', icon: Layers, run: () => editor.stack() },
  { name: 'Mirror from west to east', icon: FlipHorizontal2, run: () => editor.mirror(0) },
  { name: 'Mirror from north to south', icon: FlipVertical2, run: () => editor.mirror(2) },
]

const paths = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  return tab.value === 'repeat' ? [...(document?.paths.values() ?? [])] : []
})
watch([() => repeat.pattern, paths], () => {
  if (repeat.pattern === 'path' && !paths.value.some((x) => x.key === repeat.path)) repeat.path = paths.value[0]?.key ?? null
})

// Its own size and a bit is a good start for the way from one to the next.
watch(tab, (value) => {
  if (value !== 'repeat' || !selected.value.length || selected.value.length > 200) return
  const box = selected.value.map((x) => editor.boundsOf(x)).reduce((all, x) => all.union(x))
  repeat.gap = Math.min(80, Math.max(0.5, Math.round((box.max.x - box.min.x) * 10) / 10))
  repeat.radius = Math.min(150, Math.max(repeat.radius, Math.round(repeat.gap * 2)))
})

const isRepeating = computed(() => tab.value === 'repeat')
watch([isRepeating, selected, () => ({ ...repeat })], () => (editor.preview.value = isRepeating.value ? editor.copiesOf().flat() : []), { immediate: true })
const made = computed(() => (selected.value.length ? editor.preview.value.length / selected.value.length : 0))
onBeforeUnmount(() => (editor.preview.value = []))

watch(() => shuffle.minSize, (value) => (shuffle.maxSize = Math.max(shuffle.maxSize, value)))
watch(() => shuffle.maxSize, (value) => (shuffle.minSize = Math.min(shuffle.minSize, value)))
const flip = (value: NonNullable<typeof tab.value>) => (tab.value = tab.value === value ? null : value)
</script>

<template>
  <section>
    <div class="segments" role="group" aria-label="Arrange">
      <button v-if="selected.length > 1" type="button" :aria-pressed="tab === 'order'" title="Bring them in line, or on top of each other" @click="flip('order')">Align</button>
      <button type="button" :aria-pressed="tab === 'repeat'" title="Copies in a row, a circle or along a road" @click="flip('repeat')">Repeat</button>
      <button type="button" :aria-pressed="tab === 'vary'" title="Turn and size each of them a little differently" @click="flip('vary')">Vary</button>
    </div>
    <template v-if="tab === 'order' && selected.length > 1">
      <div class="actions" role="group" aria-label="In line"><button v-for="x in SIDES" :key="x.name" type="button" class="icon" :title="x.name" :aria-label="x.name" @click="x.run"><component :is="x.icon" :size="15" /></button></div>
      <div class="actions" role="group" aria-label="In order"><button v-for="x in MORE" :key="x.name" type="button" class="icon" :title="x.name" :aria-label="x.name" :disabled="selected.length < (x.needs ?? 2)" @click="x.run"><component :is="x.icon" :size="15" /></button></div>
    </template>
    <template v-if="tab === 'repeat'">
      <div class="named"><span>Shape</span><div class="segments" role="group" aria-label="Shape">
        <button type="button" :aria-pressed="repeat.pattern === 'row'" @click="repeat.pattern = 'row'">Row</button>
        <button type="button" :aria-pressed="repeat.pattern === 'circle'" @click="repeat.pattern = 'circle'">Circle</button>
        <button type="button" :aria-pressed="repeat.pattern === 'path'" @click="repeat.pattern = 'path'">Road</button>
      </div></div>
      <label v-if="repeat.pattern === 'path'" class="named">Along
        <select v-model="repeat.path" class="field"><option v-if="!paths.length" :value="null">There is no road yet</option><option v-for="x in paths" :key="x.key" :value="x.key">{{ x.name }}, {{ routeLabel(routeKind(x)).toLowerCase() }}, {{ Math.round(lengthOf(x.nodes)).toLocaleString('en-US') }} m</option></select>
      </label>
      <RangeField v-else v-model="repeat.count" label="How many" :min="2" :max="100" />
      <RangeField v-if="repeat.pattern !== 'circle'" v-model="repeat.gap" label="One every" :min="0.5" :max="200" :step="0.1" unit="m" />
      <template v-if="repeat.pattern === 'row'">
        <RangeField v-model="repeat.direction" label="Direction" :min="0" :max="360" :step="5" unit="°" />
        <RangeField v-model="repeat.rows" label="Rows" :min="1" :max="50" />
      </template>
      <RangeField v-if="repeat.pattern === 'circle'" v-model="repeat.radius" label="Radius" :min="1" :max="300" :step="0.5" unit="m" />
      <template v-if="repeat.pattern === 'path'">
        <RangeField v-model="repeat.aside" label="From its middle" :min="-60" :max="60" :step="0.5" unit="m" />
        <label class="check"><input v-model="repeat.isBothSides" type="checkbox" /> On both sides</label>
      </template>
      <label v-if="repeat.pattern !== 'row'" class="check"><input v-model="repeat.turns" type="checkbox" /> {{ repeat.pattern === 'circle' ? 'Turn with the circle' : 'Turn with the road' }}</label>
      <label class="check"><input v-model="repeat.followsGround" type="checkbox" /> Follow the ground</label>
      <button type="button" class="button small primary" :disabled="!made" @click="editor.makeCopies(), (tab = null)">{{ made === 1 ? 'Make 1 copy' : `Make ${made.toLocaleString('en-US')} copies` }}</button>
    </template>
    <template v-if="tab === 'vary'">
      <RangeField v-model="shuffle.turn" label="Turn up to" :min="0" :max="180" unit="°" />
      <RangeField v-model="shuffle.minSize" label="Smallest" :min="0.1" :max="5" :step="0.05" unit="×" />
      <RangeField v-model="shuffle.maxSize" label="Largest" :min="0.1" :max="5" :step="0.05" unit="×" />
      <RangeField v-model="shuffle.move" label="Move up to" :min="0" :max="50" :step="0.5" unit="m" />
      <button type="button" class="button small primary" title="Click again for another try. Undo takes it back" @click="editor.shuffled()">Vary {{ selected.length === 1 ? 'it' : 'them' }}</button>
    </template>
  </section>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 1px;
}
</style>
