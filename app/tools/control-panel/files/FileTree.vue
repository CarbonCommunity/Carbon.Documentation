<script setup lang="ts">
import { ChevronRight, ChevronsDownUp, CircleAlert, Copy, Ellipsis, FilePlus, FileText, Folder, FolderInput, FolderOpen, FolderPlus, Pencil, RotateCw, Trash2 } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CompileError } from '../../server/calls'
import type { FileEntry } from '../../server/files'
import { copyText } from '../../layout-designer/model/clipboard'
import { ask } from '../ask'
import { bytes, date, plural } from '../format'
import { messageOf, toast } from '../toasts'
import FileMenu, { type MenuItem } from './FileMenu.vue'
import { lookOf } from './icons'
import { trackOf, type Track } from './scroll-track'
import { folderOfPath, isInside, nameOfPath, type FileStore } from './store'

/** The folders of the server. Loads each one when it is unfolded, and only draws the rows on screen. */
const props = defineProps<{ store: FileStore; active: string; /** The errors of the plugins that didn't compile, by the path of their file. */ failed: Map<string, CompileError[]> }>()
const emit = defineEmits<{ open: [path: string]; moved: [from: string, to: string]; removed: [path: string] }>()

const ROW = matchMedia('(pointer: coarse)').matches ? 42 : 27
/** Rows get swapped this many at a time, so most of the scrolling redraws nothing. */
const STEP = 8

type Row = { path: string; depth: number; entry?: FileEntry; note?: string; isProblem?: boolean; isDraft?: boolean }

const search = ref('')
const needle = computed(() => search.value.trim().toLowerCase())
const isRefreshing = ref(false)
/** The name that is being typed: of something new in `folder`, or of what is at `path`. */
const naming = ref<{ what: 'file' | 'folder' | 'name'; folder: string; path: string; value: string } | null>(null)
const DRAFT = '<new>'

