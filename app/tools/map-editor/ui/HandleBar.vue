<script setup lang="ts">
import { Magnet, Move3d, Rotate3d, Scale3d } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import RangeField from './RangeField.vue'

/** What the arrows on the map do, for objects as well as for the points of a road. */
const editor = inject(editorKey)!
const { gizmo, nodes, snap, tool } = editor
const HANDLES = [
  { id: 'move', name: 'Move', key: 'W', icon: Move3d },
  { id: 'turn', name: 'Turn', key: 'E', icon: Rotate3d },
  { id: 'scale', name: 'Scale', key: 'R', icon: Scale3d },
] as const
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
    <div v-if="snap.isOn" class="by">
      <RangeField v-model="snap.move" label="Move by" :min="0.25" :max="20" :step="0.25" unit="m" />
      <RangeField v-model="snap.turn" label="Turn by" :min="1" :max="90" unit="°" />
    </div>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  gap: 4px;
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
