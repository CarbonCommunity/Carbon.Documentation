<script setup lang="ts">
import { PanelLeftClose, Plus, X } from '@lucide/vue'
import { computed, defineAsyncComponent, type Component } from 'vue'
import { dragging, hidePane, setActiveTab, startPaneDrag, titleOf } from '../state/dock'
import type { LeafNode, PaneId, TabsNode } from '../state/dockTree'
import { addDataSource } from '../state/sources'
import { addItems } from './addItems'
import CanvasPane from './CanvasPane.vue'
import DropZones from './DropZones.vue'
import ElementTree from './ElementTree.vue'
import InspectorPane from './inspector/InspectorPane.vue'
import LayoutList from './LayoutList.vue'
import MenuButton from './MenuButton.vue'

const props = defineProps<{ node: LeafNode | TabsNode; canFold?: boolean }>()
defineEmits<{ fold: [] }>()

const PANES: Record<PaneId, Component> = {
  canvas: CanvasPane,
  elements: ElementTree,
  project: LayoutList,
  inspector: InspectorPane,
  code: defineAsyncComponent(() => import('./CodePane.vue')),
  dataSources: defineAsyncComponent(() => import('./DataPane.vue')),
  debug: defineAsyncComponent(() => import('./LogPane.vue')),
  screenShare: defineAsyncComponent(() => import('./GamePane.vue')),
}

const panes = computed(() => (props.node.type === 'tabs' ? props.node.children.map((x) => x.pane) : [props.node.pane]))
const pane = computed(() => (props.node.type === 'tabs' ? (panes.value[props.node.active] ?? panes.value[0]) : props.node.pane))

function show(index: number) {
  if (props.node.type === 'tabs') setActiveTab(props.node, index)
}
</script>

<template>
  <section class="pane" :aria-label="titleOf(pane)">
    <header v-if="pane !== 'canvas'">
      <div class="titles">
        <button v-for="(x, i) in panes" :key="x" type="button" :aria-pressed="panes.length > 1 ? x === pane : undefined" :title="`${titleOf(x)}. Drag it to move the pane.`" @click="show(i)" @pointerdown="startPaneDrag(x, $event)">{{ titleOf(x) }}</button>
      </div>
      <MenuButton v-if="pane === 'elements'" class="action" label="Add an element" :icon="Plus" icon-only end :items="addItems(null)" />
      <MenuButton
        v-if="pane === 'dataSources'"
        class="action"
        label="Add data"
        :icon="Plus"
        icon-only
        end
        :items="[
          { label: 'Text', hint: 'one text, used in many places', run: () => void addDataSource('text') },
          { label: 'List', hint: 'rows for a container to repeat', run: () => void addDataSource('list') },
        ]"
      />
      <button v-if="canFold" type="button" class="action" aria-label="Fold to the side" title="Fold to the side" @click="$emit('fold')"><PanelLeftClose :size="15" /></button>
      <button type="button" class="action" :aria-label="`Hide ${titleOf(pane)}`" title="Hide. The View menu brings it back." @click="hidePane(pane)"><X :size="15" /></button>
    </header>
    <div class="body" :class="{ still: pane === 'canvas' || pane === 'code' }"><component :is="PANES[pane]" /></div>
    <DropZones v-if="dragging && !panes.includes(dragging)" :pane="pane" />
  </section>
</template>

<style scoped>
.pane {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg);
}

header {
  display: flex;
  flex: none;
  align-items: center;
  height: 38px;
  padding-right: 6px;
  border-bottom: 1px solid var(--line);
}

.titles {
  display: flex;
  flex: 1;
  align-self: stretch;
  min-width: 0;
  overflow: hidden;
}

.titles button {
  padding: 0 14px;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 560;
  white-space: nowrap;
  cursor: grab;
}

.titles button:only-child {
  color: var(--text);
}

.titles button:hover {
  color: var(--text);
}

.titles button[aria-pressed='true'] {
  box-shadow: inset 0 -2px var(--ember);
  color: var(--text);
}

.titles button:focus-visible {
  outline-offset: -3px;
}

header :deep(.action) {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius);
  color: var(--faint);
}

header :deep(.action:hover) {
  background: var(--raised);
  color: var(--text);
}

.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.body.still {
  overflow: hidden;
}
</style>