const rows = computed(() => {
  const result: Row[] = []
  function add(path: string, depth: number) {
    const folder = props.store.folders.get(path)
    if (!folder || (!folder.entries && !folder.problem)) return void (needle.value || result.push({ path: `${path}/…`, depth, note: 'Loading' }))
    if (folder.problem) return void result.push({ path: `${path}/…`, depth, note: folder.problem, isProblem: true })
    const isDrafting = naming.value && naming.value.what !== 'name' && naming.value.folder === path
    if (isDrafting) result.push({ path: DRAFT, depth, isDraft: true })
    if (!folder.entries!.length && !needle.value && !isDrafting) result.push({ path: `${path}/…`, depth, note: 'Empty' })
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
  // Carbon's folders that are somewhere else on the machine. Up here, or nobody finds them below all the others.
  for (const path of props.store.starts) {
    const at = result.length
    result.push({ path, depth: 0, entry: { name: path, path, kind: 'folder', size: 0, modified: 0 } })
    if (needle.value ? props.store.folders.get(path)?.entries : props.store.expanded.has(path)) add(path, 1)
    if (needle.value && result.length === at + 1 && !path.toLowerCase().includes(needle.value)) result.pop()
  }
  add('', 0)
  return result
})

const isOpen = (entry: FileEntry) => (needle.value ? !!props.store.folders.get(entry.path)?.entries : props.store.expanded.has(entry.path))
const openFiles = computed(() => new Map(props.store.files.map((x) => [x.path, x])))
/** Folders with a changed file in them, so it can be found when they are closed. */
const changedFolders = computed(() => new Set(props.store.files.filter((x) => x.isDirty).flatMap((x) => props.store.parentsOf(x.path))))

/** Folders with a plugin in them that didn't compile, for the same reason. */
const failedFolders = computed(() => new Set([...props.failed.keys()].flatMap((x) => props.store.parentsOf(x))))

function failureOf(entry: FileEntry) {
  if (entry.kind === 'folder') return !isOpen(entry) && failedFolders.value.has(entry.path) ? 'A plugin in here didn’t compile' : ''
  const errors = props.failed.get(entry.path)
  if (!errors) return ''
  const [first] = errors
  return first ? `Didn’t compile, ${plural(errors.length, 'error')}\nLine ${first.line}: ${first.message}` : 'Didn’t compile'
}

/** Parts of a name, to show what was found in it. */
function partsOf(name: string) {
  const at = needle.value ? name.toLowerCase().indexOf(needle.value) : -1
  return at < 0 ? [name, '', ''] : [name.slice(0, at), name.slice(at, at + needle.value.length), name.slice(at + needle.value.length)]
}

const KIND_NOTES = { folder: '', text: '', binary: 'Not text, so it doesn’t open here', link: 'A link to somewhere else, which isn’t followed', closed: 'Holds the keys of the panel, so it doesn’t open here' }
const titleOf = (x: FileEntry) => [x.name, failureOf(x), KIND_NOTES[x.kind], props.store.isStart(x.path) ? 'A folder of Carbon, outside of the server’s folder' : '', x.kind === 'folder' ? '' : bytes(x.size), x.modified ? `Changed ${date(x.modified / 1000)}` : ''].filter(Boolean).join('\n')

// ---------- What is on screen ----------

const box = useTemplateRef('box')
const top = ref(0)
const height = ref(600)
/** A whole screen more above and below: the browser scrolls on before the new rows are drawn. */
const spare = computed(() => Math.ceil(height.value / ROW))
const first = computed(() => Math.max(0, Math.floor((top.value / ROW - spare.value) / STEP) * STEP))
const last = computed(() => Math.ceil(((top.value + height.value) / ROW + spare.value) / STEP) * STEP)
const visible = computed(() => rows.value.slice(first.value, last.value).map((row, i) => ({ row, index: first.value + i })))
const track = shallowRef<Track | null>(null)
const measure = () => (track.value = box.value ? trackOf(box.value) : null)
const size = new ResizeObserver(([entry]) => {
  height.value = entry.contentRect.height
  measure()
})
watch(() => rows.value.length, measure, { flush: 'post' })
onMounted(() => size.observe(box.value!))
onUnmounted(() => size.disconnect())

/** Above the first row. */
const PADDING = 6
/** The plugins that didn't compile, on the scrollbar. */
const marks = computed(() => {
  const bar = track.value
  if (!bar || !props.failed.size) return []
  return rows.value.flatMap(({ entry }, index) => (entry && failureOf(entry) ? [{ index, path: entry.path, name: entry.name, y: bar.at(PADDING + (index + 0.5) * ROW) }] : []))
})
function goToMark(index: number) {
  cursor.value = rows.value[index].path
  box.value!.scrollTop = (index + 0.5) * ROW - box.value!.clientHeight / 2
}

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
    F2: () => row?.entry && rename(row.entry),
    Delete: () => row?.entry && void remove(row.entry),
    ContextMenu: () => openMenuByKey(),
    F10: () => event.shiftKey && openMenuByKey(),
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

// ---------- Making, renaming, moving, deleting ----------

const mayChange = (entry: FileEntry) => props.store.mayEdit && !props.store.isStart(entry.path) && entry.kind !== 'link' && entry.kind !== 'closed'
const READ_ONLY = 'Your account may read files, but not change them.'
/** Where something new goes: into the folder that is chosen, or next to the file that is. */
const folderHere = computed(() => {
  const entry = rows.value[cursorIndex.value]?.entry
  return !entry ? '' : entry.kind === 'folder' ? entry.path : folderOfPath(entry.path)
})
const placeOf = (folder: string) => folder || 'the server’s folder'

function startNew(what: 'file' | 'folder', folder = folderHere.value) {
  search.value = ''
  if (folder) props.store.toggle(folder, true)
  naming.value = { what, folder, path: '', value: '' }
}
function rename(entry: FileEntry) {
  if (!mayChange(entry)) return toast('bad', props.store.mayEdit ? `${entry.name} can’t be renamed here.` : READ_ONLY)
  search.value = ''
  naming.value = { what: 'name', folder: folderOfPath(entry.path), path: entry.path, value: entry.name }
}

let nameInput: unknown = null
/** A new folder can still be loading, so the input shows up later. Vue hands it over before it is on the page. */
async function startTyping(input: unknown) {
  if (input === nameInput) return
  nameInput = input
  await nextTick()
  if (!(input instanceof HTMLInputElement) || !naming.value) return
  input.focus({ preventScroll: true })
  const end = naming.value.what === 'name' ? naming.value.value.lastIndexOf('.') : 0
  input.setSelectionRange(0, end > 0 ? end : input.value.length)
}
watch(naming, async (now, before) => {
  if (!now || before) return
  await nextTick()
  show(rows.value.findIndex((x) => x.isDraft || x.path === now.path))
})

let isNaming = false
function stopNaming(isFocusKept = true) {
  naming.value = null
  if (isFocusKept) box.value?.focus({ preventScroll: true })
}
async function finishNaming(isByKey: boolean) {
  const now = naming.value
  if (!now || isNaming) return
  const name = now.value.trim()
  if (!name || (now.what === 'name' && name === nameOfPath(now.path))) return stopNaming(isByKey)
  isNaming = true
  try {
    if (now.what === 'name') {
      const to = await props.store.move(now.path, now.folder, name)
      cursor.value = to
      emit('moved', now.path, to)
    } else {
      const path = await props.store.create(now.folder, name, now.what === 'folder')
      cursor.value = path
      if (now.what === 'file') emit('open', path)
    }
    stopNaming(isByKey && now.what !== 'file')
  } catch (error) {
    toast('bad', messageOf(error))
    // Typed another name right away, or clicked somewhere else.
    if (!isByKey) stopNaming(false)
  } finally {
    isNaming = false
  }
}

async function move(from: string, folder: string) {
  try {
    const to = await props.store.move(from, folder, nameOfPath(from))
    if (to === from) return
    if (folder) props.store.toggle(folder, true)
    cursor.value = to
    emit('moved', from, to)
    toast('good', `Moved ${nameOfPath(from)} to ${placeOf(folder)}`)
  } catch (error) {
    toast('bad', `${nameOfPath(from)} didn’t move. ${messageOf(error)}`)
  }
}
async function askWhere(entry: FileEntry) {
  const suggestions = [...props.store.starts, ...[...props.store.folders.values()].flatMap((x) => x.entries ?? []).filter((x) => x.kind === 'folder' && !isInside(x.path, entry.path)).map((x) => x.path)]
  const answer = await ask({ title: `Move ${entry.name}`, text: `Type the folder it goes to, like ${props.store.placeOf('plugins') || 'carbon/plugins'}. Empty is the folder the server runs in.`, confirm: 'Move', input: { label: 'Folder', value: folderOfPath(entry.path), maxLength: 1000, suggestions: suggestions.sort() } })
  if (answer === null) return
  const typed = answer.trim().replaceAll('\\', '/').replace(/\/+$/, '')
  // A slash in front only means something for folders outside of the server's.
  const folder = props.store.starts.some((x) => isInside(typed, x)) ? typed : typed.replace(/^\/+/, '')
  if (folder !== folderOfPath(entry.path)) await move(entry.path, folder)
}

async function remove(entry: FileEntry) {
  if (!mayChange(entry)) return toast('bad', props.store.mayEdit ? `${entry.name} can’t be deleted here.` : READ_ONLY)
  const isFolder = entry.kind === 'folder'
  const unsaved = props.store.files.some((x) => x.isDirty && isInside(x.path, entry.path)) ? ' What you haven’t saved goes with it.' : ''
  const text = `${isFolder ? 'Everything in it goes too, and nothing' : 'It'} ${isFolder ? 'comes back' : 'doesn’t come back'}: the server has no recycle bin.${unsaved}`
  if ((await ask({ title: `Delete ${entry.name}?`, text, confirm: 'Delete for good', isDangerous: true, typed: isFolder ? entry.name : undefined })) === null) return
  try {
    const index = cursorIndex.value
    await props.store.remove(entry.path)
    emit('removed', entry.path)
    moveTo(Math.min(index, rows.value.length - 1))
    toast('good', `Deleted ${entry.name}`)
  } catch (error) {
    toast('bad', `${entry.name} isn’t deleted. ${messageOf(error)}`)
    void props.store.loadFolder(folderOfPath(entry.path))
  }
}

// ---------- Menu ----------

const menu = ref<{ x: number; y: number; label: string; items: MenuItem[] } | null>(null)

function openMenu(x: number, y: number, entry?: FileEntry) {
  if (entry) cursor.value = entry.path
  const folder = !entry ? '' : entry.kind === 'folder' ? entry.path : folderOfPath(entry.path)
  const items: MenuItem[] = []
  if (entry?.kind === 'text') items.push({ label: 'Open', icon: FileText, keys: 'Enter', run: () => emit('open', entry.path) })
  if (props.store.mayEdit) items.push({ label: 'New file', icon: FilePlus, isApart: items.length > 0, run: () => startNew('file', folder) }, { label: 'New folder', icon: FolderPlus, run: () => startNew('folder', folder) })
  if (entry) {
    if (mayChange(entry)) items.push({ label: 'Rename', icon: Pencil, keys: 'F2', isApart: true, run: () => rename(entry) }, { label: 'Move to…', icon: FolderInput, run: () => void askWhere(entry) })
    items.push({ label: 'Copy path', icon: Copy, isApart: !mayChange(entry) && items.length > 0, run: async () => void ((await copyText(entry.path)) && toast('good', `Copied ${entry.path}`)) })
    if (mayChange(entry)) items.push({ label: 'Delete', icon: Trash2, keys: 'Del', isDangerous: true, isApart: true, run: () => void remove(entry) })
  }
  if (items.length) menu.value = { x, y, label: entry?.name ?? 'The server’s folder', items }
}
function openMenuByKey() {
  const entry = rows.value[cursorIndex.value]?.entry
  const { left, bottom } = (document.getElementById(`file-${cursorIndex.value}`) ?? box.value!).getBoundingClientRect()
  openMenu(left + 40, bottom, entry)
}
function openMenuBelow(event: MouseEvent, entry: FileEntry) {
  const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  openMenu(left, bottom + 2, entry)
}

// ---------- Dragging ----------

const dragged = ref<FileEntry | null>(null)
/** The folder it would go to. */
const target = ref<string | null>(null)
let unfold: ReturnType<typeof setTimeout> | undefined

function onDragStart(event: DragEvent, entry: FileEntry) {
  dragged.value = entry
  event.dataTransfer!.effectAllowed = 'move'
  event.dataTransfer!.setData('text/plain', entry.path)
}
function onDragOver(event: DragEvent, entry?: FileEntry) {
  const from = dragged.value
  if (!from) return
  const folder = !entry ? '' : entry.kind === 'folder' ? entry.path : folderOfPath(entry.path)
  const isPossible = folder !== folderOfPath(from.path) && !isInside(folder, from.path)
  if (isPossible) event.preventDefault()
  const next = isPossible ? folder : null
  if (target.value !== next) {
    target.value = next
    clearTimeout(unfold)
    if (next && !props.store.expanded.has(next)) unfold = setTimeout(() => props.store.toggle(next, true), 700)
  }
}
function endDrag() {
  clearTimeout(unfold)
  dragged.value = target.value = null
}
async function onDrop() {
  const from = dragged.value
  const folder = target.value
  endDrag()
  if (!from || folder === null) return
  if ((await ask({ title: `Move ${from.name}?`, text: `It goes from ${placeOf(folderOfPath(from.path))} to ${placeOf(folder)}.`, confirm: 'Move' })) !== null) await move(from.path, folder)
}
const isTarget = (row: Row) => !!target.value && isInside(row.path, target.value)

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
  <div class="tree" :style="{ '--row': `${ROW}px` }">
    <div class="top">
      <input v-model="search" type="search" class="field" placeholder="Find a file" aria-label="Find a file in the folders that are open" @keydown.down.prevent="box?.focus(), needle && step(1)" @keydown.up.prevent="needle && step(-1)" @keydown.enter.prevent="pressFound" @keydown.esc="search = ''" />
      <button v-if="store.mayEdit" type="button" class="tool" :title="`New file in ${placeOf(folderHere)}`" aria-label="New file" @click="startNew('file')"><FilePlus :size="16" /></button>
      <button v-if="store.mayEdit" type="button" class="tool" :title="`New folder in ${placeOf(folderHere)}`" aria-label="New folder" @click="startNew('folder')"><FolderPlus :size="16" /></button>
      <button type="button" class="tool" title="Close all folders" aria-label="Close all folders" @click="store.expanded.clear()"><ChevronsDownUp :size="16" /></button>
      <button type="button" class="tool" title="Refresh" aria-label="Refresh" :disabled="isRefreshing" @click="refresh"><RotateCw :size="15" :class="{ spinning: isRefreshing }" /></button>
    </div>
    <p v-if="needle && !rows.length" class="none small-text">No name in the open folders has “{{ search.trim() }}” in it.</p>
    <div ref="box" class="rows" role="tree" tabindex="0" aria-label="Files of the server" :aria-activedescendant="cursorIndex >= 0 ? `file-${cursorIndex}` : undefined" :class="{ target: target === '' }" @scroll.passive="top = box!.scrollTop" @keydown="onKey" @contextmenu.prevent="openMenu($event.clientX, $event.clientY)" @dragover="onDragOver($event)" @drop.prevent="onDrop" @dragleave.self="target = null">
      <div :style="{ height: `${rows.length * ROW}px` }">
        <div :style="{ transform: `translateY(${first * ROW}px)` }">
          <template v-for="{ row, index } in visible" :key="row.path">
            <div v-if="row.isDraft || (row.entry && naming?.path === row.path)" class="row naming" :style="{ '--depth': row.depth }" @click.stop @contextmenu.stop>
              <span class="chevron" />
              <component :is="(row.entry ? row.entry.kind === 'folder' : naming!.what === 'folder') ? Folder : lookOf({ name: naming!.value, kind: 'text' }).icon" class="icon" :size="16" :style="{ color: (row.entry ? row.entry.kind === 'folder' : naming!.what === 'folder') ? '#c9a46a' : lookOf({ name: naming!.value, kind: 'text' }).color }" />
              <input :ref="startTyping" v-model="naming!.value" class="field" maxlength="255" autocomplete="off" autocapitalize="off" spellcheck="false" :aria-label="row.entry ? `New name of ${row.entry.name}` : naming!.what === 'folder' ? 'Name of the new folder' : 'Name of the new file'" :placeholder="row.entry ? '' : naming!.what === 'folder' ? 'Name' : 'Name, like Plugin.cs'" @keydown.stop @keydown.enter.prevent="finishNaming(true)" @keydown.esc.prevent="stopNaming()" @blur="finishNaming(false)" />
            </div>
            <div v-else-if="!row.entry" :id="`file-${index}`" class="row note" :class="{ bad: row.isProblem }" role="treeitem" :aria-level="row.depth + 1" :style="{ '--depth': row.depth }" :title="row.note"><span class="ellipsis">{{ row.note }}</span></div>
            <div
              v-else
              :id="`file-${index}`"
              class="row"
              :class="[`is-${row.entry.kind}`, { active: row.path === active, cursor: row.path === cursor, open: openFiles.has(row.path), failed: failed.has(row.path), target: isTarget(row), dragged: row.path === dragged?.path }]"
              role="treeitem"
              :aria-level="row.depth + 1"
              :aria-expanded="row.entry.kind === 'folder' ? isOpen(row.entry) : undefined"
              :aria-selected="row.path === active"
              :aria-disabled="row.entry.kind !== 'folder' && row.entry.kind !== 'text'"
              :style="{ '--depth': row.depth }"
              :title="titleOf(row.entry)"
              :draggable="mayChange(row.entry)"
              @click="press(row)"
              @contextmenu.prevent.stop="openMenu($event.clientX, $event.clientY, row.entry)"
              @dragstart="onDragStart($event, row.entry)"
              @dragover.stop="onDragOver($event, row.entry)"
              @dragend="endDrag"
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
              <span v-else-if="row.entry.kind !== 'folder' && !failed.has(row.path)" class="size numbers">{{ bytes(row.entry.size) }}</span>
              <span v-if="failureOf(row.entry)" class="failure numbers" role="img" :aria-label="failureOf(row.entry)">{{ failed.get(row.path)?.length || '' }}<CircleAlert :size="14" /></span>
              <button type="button" class="more" tabindex="-1" :aria-label="`What to do with ${row.entry.name}`" @click.stop="openMenuBelow($event, row.entry)"><Ellipsis :size="15" /></button>
            </div>
          </template>
        </div>
      </div>
    </div>
    <div v-if="track && marks.length" class="marks" aria-hidden="true" :style="{ top: `${track.top}px`, width: `${track.width}px`, height: `${track.height}px` }">
      <button v-for="mark in marks" :key="mark.path" type="button" tabindex="-1" :title="`${mark.name} didn’t compile`" :style="{ top: `${mark.y}px` }" @click="goToMark(mark.index)" />
    </div>
    <FileMenu v-if="menu" :key="`${menu.x} ${menu.y}`" v-bind="menu" @close="menu = null" />
  </div>
</template>

<style scoped>
.marks {
  position: absolute;
  right: 0;
  z-index: 1;
  pointer-events: none;
}

.marks button {
  position: absolute;
  inset-inline: 2px;
  height: 3px;
  margin-top: -1.5px;
  background: var(--bad);
  pointer-events: auto;
}

.tree {
  position: relative;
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
  /* Swapping rows would make the browser move the list by itself. */
  overflow-anchor: none;
}

.rows:focus-visible {
  outline: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--row);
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

.row.failed .name,
.failure {
  color: var(--bad);
}

.failure {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  font-size: 12px;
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

.row.target,
.rows.target {
  background-color: var(--ember-tint);
}

.row.dragged {
  opacity: 0.45;
}

.naming {
  padding-right: 6px;
  cursor: default;
}

.naming .field {
  flex: 1;
  min-width: 0;
  min-height: 24px;
  height: 24px;
  padding: 0 6px;
  font-size: 13.5px;
}

.more {
  display: none;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  margin-right: -5px;
  border-radius: var(--radius);
  color: var(--faint);
}

.more:hover {
  background: var(--line-strong);
  color: var(--text);
}

.row:is(:hover, .cursor) .more {
  display: grid;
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
  border-radius: var(--radius);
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

@media (pointer: coarse) {
  .row {
    font-size: 15px;
  }

  .tool,
  .more {
    width: 38px;
    height: 40px;
  }

  .more {
    margin-right: -10px;
  }

  .top .field,
  .naming .field {
    font-size: 16px;
  }
}

@media (max-width: 800px) {
  .size {
    opacity: 1;
  }

  .more {
    display: grid;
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
