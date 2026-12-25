<script setup lang="ts">
import { CircleHelp, Download, FilePlus2, FileUp, House, Settings, X } from '@lucide/vue'
import { computed, ref } from 'vue'
import { STARTERS } from '../model/starters'
import { currentLayoutId } from '../state/document'
import { HIDEABLE, isShown, resetWorkspace, titleOf, togglePane } from '../state/dock'
import { downloadLayouts } from '../state/files'
import { closeTab, closeTabs, currentLayout, goToStart, layouts, newLayout, openTabLayouts, openTabs, persist, recentLayouts, reorderTab, switchLayout } from '../state/layouts'
import { saveState } from '../state/storage'
import { isPartShown, TOOLBAR_PARTS, togglePart } from '../state/toolbar'
import { copyLayouts, layoutItems } from './layoutActions'
import type { MenuItem } from './menu'
import MenuButton from './MenuButton.vue'
import PreviewMenu from './PreviewMenu.vue'

const emit = defineEmits<{ import: []; settings: []; help: [] }>()

const SAVED = { saved: 'Saved in this browser', saving: 'Saving…', failed: 'Not saved' }

const fileItems = computed<MenuItem[]>(() => [
  { label: 'New', icon: FilePlus2, items: STARTERS.map((x) => ({ label: x.name, run: () => newLayout(x.id) })) },
  { label: 'Open', isDisabled: !layouts.value.length, items: layouts.value.map((x) => ({ label: x.name, hint: x.folder, run: () => switchLayout(x.id) })) },
  { label: 'Closed lately', isDisabled: !recentLayouts.value.length, items: recentLayouts.value.map((x) => ({ label: x.name, run: () => switchLayout(x.id) })) },
  { label: 'Import', icon: FileUp, isFirst: true, run: () => emit('import') },
  { label: 'Save all as a file', icon: Download, run: () => downloadLayouts(layouts.value) },
  { label: 'Copy all to the clipboard', run: () => void copyLayouts(layouts.value) },
  ...(currentLayout.value ? [{ label: 'This layout', isFirst: true, items: layoutItems(currentLayout.value) }] : []),
  { label: 'Settings', icon: Settings, isFirst: true, run: () => emit('settings') },
])

const viewItems = computed<MenuItem[]>(() => [
  ...HIDEABLE.map((pane) => ({ label: titleOf(pane), isChecked: isShown(pane), run: () => togglePane(pane) })),
  { label: 'Above the canvas', isFirst: true, items: TOOLBAR_PARTS.map(({ key, label }) => ({ label, isChecked: isPartShown(key), run: () => togglePart(key) })) },
  { label: 'Put the panes back in place', run: resetWorkspace },
])

const dragged = ref<string | null>(null)

function onTabKey(e: KeyboardEvent) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  const at = openTabs.value.indexOf(currentLayoutId.value ?? '')
  const next = step && openTabs.value[at + step]
  if (!next) return
  e.preventDefault()
  e.stopPropagation()
  switchLayout(next)
}

/** Middle click closes, like in a browser. Shift and click on the cross leaves only this one. */
function close(id: string, e: MouseEvent) {
  if (e.shiftKey) closeTabs(openTabs.value.filter((x) => x !== id))
  else closeTab(id)
}
</script>

<template>
  <div class="bar">
    <button type="button" class="tool" aria-label="Start screen" title="Start screen" @click="goToStart"><House :size="16" /></button>
    <MenuButton class="tool text" label="File" :items="fileItems" />
    <MenuButton class="tool text" label="View" :items="viewItems" />
    <button type="button" class="tool" aria-label="How to use it" title="How to use it" @click="emit('help')"><CircleHelp :size="16" /></button>

    <div class="tabs" role="group" aria-label="Open layouts" @keydown="onTabKey">
      <div
        v-for="layout in openTabLayouts"
        :key="layout.id"
        class="tab"
        :class="{ current: layout.id === currentLayoutId }"
        draggable="true"
        @dragstart="dragged = layout.id"
        @dragover.prevent
        @drop.prevent="dragged && reorderTab(dragged, layout.id)"
        @auxclick.middle="closeTab(layout.id)"
      >
        <button type="button" :aria-current="layout.id === currentLayoutId || undefined" :title="layout.name" @click="switchLayout(layout.id)">{{ layout.name }}</button>
        <button type="button" class="close" :aria-label="`Close ${layout.name}`" title="Close. It stays saved. With Shift, closes the others." @click="close(layout.id, $event)"><X :size="13" /></button>
      </div>
    </div>

    <button v-if="saveState === 'failed'" type="button" class="save failed" @click="persist">Not saved. Try again</button>
    <span v-else class="save" role="status">{{ SAVED[saveState] }}</span>
    <PreviewMenu />
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 46px;
  padding: 0 10px 0 6px;
  border-bottom: 1px solid var(--line);
}

.bar :deep(.tool) {
  display: grid;
  place-items: center;
  flex: none;
  min-width: 34px;
  height: 32px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 14px;
  font-weight: 540;
}

.bar :deep(.tool.text) {
  padding: 0 11px;
}

.bar :deep(.tool:hover),
.bar :deep(.tool[aria-expanded='true']) {
  background: var(--raised);
  color: var(--text);
}

.tabs {
  display: flex;
  flex: 1;
  align-self: stretch;
  min-width: 0;
  margin: 0 12px;
  overflow-x: auto;
  scrollbar-width: none;
}

.tab {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  min-width: 84px;
  max-width: 200px;
  border-right: 1px solid var(--line);
  color: var(--muted);
  font-size: 13.5px;
}

.tab:first-child {
  border-left: 1px solid var(--line);
}

.tab:hover {
  color: var(--text);
}

.tab.current {
  box-shadow: inset 0 -2px var(--ember);
  color: var(--text);
}

.tab button:first-child {
  flex: 1;
  height: 100%;
  padding-left: 13px;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab button:focus-visible {
  outline-offset: -3px;
}

.close {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  margin: 0 5px;
  border-radius: var(--radius);
  color: var(--faint);
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}

.save {
  flex: none;
  margin-right: 12px;
  color: var(--faint);
  font-size: 13px;
}

.save.failed {
  color: var(--bad);
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
