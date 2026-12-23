<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'

const { snap, gizmo } = inject(editorKey)!
const MODES = [
  { id: 'move', name: 'Move', key: '1' },
  { id: 'turn', name: 'Turn', key: '2' },
  { id: 'scale', name: 'Scale', key: '3' },
] as const
</script>

<template>
  <div class="panel-body">
    <div class="segments wide" role="group" aria-label="What the handles do">
      <button v-for="x in MODES" :key="x.id" type="button" :aria-pressed="gizmo === x.id" @click="gizmo = x.id">{{ x.name }} <span class="key">{{ x.key }}</span></button>
    </div>
    <label class="check"><input v-model="snap.followsGround" type="checkbox" /> Follow the ground when moved sideways</label>
    <label class="check"><input v-model="snap.isLocal" type="checkbox" /> Handles turn with the object</label>
    <label class="check"><input v-model="snap.isOn" type="checkbox" /> Snap <span class="key">N</span></label>
    <div v-if="snap.isOn" class="snaps">
      <label>Move <input v-model.number="snap.move" class="field" type="number" min="0.05" step="0.5" /> m</label>
      <label>Turn <input v-model.number="snap.turn" class="field" type="number" min="1" step="5" /> °</label>
    </div>
    <p class="note">Click an object to select it. Drag for a box around several. Shift adds to what is selected, and Ctrl adds or takes away.</p>
  </div>
</template>

<style scoped>
.snaps {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.snaps label {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
}
</style>
