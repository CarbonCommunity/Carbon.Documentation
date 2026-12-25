<script setup lang="ts">
import { ChevronDown, ChevronUp, Crosshair } from '@lucide/vue'
import { type Component, computed, inject } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { editorKey, type ToolId } from '../editor'
import type { MapPathItem } from '../model/document'
import { readableName } from '../model/prefabs'
import HandleBar from './HandleBar.vue'
import PropertiesPanel from './PropertiesPanel.vue'
import { showsSelected } from './selected-row'

/** The tool in use and what is selected, in one panel. */
const props = defineProps<{ tool: { id: ToolId; panel: Component }; thumbnails: Thumbnails | null }>()
const emit = defineEmits<{ fit: [path: MapPathItem] }>()
const editor = inject(editorKey)!
const { selected, nodes, prefabs } = editor

const isSelecting = computed(() => props.tool.id === 'select')
const name = computed(() => {
  const [first, ...others] = selected.value
  if (others.length) return `${selected.value.length.toLocaleString('en-US')} objects`
  const path = prefabs.pathOf(first.prefab)
  return path ? readableName(path) : `Prefab ${first.prefab}`
})
</script>

<template>
  <div class="context">
    <HandleBar v-if="isSelecting || nodes.size" />
    <PropertiesPanel v-if="isSelecting" />
    <KeepAlive><component :is="tool.panel" v-bind="tool.id === 'place' ? { thumbnails } : {}" @fit="(path: MapPathItem) => emit('fit', path)" /></KeepAlive>
    <template v-if="!isSelecting && selected.length">
      <div class="also" :class="{ open: showsSelected }">
        <span>Selected</span>
        <button type="button" class="name" :aria-expanded="showsSelected" title="Its values (U)" @click="showsSelected = !showsSelected">{{ name }}</button>
        <button type="button" class="act" aria-label="Look at it" title="Look at it (F)" @click="editor.focusSelection()"><Crosshair :size="15" /></button>
        <button type="button" class="act" :aria-label="showsSelected ? 'Fold' : 'Show its values'" :title="showsSelected ? 'Fold (U)' : 'Show its values (U)'" :aria-expanded="showsSelected" @click="showsSelected = !showsSelected"><component :is="showsSelected ? ChevronUp : ChevronDown" :size="16" /></button>
      </div>
      <div v-if="showsSelected" class="more"><HandleBar v-if="!nodes.size" /><PropertiesPanel has-name /></div>
    </template>
  </div>
</template>

<style src="./panels.css"></style>

<style scoped>
:is(.context, .more) > .handle-bar + .panel-body,
.context > .panel-body + .select-panel {
  padding-top: 9px;
  border-top: 1px solid var(--line);
}

.also {
  position: sticky;
  bottom: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 38px;
  padding: 0 5px 0 11px;
  border-top: 1px solid var(--line);
  /* What scrolls goes on below it. */
  background: var(--shade);
  backdrop-filter: var(--frost);
}

/* Unfolded, it goes with what is below it. */
.also.open {
  position: static;
}

.also span {
  margin-right: 8px;
  color: var(--faint);
}

.name {
  flex: 1;
  overflow: hidden;
  height: 26px;
  font-weight: 640;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.act {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  color: var(--muted);
}

.act:hover {
  background: var(--hover);
  color: var(--text);
}

.more {
  background: var(--shade);
}
</style>
