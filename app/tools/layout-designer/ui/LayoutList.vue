<script setup lang="ts">
import { ChevronRight, Ellipsis, Folder } from '@lucide/vue'
import { ref } from 'vue'
import { currentLayoutId } from '../state/document'
import { groupedLayouts, layouts, moveLayout, setLayoutFolder, switchLayout } from '../state/layouts'
import { stored } from '../state/storage'
import { layoutItems } from './layoutActions'
import MenuButton from './MenuButton.vue'

const folded = stored<string[]>('carbon-layout-designer:project:collapsed', [])
const fold = (folder: string) => (folded.value = folded.value.includes(folder) ? folded.value.filter((x) => x !== folder) : [...folded.value, folder])

const dragged = ref<string | null>(null)
const over = ref<string | null>(null)

function onDragStart(id: string, e: DragEvent) {
  dragged.value = id
  e.dataTransfer!.effectAllowed = 'move'
  e.dataTransfer!.setData('text/plain', id)
}

/** Onto a layout goes in front of it, onto a folder goes into it. */
function onDrop(folder: string | null, before: string | null) {
  if (dragged.value && dragged.value !== before) {
    setLayoutFolder(dragged.value, folder ?? '')
    moveLayout(dragged.value, before)
  }
  dragged.value = null
  over.value = null
}
</script>

<template>
  <div class="layouts">
    <p v-if="!layouts.length" class="empty">Layouts you make show up here. They are saved in this browser.</p>
    <section v-for="{ folder, items } in groupedLayouts" :key="folder ?? ''" :aria-label="folder ?? 'No folder'">
      <button
        v-if="folder"
        type="button"
        class="row folder"
        :class="{ over: over === `folder ${folder}` }"
        :aria-expanded="!folded.includes(folder)"
        @click="fold(folder)"
        @dragover.prevent="over = `folder ${folder}`"
        @drop.prevent="onDrop(folder, null)"
      >
        <ChevronRight :size="13" :class="{ open: !folded.includes(folder) }" /><Folder :size="14" /><span class="name">{{ folder }}</span><small>{{ items.length }}</small>
      </button>
      <template v-if="!folder || !folded.includes(folder)">
        <div v-for="layout in items" :key="layout.id" class="row" :class="{ over: over === layout.id, inside: folder }" :aria-current="currentLayoutId === layout.id || undefined">
          <button type="button" class="open" draggable="true" @click="switchLayout(layout.id)" @dragstart="onDragStart(layout.id, $event)" @dragover.prevent="over = layout.id" @drop.prevent="onDrop(folder, layout.id)" @dragend="over = null">{{ layout.name }}</button>
          <MenuButton class="more" :label="`Actions for ${layout.name}`" :icon="Ellipsis" icon-only end :items="layoutItems(layout)" />
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.layouts {
  padding: 4px 0 24px;
}

.empty {
  padding: 10px 14px;
  color: var(--muted);
  font-size: 14px;
}

.row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 32px;
  padding: 0 6px 0 14px;
  color: var(--muted);
  font-size: 13.5px;
  text-align: left;
}

.row:hover {
  background: var(--surface);
  color: var(--text);
}

.row[aria-current] {
  background: var(--ember-tint);
  color: var(--text);
}

.row.over {
  box-shadow: inset 0 2px var(--ember);
}

.folder {
  padding-left: 6px;
}

.folder.over {
  box-shadow: inset 0 0 0 1px var(--ember);
}

.folder svg {
  flex: none;
  color: var(--faint);
}

.folder .open {
  rotate: 90deg;
}

.inside {
  padding-left: 28px;
}

.name,
button.open {
  flex: 1;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button.open {
  height: 100%;
}

small {
  padding-right: 8px;
  color: var(--faint);
  font-size: 12.5px;
}

.row :deep(.more) {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius);
  color: var(--faint);
}

.row :deep(.more:hover) {
  background: var(--raised);
  color: var(--text);
}
</style>
