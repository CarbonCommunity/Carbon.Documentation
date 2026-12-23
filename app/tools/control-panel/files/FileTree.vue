<script setup lang="ts">
import { ChevronRight, ChevronsDownUp, Folder, FolderOpen, RotateCw } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import type { FileEntry } from '../../server/files'
import { bytes, date } from '../format'
import { lookOf } from './icons'
import { folderOfPath, type FileStore } from './store'

/** The folders of the server. Loads each one when it is unfolded, and only draws the rows on screen. */
const props = defineProps<{ store: FileStore; active: string }>()
const emit = defineEmits<{ open: [path: string] }>()

const ROW = 27
const OVERSCAN = 8

type Row = { path: string; depth: number; entry?: FileEntry; note?: string; isProblem?: boolean }

const search = ref('')
const needle = computed(() => search.value.trim().toLowerCase())
const isRefreshing = ref(false)

const rows = computed(() => {
  const result: Row[] = []
  function add(path: string, depth: number) {
    const folder = props.store.folders.get(path)
    if (!folder || (!folder.entries && !folder.problem)) return void (needle.value || result.push({ path: `${path}/…`, depth, note: 'Loading' }))
    if (folder.problem) return void result.push({ path: `${path}/…`, depth, note: folder.problem, isProblem: true })
    if (!folder.entries!.length && !needle.value) result.push({ path: `${path}/…`, depth, note: 'Empty' })
    for (const entry of folder.entries!) {
      const at = result.length
      const isFolder = entry.kind === 'folder'
      result.push({ path: entry.path, depth, entry })
      if (isFolder && (needle.value ? props.store.folders.get(entry.path)?.entries : props.store.expanded.has(entry.path))) add(entry.path, depth + 1)
      // While looking for something, only what fits and the folders it is in.
      if (needle.value && result.length === at + 1 && !entry.name.toLowerCase().includes(needle.value)) result.pop()
    }
    if (folder.isCut && !needle.value) result.push({ path: `${path}/more`, depth, note: 'There are more files than fit here' })
  }
  add('', 0)
  return result
})

