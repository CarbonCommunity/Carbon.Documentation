<script setup lang="ts">
import { ChevronRight, Ellipsis, Plus } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import { cssColor } from '../model/geometry'
import type { DesignerElement } from '../model/types'
import { byId, childrenOf, isAncestor, isSelected, openContextMenu, select, selectedId } from '../state/document'
import { moveElement } from '../state/edit'
import { addItems, TYPE_ICONS } from './addItems'
import MenuButton from './MenuButton.vue'

const list = ref<HTMLElement | null>(null)
const folded = ref(new Set<string>())

const rows = computed(() => {
  const out: { el: DesignerElement; depth: number; hasChildren: boolean }[] = []
  const walk = (parentId: string | null, depth: number) => {
    for (const el of childrenOf(parentId)) {
      const hasChildren = childrenOf(el.id).length > 0
      out.push({ el, depth, hasChildren })
      if (hasChildren && !folded.value.has(el.id)) walk(el.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
})

/** The one row Tab goes to. */
const focusable = computed(() => (rows.value.some((x) => x.el.id === selectedId.value) ? selectedId.value : rows.value[0]?.el.id))

const colorOf = (el: DesignerElement) => ('color' in el.props && el.type !== 'text' ? cssColor(el.props.color) : null)

function fold(id: string, on = !folded.value.has(id)) {
  if (on) folded.value.add(id)
  else folded.value.delete(id)
}

watch(selectedId, async (id) => {
  if (!id) return
  for (let parent = byId.value.get(id)?.parentId; parent; parent = byId.value.get(parent)?.parentId) fold(parent, false)
  await nextTick()
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})

async function onKey(e: KeyboardEvent, index: number) {
  const { el, hasChildren } = rows.value[index]
  let next = index
  if (e.key === 'ArrowDown') next++
  else if (e.key === 'ArrowUp') next--
  else if (e.key === 'ArrowRight' && hasChildren && folded.value.has(el.id)) fold(el.id, false)
  else if (e.key === 'ArrowLeft' && hasChildren && !folded.value.has(el.id)) fold(el.id, true)
  else if (e.key === 'ArrowLeft' && el.parentId) next = rows.value.findIndex((x) => x.el.id === el.parentId)
  else if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  e.stopPropagation()
  const row = rows.value[next]
  if (!row) return
  select(row.el.id)
  await nextTick()
  list.value?.querySelector<HTMLElement>(`[data-row="${row.el.id}"]`)?.focus()
}

function openMenu(id: string, e: MouseEvent) {
  const at = (e.currentTarget as HTMLElement).getBoundingClientRect()
  openContextMenu(id, at.left, at.bottom + 4)
}

// ---------- Moving rows ----------

type Spot = 'before' | 'inside' | 'after'
const dragged = ref<string | null>(null)
const drop = ref<{ id: string; spot: Spot } | null>(null)

function onDragStart(id: string, e: DragEvent) {
  dragged.value = id
  e.dataTransfer!.effectAllowed = 'move'
  e.dataTransfer!.setData('text/plain', id)
}

function onDragOver(el: DesignerElement, e: DragEvent) {
  const id = dragged.value
  if (!id) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const at = (e.clientY - box.top) / box.height
  const spot: Spot = at < 0.3 ? 'before' : at > 0.7 ? 'after' : 'inside'
  const parent = spot === 'inside' ? el.id : el.parentId
  drop.value = null
  if (id === el.id || parent === id || (parent && isAncestor(id, parent))) return
  e.preventDefault()
  drop.value = { id: el.id, spot }
}

function onDrop() {
  const target = drop.value && byId.value.get(drop.value.id)
  if (dragged.value && drop.value && target) {
    const siblings = childrenOf(target.parentId)
    const next = siblings[siblings.findIndex((x) => x.id === target.id) + 1]?.id ?? null
    if (drop.value.spot === 'inside') moveElement(dragged.value, target.id, null)
    else moveElement(dragged.value, target.parentId, drop.value.spot === 'before' ? target.id : next)
  }
  endDrag()
}

function endDrag() {
  dragged.value = null
  drop.value = null
}
</script>

<template>
  <div class="elements" @contextmenu.self.prevent="openContextMenu(null, $event.clientX, $event.clientY)">
    <div v-if="rows.length" ref="list" role="tree" aria-label="Elements" aria-multiselectable="true">
      <div
        v-for="({ el, depth, hasChildren }, index) in rows"
        :key="el.id"
        class="row"
        :class="[drop?.id === el.id && drop.spot, { dragged: dragged === el.id }]"
        :style="{ paddingLeft: `${6 + depth * 14}px` }"
        role="treeitem"
        :data-row="el.id"
        :aria-level="depth + 1"
        :aria-selected="isSelected(el.id)"
        :aria-expanded="hasChildren ? !folded.has(el.id) : undefined"
        :tabindex="focusable === el.id ? 0 : -1"
        draggable="true"
        @click="select(el.id, $event.shiftKey || $event.ctrlKey || $event.metaKey)"
        @dblclick="hasChildren && fold(el.id)"
        @keydown.self="onKey($event, index)"
        @contextmenu.prevent="openContextMenu(el.id, $event.clientX, $event.clientY)"
        @dragstart="onDragStart(el.id, $event)"
        @dragover="onDragOver(el, $event)"
        @drop.prevent="onDrop"
        @dragend="endDrag"
      >
        <button v-if="hasChildren" type="button" class="fold" tabindex="-1" :aria-label="folded.has(el.id) ? 'Show what is inside' : 'Hide what is inside'" @click.stop="fold(el.id)"><ChevronRight :size="13" :class="{ open: !folded.has(el.id) }" /></button>
        <span v-else class="fold" />
        <component :is="TYPE_ICONS[el.type]" :size="14" class="type" />
        <span class="name">{{ el.name }}</span>
        <span v-if="colorOf(el)" class="swatch" :style="{ background: colorOf(el)! }" />
        <button type="button" class="more" tabindex="-1" :aria-label="`Actions for ${el.name}`" @click.stop="openMenu(el.id, $event)"><Ellipsis :size="15" /></button>
      </div>
    </div>
    <div v-else class="empty">
      <p>Nothing on the screen yet.</p>
      <MenuButton class="button small" label="Add an element" :icon="Plus" :items="addItems(null)" />
    </div>
  </div>
</template>

<style scoped>
.elements {
  min-height: 100%;
  padding: 4px 0 24px;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding-right: 6px;
  color: var(--muted);
  font-size: 13.5px;
  cursor: default;
  user-select: none;
}

.row:hover {
  background: var(--surface);
  color: var(--text);
}

.row[aria-selected='true'] {
  background: var(--ember-tint);
  color: var(--text);
}

.row:focus-visible {
  outline-offset: -2px;
}

.row.dragged {
  opacity: 0.45;
}

.row.before {
  box-shadow: inset 0 2px var(--ember);
}

.row.after {
  box-shadow: inset 0 -2px var(--ember);
}

.row.inside {
  box-shadow: inset 0 0 0 1px var(--ember);
}

.fold {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  height: 24px;
  color: var(--faint);
}

.fold svg {
  transition: rotate 0.12s;
}

.fold .open {
  rotate: 90deg;
}

.type {
  flex: none;
  color: var(--faint);
}

.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.swatch {
  flex: none;
  width: 11px;
  height: 11px;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: var(--radius);
}

.more {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius);
  color: var(--faint);
  opacity: 0;
}

.row:hover .more,
.row[aria-selected='true'] .more {
  opacity: 1;
}

.more:hover {
  background: var(--raised);
  color: var(--text);
}

.empty {
  display: grid;
  justify-items: start;
  gap: 12px;
  padding: 14px;
  color: var(--muted);
  font-size: 14px;
}
</style>
