<script setup lang="ts">
import { TriangleAlert } from '@lucide/vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import './fonts/fonts.css'
import { onWindow } from './state/browser'
import { currentLayoutId, gridSize, selectedIds } from './state/document'
import { dragging, dragPointer, titleOf, tree } from './state/dock'
import { duplicateSelected, groupSelection, nudge, removeSelected, ungroupSelection } from './state/edit'
import { downloadLayouts } from './state/files'
import { redo, undo } from './state/history'
import { actionForCombo, comboFromEvent, isTypingTarget, type KeyActionId } from './state/keybinds'
import { layouts, start, wasUnreadable } from './state/layouts'
import { stopPreview } from './state/preview'
import { stopSharing } from './state/screenShare'
import { saveError, saveState } from './state/storage'
import { resetView, ZOOM_STEP, zoomAt } from './state/view'
import ContextMenu from './ui/ContextMenu.vue'
import DialogHost from './ui/DialogHost.vue'
import DockNode from './ui/DockNode.vue'
import HelpDialog from './ui/HelpDialog.vue'
import ImportDialog from './ui/ImportDialog.vue'
import ReadMode from './ui/ReadMode.vue'
import SettingsDialog from './ui/SettingsDialog.vue'
import StartScreen from './ui/StartScreen.vue'
import TopBar from './ui/TopBar.vue'

start()
onBeforeUnmount(() => {
  stopPreview()
  stopSharing()
})

const wide = matchMedia('(min-width: 900px)')
const isWide = ref(wide.matches)
const onWide = () => (isWide.value = wide.matches)
wide.addEventListener('change', onWide)
onBeforeUnmount(() => wide.removeEventListener('change', onWide))

const dialog = ref<'import' | 'settings' | 'help' | null>(null)
const isEditing = computed(() => isWide.value && !!currentLayoutId.value)

// ---------- Keys ----------

const ACTIONS: Record<KeyActionId, () => void> = {
  undo,
  redo,
  duplicate: duplicateSelected,
  group: groupSelection,
  ungroup: ungroupSelection,
  delete: removeSelected,
  zoomIn: () => zoomAt(0, 0, ZOOM_STEP),
  zoomOut: () => zoomAt(0, 0, 1 / ZOOM_STEP),
  zoomReset: resetView,
}
const ARROWS: Record<string, [x: number, y: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

onWindow('keydown', (e) => {
  if (!isEditing.value || isTypingTarget(e)) return
  const action = actionForCombo(comboFromEvent(e))
  const arrow = ARROWS[e.key]
  if (action && (action !== 'delete' || selectedIds.value.length)) ACTIONS[action]()
  else if (arrow && selectedIds.value.length && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const step = (gridSize.value || 1) * (e.shiftKey ? 5 : 1)
    nudge(arrow[0] * step, arrow[1] * step)
  } else return
  e.preventDefault()
})
</script>

<template>
  <div class="designer" :class="{ narrow: !isWide }">
    <div v-if="saveState === 'failed'" class="alert" role="alert">
      <TriangleAlert :size="17" />
      <p>{{ saveError }} Your changes are gone when you close this page.</p>
      <button v-if="layouts.length" type="button" class="button small" @click="downloadLayouts(layouts)">Save everything as a file</button>
    </div>
    <div v-if="wasUnreadable" class="alert" role="alert">
      <TriangleAlert :size="17" />
      <p>The layouts saved in this browser couldn’t be read. A copy is kept under <code>carbon-layout-designer:unreadable</code> in the site’s storage. Ask on Discord before you clear it.</p>
      <button type="button" class="button small" @click="wasUnreadable = false">Close</button>
    </div>

    <StartScreen v-if="!currentLayoutId" @import="dialog = 'import'" />
    <ReadMode v-else-if="!isWide" />
    <template v-else>
      <h1 class="sr-only">Layout Designer</h1>
      <TopBar @import="dialog = 'import'" @settings="dialog = 'settings'" @help="dialog = 'help'" />
      <div class="workspace"><DockNode :node="tree" /></div>
      <div v-if="dragging" class="ghost" :style="{ left: `${dragPointer.x + 14}px`, top: `${dragPointer.y + 14}px` }">{{ titleOf(dragging) }}</div>
      <ContextMenu />
    </template>

    <ImportDialog v-if="dialog === 'import'" @close="dialog = null" />
    <SettingsDialog v-if="dialog === 'settings'" @close="dialog = null" />
    <HelpDialog v-if="dialog === 'help'" @close="dialog = null" />
    <DialogHost />
  </div>
</template>

<style scoped>
.designer {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - var(--bar));
  overflow: hidden;
}

.designer.narrow {
  height: auto;
  overflow: visible;
}

.workspace {
  flex: 1;
  min-height: 0;
}

.alert {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line-strong);
  background: var(--surface);
  font-size: 14px;
}

.alert svg {
  flex: none;
  color: var(--warn);
}

.alert p {
  flex: 1;
  min-width: 240px;
}

.ghost {
  position: fixed;
  z-index: 70;
  padding: 5px 12px;
  border: 1px solid var(--ember-line);
  border-radius: var(--radius);
  background: var(--raised);
  font-size: 13.5px;
  pointer-events: none;
}
</style>
