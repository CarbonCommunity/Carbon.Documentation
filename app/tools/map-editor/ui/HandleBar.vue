<script setup lang="ts">
import { Axis3d, CircleDot, Crosshair, Globe, Grid3x3, Magnet, Move3d, Rotate3d, Scale3d } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import PickMenu from './PickMenu.vue'
import RangeField from './RangeField.vue'

/** What the arrows on the map do, for objects as well as for the points of a road. */
const editor = inject(editorKey)!
const { gizmo, nodes, snap, tool } = editor
const HANDLES = [
  { id: 'move', name: 'Move', key: 'W', icon: Move3d },
  { id: 'turn', name: 'Turn', key: 'E', icon: Rotate3d },
  { id: 'scale', name: 'Scale', key: 'R', icon: Scale3d },
] as const
const PIVOTS = [
  { id: 'center', name: 'Center', about: 'The handles are in the middle of all that is selected, and it turns and grows around that (Z)', icon: Crosshair },
  { id: 'pivot', name: 'Pivot', about: 'The handles are where the last one selected has its own origin. Each turns and grows around its own, and groups as one (Z)', icon: CircleDot },
] as const
const SPACES = [
  { id: 'global', name: 'Global', about: 'The arrows point along the map (X)', icon: Globe },
  { id: 'local', name: 'Local', about: 'The arrows point the way the object is turned (X)', icon: Axis3d },
  { id: 'grid', name: 'Grid', about: 'The arrows point along the map, and things land on the lines of a grid (X)', icon: Grid3x3 },
] as const
/** Points of a road aren't turned any way, and have no origin besides themselves. */
const spaces = computed(() => (nodes.value.size ? SPACES.filter((x) => x.id !== 'local') : SPACES))
const isInUse = computed(() => tool.value === 'select' || nodes.value.size > 0)

function pick(id: (typeof HANDLES)[number]['id']) {
  gizmo.value = id
  if (!nodes.value.size) tool.value = 'select'
}
</script>

<template>
  <div class="handle-bar panel-body">
    <div class="line" role="group" aria-label="What the handles do">
      <div class="segments">
        <button v-for="x in HANDLES" :key="x.id" type="button" :title="`${x.name} what is selected (${x.key})`" :data-guide="`handle-${x.id}`" :aria-pressed="isInUse && gizmo === x.id" @click="pick(x.id)"><component :is="x.icon" :size="15" /> {{ x.name }}</button>
      </div>
      <button type="button" class="snap" title="Move and turn in even steps (N)" :aria-pressed="snap.isOn" @click="snap.isOn = !snap.isOn"><Magnet :size="15" /> Snap</button>
    </div>
    <div class="line where">
      <PickMenu v-if="!nodes.size" v-model="snap.pivot" label="Where the handles are" :items="PIVOTS" />
      <PickMenu v-model="snap.space" label="Which way the handles point" :items="spaces" />
    </div>
    <div v-if="snap.isOn || snap.space === 'grid'" class="by">
      <RangeField v-model="snap.move" :label="snap.space === 'grid' ? 'Grid' : 'Move by'" :min="0.25" :max="20" :step="0.25" unit="m" />
      <RangeField v-if="snap.isOn" v-model="snap.turn" label="Turn by" :min="1" :max="90" unit="°" />
    </div>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  gap: 4px;
}

.where {
  padding-top: 1px;
}

.segments {
  flex: 1;
}

.line .segments > button,
.snap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  font-weight: 560;
}

.snap {
  padding: 0 9px;
  background: var(--well);
  color: var(--muted);
}

.snap:hover {
  background: var(--hover);
  color: var(--text);
}

.snap[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.by {
  display: grid;
  gap: 3px;
  padding-top: 7px;
}
</style>