const isOpen = (entry: FileEntry) => (needle.value ? !!props.store.folders.get(entry.path)?.entries : props.store.expanded.has(entry.path))
const openFiles = computed(() => new Map(props.store.files.map((x) => [x.path, x])))
/** Folders with a changed file in them, so it can be found when they are closed. */
const changedFolders = computed(() => new Set(props.store.files.filter((x) => x.isDirty).flatMap((x) => x.path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/')))))

/** Parts of a name, to show what was found in it. */
function partsOf(name: string) {
  const at = needle.value ? name.toLowerCase().indexOf(needle.value) : -1
  return at < 0 ? [name, '', ''] : [name.slice(0, at), name.slice(at, at + needle.value.length), name.slice(at + needle.value.length)]
}

const KIND_NOTES = { folder: '', text: '', binary: 'Not text, so it doesn’t open here', link: 'A link to somewhere else, which isn’t followed', closed: 'Holds the keys of the panel, so it doesn’t open here' }
const titleOf = (x: FileEntry) => [x.name, KIND_NOTES[x.kind], x.kind === 'folder' ? '' : bytes(x.size), x.modified ? `Changed ${date(x.modified / 1000)}` : ''].filter(Boolean).join('\n')

// ---------- What is on screen ----------

const box = useTemplateRef('box')
const top = ref(0)
const height = ref(600)
const first = computed(() => Math.max(0, Math.floor(top.value / ROW) - OVERSCAN))
const visible = computed(() => rows.value.slice(first.value, Math.ceil((top.value + height.value) / ROW) + OVERSCAN).map((row, i) => ({ row, index: first.value + i })))
const size = new ResizeObserver(([entry]) => (height.value = entry.contentRect.height))
onMounted(() => size.observe(box.value!))
onUnmounted(() => size.disconnect())

function show(index: number) {
  if (!box.value || index < 0) return
  const y = index * ROW
  if (y < box.value.scrollTop) box.value.scrollTop = y
  else if (y + ROW > box.value.scrollTop + box.value.clientHeight) box.value.scrollTop = y + ROW - box.value.clientHeight
}

// ---------- Keys and clicks ----------

const cursor = ref(props.active)
const cursorIndex = computed(() => rows.value.findIndex((x) => x.path === cursor.value))

function moveTo(index: number) {
  const row = rows.value[Math.min(rows.value.length - 1, Math.max(0, index))]
  if (!row) return
  cursor.value = row.path
  show(rows.value.indexOf(row))
}

/** While looking for something, the folders around what was found are passed over. */
const isFound = (x?: Row) => !!x?.entry && x.entry.name.toLowerCase().includes(needle.value)
function step(by: 1 | -1) {
  let index = cursorIndex.value + by
  while (needle.value && rows.value[index] && !isFound(rows.value[index])) index += by
  if (!needle.value || rows.value[index]) moveTo(index)
}

// The first thing found is ready to open with Enter.
watch(needle, (value) => {
  if (!value) return void nextTick(() => show(cursorIndex.value))
  const index = rows.value.findIndex(isFound)
  if (index >= 0) moveTo(index)
})
function pressFound() {
  const row = rows.value[cursorIndex.value]
  if (needle.value && isFound(row)) press(row)
}

function press(row: Row) {
  cursor.value = row.path
  if (!row.entry) return
  if (row.entry.kind === 'folder') {
    if (!needle.value) props.store.toggle(row.path)
    else if (!isOpen(row.entry)) props.store.toggle(row.path, true)
  } else if (row.entry.kind === 'text') emit('open', row.path)
}

function onKey(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const index = cursorIndex.value
  const row = rows.value[index]
  const isFolder = row?.entry?.kind === 'folder'
  const page = Math.max(1, Math.floor(height.value / ROW) - 1)
  const keys: Record<string, () => void> = {
    ArrowDown: () => step(1),
    ArrowUp: () => step(-1),
    Home: () => moveTo(0),
    End: () => moveTo(Infinity),
    PageDown: () => moveTo(index + page),
    PageUp: () => moveTo(index - page),
    ArrowRight: () => (isFolder && !isOpen(row.entry!) ? props.store.toggle(row.path, true) : moveTo(index + 1)),
    ArrowLeft: () => {
      if (isFolder && !needle.value && isOpen(row.entry!)) props.store.toggle(row.path, false)
      else if (row) moveTo(Math.max(0, rows.value.findIndex((x) => x.path === folderOfPath(row.path))))
    },
    Enter: () => row && press(row),
    ' ': () => row && press(row),
  }
  const run = keys[event.key]
  if (run) {
    event.preventDefault()
    run()
    return
  }
  // The first letters of a name jump to it.
  if (event.key.length !== 1) return
  const wanted = event.key.toLowerCase()
  const next = [...rows.value.keys()].map((i) => (i + index + 1) % rows.value.length).find((i) => rows.value[i].entry?.name.toLowerCase().startsWith(wanted))
  if (next !== undefined) moveTo(next)
}

async function reveal(path: string) {
  cursor.value = path
  await nextTick()
  show(cursorIndex.value)
}
watch(() => props.active, (path) => path && void reveal(path))
// It can be in a folder that is still loading.
watch(cursorIndex, (index, before) => index >= 0 && before < 0 && cursor.value === props.active && void nextTick(() => show(index)))

async function refresh() {
  isRefreshing.value = true
  await props.store.refreshFolders()
  isRefreshing.value = false
}
</script>

<template>
  <div class="tree">
    <div class="top">
      <input v-model="search" type="search" class="field" placeholder="Find in open folders" aria-label="Find a file in the folders that are open" @keydown.down.prevent="box?.focus(), needle && step(1)" @keydown.up.prevent="needle && step(-1)" @keydown.enter.prevent="pressFound" @keydown.esc="search = ''" />
      <button type="button" class="tool" title="Close all folders" aria-label="Close all folders" @click="store.expanded.clear()"><ChevronsDownUp :size="16" /></button>
      <button type="button" class="tool" title="Refresh" aria-label="Refresh" :disabled="isRefreshing" @click="refresh"><RotateCw :size="15" :class="{ spinning: isRefreshing }" /></button>
    </div>
    <p v-if="needle && !rows.length" class="none small-text">No name in the open folders has “{{ search.trim() }}” in it.</p>
    <div ref="box" class="rows" role="tree" tabindex="0" aria-label="Files of the server" :aria-activedescendant="cursorIndex >= 0 ? `file-${cursorIndex}` : undefined" @scroll.passive="top = box!.scrollTop" @keydown="onKey">
      <div :style="{ height: `${rows.length * ROW}px` }">
        <div :style="{ transform: `translateY(${first * ROW}px)` }">
          <template v-for="{ row, index } in visible" :key="row.path">
            <div v-if="!row.entry" :id="`file-${index}`" class="row note" :class="{ bad: row.isProblem }" role="treeitem" :aria-level="row.depth + 1" :style="{ '--depth': row.depth }" :title="row.note"><span class="ellipsis">{{ row.note }}</span></div>
            <div
              v-else
              :id="`file-${index}`"
              class="row"
              :class="[`is-${row.entry.kind}`, { active: row.path === active, cursor: row.path === cursor, open: openFiles.has(row.path) }]"
              role="treeitem"
              :aria-level="row.depth + 1"
              :aria-expanded="row.entry.kind === 'folder' ? isOpen(row.entry) : undefined"
              :aria-selected="row.path === active"
              :aria-disabled="row.entry.kind !== 'folder' && row.entry.kind !== 'text'"
              :style="{ '--depth': row.depth }"
              :title="titleOf(row.entry)"
              @click="press(row)"
            >
              <template v-if="row.entry.kind === 'folder'">
                <ChevronRight class="chevron" :class="{ turned: isOpen(row.entry) }" :size="14" />
                <component :is="isOpen(row.entry) ? FolderOpen : Folder" class="icon folder-icon" :size="16" />
              </template>
              <template v-else>
                <span class="chevron" />
                <component :is="lookOf(row.entry).icon" class="icon" :size="16" :style="{ color: lookOf(row.entry).color }" />
              </template>
              <span class="name ellipsis">{{ partsOf(row.entry.name)[0] }}<mark v-if="partsOf(row.entry.name)[1]">{{ partsOf(row.entry.name)[1] }}</mark>{{ partsOf(row.entry.name)[2] }}</span>
              <span v-if="openFiles.get(row.path)?.isDirty || (!isOpen(row.entry) && changedFolders.has(row.path))" class="dot" title="Not saved" />
              <span v-else-if="row.entry.kind !== 'folder'" class="size numbers">{{ bytes(row.entry.size) }}</span>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.top {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 46px;
  padding: 0 6px 0 10px;
  border-bottom: 1px solid var(--line);
}

.top .field {
  flex: 1;
  min-width: 0;
  min-height: 30px;
  margin-right: 4px;
  font-size: 13.5px;
}

.tool {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius);
  color: var(--faint);
}

.tool:hover {
  background: var(--raised);
  color: var(--text);
}

.spinning {
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

.none {
  padding: 14px;
  overflow-wrap: anywhere;
}

.rows {
  flex: 1;
  min-height: 0;
  padding: 6px 0;
  overflow-y: auto;
}

.rows:focus-visible {
  outline: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 27px;
  padding: 0 10px 0 calc(8px + var(--depth) * 14px);
  /* A line for every folder it is in. */
  background-image: repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px 14px);
  background-position: 14px 0;
  background-repeat: no-repeat;
  background-size: calc(var(--depth) * 14px) 100%;
  color: var(--muted);
  font-size: 13.5px;
  cursor: pointer;
  user-select: none;
}

.row:hover {
  background-color: var(--surface);
  color: var(--text);
}

.row.open {
  color: var(--text);
}

.row.active {
  background-color: var(--raised);
  box-shadow: inset 2px 0 var(--ember);
  color: var(--text);
}

.rows:focus-visible .cursor {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

.row:is(.is-binary, .is-link, .is-closed, .note) {
  color: var(--faint);
  cursor: default;
}

.row:is(.is-binary, .is-link) {
  opacity: 0.7;
}

.note {
  padding-left: calc(28px + var(--depth) * 14px);
  font-size: 13px;
  font-style: italic;
}

.note.bad {
  color: var(--bad);
  font-style: normal;
}

.chevron {
  flex: none;
  width: 14px;
  color: var(--faint);
  transition: rotate 0.15s var(--ease);
}

.turned {
  rotate: 90deg;
}

.icon {
  flex: none;
}

.folder-icon {
  color: #c9a46a;
}

.name {
  flex: 1;
  min-width: 0;
}

mark {
  border-radius: 2px;
  background: rgb(255 91 56 / 0.35);
  color: inherit;
}

.size {
  flex: none;
  color: var(--faint);
  font-size: 12px;
  opacity: 0;
}

.row:is(:hover, .active, .cursor) .size {
  opacity: 1;
}

.dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ember);
}

@media (max-width: 800px) {
  .size {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinning {
    animation: none;
  }

  .chevron {
    transition: none;
  }
}
</style>
