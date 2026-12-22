<script setup lang="ts">
import { Maximize, Redo2, Undo2, ZoomIn, ZoomOut } from '@lucide/vue'
import { ASPECT_PRESETS, CLIENT_PANELS, type AspectPreset, type ClientPanel } from '../model/types'
import { canvas, constrain, gridSize } from '../state/document'
import { setCanvas } from '../state/edit'
import { canRedo, canUndo, redo, undo } from '../state/history'
import { bindingFor, comboLabel } from '../state/keybinds'
import { isPartShown } from '../state/toolbar'
import { resetView, zoom, ZOOM_STEP, zoomAt } from '../state/view'
import DesignerCanvas from './DesignerCanvas.vue'

const GRIDS = [1, 2, 4, 8, 16, 32]

function setRootName(e: Event) {
  const input = e.target as HTMLInputElement
  input.value = input.value.trim()
  setCanvas({ rootName: input.value })
}
</script>

<template>
  <div class="canvas-pane">
    <div class="tools" role="toolbar" aria-label="Canvas">
      <div v-if="isPartShown('history')" class="group">
        <button type="button" aria-label="Undo" :title="`Undo (${comboLabel(bindingFor('undo'))})`" :disabled="!canUndo" @click="undo"><Undo2 :size="16" /></button>
        <button type="button" aria-label="Redo" :title="`Redo (${comboLabel(bindingFor('redo'))})`" :disabled="!canRedo" @click="redo"><Redo2 :size="16" /></button>
      </div>
      <div v-if="isPartShown('zoom')" class="group">
        <button type="button" aria-label="Zoom out" :title="`Zoom out (${comboLabel(bindingFor('zoomOut'))})`" @click="zoomAt(0, 0, 1 / ZOOM_STEP)"><ZoomOut :size="16" /></button>
        <span class="zoom">{{ Math.round(zoom * 100) }}%</span>
        <button type="button" aria-label="Zoom in" :title="`Zoom in (${comboLabel(bindingFor('zoomIn'))})`" @click="zoomAt(0, 0, ZOOM_STEP)"><ZoomIn :size="16" /></button>
        <button type="button" aria-label="Fit to the pane" :title="`Fit to the pane (${comboLabel(bindingFor('zoomReset'))})`" @click="resetView"><Maximize :size="15" /></button>
      </div>
      <label v-if="isPartShown('aspect')" title="Try other screens to see what moves and stretches. It changes nothing in the code.">
        Screen
        <select :value="canvas.aspect" @change="setCanvas({ aspect: ($event.target as HTMLSelectElement).value as AspectPreset })">
          <option v-for="x in ASPECT_PRESETS" :key="x">{{ x }}</option>
        </select>
      </label>
      <label v-if="isPartShown('layer')" title="What the interface is drawn above or below in the game. Overlay suits menus, Hud suits things that stay on screen.">
        Layer
        <select :value="canvas.rootLayer" @change="setCanvas({ rootLayer: ($event.target as HTMLSelectElement).value as ClientPanel })">
          <option v-for="x in CLIENT_PANELS" :key="x.id" :value="x.id">{{ x.label }}</option>
        </select>
      </label>
      <label v-if="isPartShown('root')" title="The name of the element that holds everything. Destroying it removes the whole interface.">
        Root name
        <input type="text" :value="canvas.rootName" placeholder="Container" size="12" @change="setRootName" @keydown.enter="($event.target as HTMLInputElement).blur()" />
      </label>
      <label v-if="isPartShown('grid')" title="Dragging moves in steps of this many pixels.">
        Grid
        <select v-model.number="gridSize">
          <option v-for="x in GRIDS" :key="x" :value="x">{{ x }} px</option>
        </select>
      </label>
      <label v-if="isPartShown('bounds')" title="Dragging stops at the edges of the parent."><input v-model="constrain" type="checkbox" /> Keep inside</label>
    </div>
    <div class="area"><DesignerCanvas /></div>
  </div>
</template>

<style scoped>
.canvas-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.tools {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  min-height: 38px;
  padding: 3px 10px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
}

.group {
  display: flex;
  align-items: center;
}

.group button {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius);
}

.group button:hover:not(:disabled) {
  background: var(--raised);
  color: var(--text);
}

.zoom {
  min-width: 42px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

label {
  display: flex;
  align-items: center;
  gap: 7px;
}

select,
input[type='text'] {
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--text);
}

input[type='checkbox'] {
  margin: 0;
  accent-color: var(--ember-deep);
}

.area {
  flex: 1;
  min-height: 0;
}
</style>
