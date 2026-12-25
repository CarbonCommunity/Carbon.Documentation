<script setup lang="ts">
import { ChevronRight, Crosshair, Eye, EyeOff, Lock, Route, Search, SquareDashed, Waypoints } from '@lucide/vue'
import { type Component, computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import type { MapPathItem } from '../model/document'
import { type FilterId, FILTERS, find } from '../model/find'
import { KINDS, kindOf, OTHER } from '../model/kinds'
import type { MapObject } from '../model/objects'
import { readableName } from '../model/prefabs'
import { lengthOf, routeColor, routeKind, routeLabel } from '../model/routes'
import { zonesIn, zoneText } from '../model/zones'

/** Everything on the map in folders: objects by what they are, then roads and rivers, then what Carbon adds. */
const editor = inject(editorKey)!
const GO = 'Double click, or F, to go there'
const query = ref('')
const isOpen = reactive<Record<string, boolean>>({ Monuments: true })

interface Row {
  id: string
  name: string
  note: string
  title: string
  count?: number
  color?: string
  isPicked: boolean
  /** Of an object of the map: how many of these can't be seen or clicked. */
  prefab?: number
  hidden?: number
  locked?: number
  pick: () => void
}
interface Folder {
  name: string
  icon: Component
  count: number
  rows: Row[]
  /** For what can be selected and hidden all at once. */
  prefabs?: Set<number>
  hidden?: number
}

/** Everything goes by this number of the document, but no more often than a list can be read: a brush changes the map all the time. */
const revision = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
watch([editor.document, () => editor.document.value?.revision.value], ([document], [before]) => {
  if (document !== before) revision.value++
  else timer ??= setTimeout(() => {
    timer = undefined
    revision.value++
  }, 120)
})
onBeforeUnmount(() => clearTimeout(timer))

const filter = ref<FilterId>('all')
const isReading = ref(false)
/** What the filter lets through. Null for all of it. */
const passed = shallowRef<MapObject[] | null>(null)
watch(() => {
  const { value: id } = filter
  return [id, revision.value, id === 'selected' && editor.selection.value, id === 'hidden' && editor.hidden.value, id === 'locked' && editor.locked.value, editor.prefabs.isKnown.value]
}, () => void sift(), { immediate: true })

async function sift() {
  const { value: id } = filter
  const document = editor.document.value
  if (id === 'all' || !document) return void (passed.value = null)
  if (id === 'near') return void (passed.value = editor.nearCamera())
  const picked = { selected: editor.selection, hidden: editor.hidden, locked: editor.locked }[id as string]
  if (picked) return void (passed.value = [...picked.value].flatMap((key) => document.objects.get(key) ?? []))
  const look = () => find(id, document, editor.prefabs, (x) => editor.knownBoundsOf(x))
  passed.value = look()
  if (id !== 'air' && id !== 'buried') return
  // Only what may be loose has to be measured, and once it was, it is known.
  isReading.value = true
  await editor.readShapes(new Set(passed.value.flatMap((x) => editor.prefabs.pathOf(x.prefab) ?? [])))
  if (filter.value !== id || editor.document.value !== document) return
  isReading.value = false
  passed.value = look()
}
watch(filter, () => (isReading.value = false), { flush: 'sync' })
// The camera moves all the time, and nobody reads a list while flying.
watch(filter, (id, _, onCleanup) => {
  if (id !== 'near') return
  const timer = setInterval(() => {
    const near = editor.document.value ? editor.nearCamera() : []
    const before = passed.value
    if (near.length !== before?.length || near.some((x, i) => x !== before[i])) passed.value = near
  }, 700)
  onCleanup(() => clearInterval(timer))
})

/** Counting takes a while on big maps, so it's apart from what is picked. */
const kinds = computed(() => {
  void revision.value
  void editor.prefabs.isKnown.value
  const counts = new Map<number, number>()
  for (const { prefab } of passed.value ?? editor.document.value?.objects.values() ?? []) counts.set(prefab, (counts.get(prefab) ?? 0) + 1)
  const folders = new Map([...KINDS.slice(1), OTHER].map((x) => [x, [] as { prefab: number; count: number; path: string; name: string }[]]))
  for (const [prefab, count] of counts) {
    const path = editor.prefabs.pathOf(prefab) ?? ''
    folders.get(path ? kindOf(path) : OTHER)!.push({ prefab, count, path, name: path ? readableName(path) : `Prefab ${prefab}` })
  }
  for (const rows of folders.values()) rows.sort((a, b) => a.name.localeCompare(b.name))
  return folders
})

/** How many of each prefab are hidden or locked. */
function countOf(keys: ReadonlySet<number>) {
  const counts = new Map<number, number>()
  const objects = editor.document.value?.objects
  for (const key of keys) {
    const prefab = objects?.get(key)?.prefab
    if (prefab !== undefined) counts.set(prefab, (counts.get(prefab) ?? 0) + 1)
  }
  return counts
}
const hiddenOf = computed(() => (void revision.value, countOf(editor.hidden.value)))
const lockedOf = computed(() => (void revision.value, countOf(editor.locked.value)))

const chosen = computed(() => new Set(editor.selected.value.map((x) => x.prefab)))
const folders = computed<Folder[]>(() => {
  const document = editor.document.value
  if (!document) return []
  void revision.value
  const out: Folder[] = []
  for (const [kind, rows] of kinds.value) {
    if (!rows.length) continue
    out.push({ name: kind.name, icon: kind.icon, count: rows.reduce((sum, x) => sum + x.count, 0), prefabs: new Set(rows.map((x) => x.prefab)), hidden: rows.reduce((sum, x) => sum + (hiddenOf.value.get(x.prefab) ?? 0), 0), rows: rows.map((x) => ({
      id: `o${x.prefab}`, name: x.name, note: x.path.split('/').at(-2)?.replaceAll('_', ' ') ?? '', title: `${x.path}\n${x.count > 1 ? 'Click to select the next one. ' : ''}${GO}`, count: x.count, isPicked: chosen.value.has(x.prefab), prefab: x.prefab, hidden: hiddenOf.value.get(x.prefab), locked: lockedOf.value.get(x.prefab), pick: () => next(x.prefab),
    })) })
  }
  if (passed.value) return out
  const paths = [...document.paths.values()]
  if (paths.length) {
    out.push({ name: 'Roads, rivers and tracks', icon: Route, count: paths.length, rows: paths.map((x) => ({
      id: `p${x.key}`, name: x.name, note: `${routeLabel(routeKind(x))}, ${Math.round(lengthOf(x.nodes)).toLocaleString('en-US')} m`, title: GO, color: routeColor(routeKind(x)), isPicked: editor.tool.value === 'paths' && editor.route.key === x.key, pick: () => pickPath(x),
    })) })
  }
  const routes = [...document.logic.values()].flatMap((x) => (x.kind === 'cargo' || x.kind === 'bradley' || x.kind === 'route' ? [x] : []))
  if (routes.length) {
    out.push({ name: 'Routes', icon: Waypoints, count: routes.length, rows: routes.map((x) => ({
      id: `l${x.key}`, name: x.kind === 'cargo' ? 'Cargo ship' : x.name, note: x.kind === 'cargo' ? 'Route' : x.kind === 'route' ? 'NPCs' : 'Patrol', title: GO, isPicked: editor.tool.value === 'logic' && editor.logic.key === x.key, pick: () => {
        editor.tool.value = 'logic'
        Object.assign(editor.logic, { tab: x.kind === 'route' ? 'npcs' : x.kind, key: x.key })
      },
    })) })
  }
  const zones = zonesIn(document.logic.values())
  if (zones.length) {
    out.push({ name: 'Zones', icon: SquareDashed, count: zones.length, rows: zones.map((x) => ({
      id: `z${x.key}`, name: x.name, note: zoneText(x), title: GO, color: x.color, isPicked: editor.tool.value === 'logic' && editor.logic.key === x.key, pick: () => {
        editor.tool.value = 'logic'
        Object.assign(editor.logic, { tab: 'zones', key: x.key })
      },
    })) })
  }
  return out
})

const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean))
const shown = computed(() => folders.value.flatMap((folder) => {
  if (!words.value.length) return [folder]
  const rows = folder.rows.filter((x) => words.value.every((w) => `${x.name} ${x.title}`.toLowerCase().includes(w)))
  return rows.length ? [{ ...folder, rows }] : []
}))
const total = computed(() => folders.value.reduce((sum, x) => sum + x.count, 0))
const allOf = (prefabs: ReadonlySet<number>) => [...(passed.value ?? editor.document.value!.objects.values())].filter((x) => prefabs.has(x.prefab))

/** One line of the list. Only those on screen exist. */
type Shown = { id: string; folder: Folder; row: Row | null }
const HEIGHT = 21
const list = useTemplateRef('list')
const height = ref(400)
const scroll = ref(0)
const lines = computed(() => shown.value.flatMap((folder): Shown[] => [{ id: folder.name, folder, row: null }, ...(isOpen[folder.name] || words.value.length ? folder.rows.map((row) => ({ id: row.id, folder, row })) : [])]))
const first = computed(() => Math.max(0, Math.min(lines.value.length - 1, Math.floor(scroll.value / HEIGHT)) - 8))
const visible = computed(() => lines.value.slice(first.value, first.value + Math.ceil(height.value / HEIGHT) + 16))
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => {
  const wasSeen = isInView(height.value)
  height.value = contentRect.height
  // A drawer that opened below it doesn't cover what is selected.
  if (wasSeen) reveal()
})
onMounted(() => {
  observer?.observe(list.value!)
  height.value = list.value!.clientHeight
  void nextTick(reveal)
})
onBeforeUnmount(() => observer?.disconnect())

// ---------- What is selected, in view ----------

const pickedLine = computed(() => lines.value.findIndex((x) => x.row?.isPicked))
const isInView = (tall: number) => pickedLine.value >= 0 && pickedLine.value * HEIGHT >= scroll.value && (pickedLine.value + 1) * HEIGHT <= scroll.value + tall

/** To the middle, with others around it. */
function reveal() {
  if (pickedLine.value < 0 || isInView(height.value) || !list.value) return
  list.value.scrollTop = Math.max(0, (pickedLine.value + 0.5) * HEIGHT - height.value / 2)
  scroll.value = list.value.scrollTop
}
// Not below the pointer: the second click of a double click would hit another one.
watch(() => editor.selection.value, () => !list.value?.matches(':hover') && reveal(), { flush: 'post' })

/** One after the other with each click. */
function next(prefab: number) {
  const { value: untouchable } = editor.untouchable
  const all = allOf(new Set([prefab])).filter((x) => !untouchable.has(x.key))
  if (!all.length) return
  const [key] = editor.selection.value
  const at = all[(all.findIndex((x) => x.key === key) + 1) % all.length]
  editor.tool.value = 'select'
  editor.select([at.key])
}

/** The second click of a double click is still about the same one. */
function click(row: Row, event: MouseEvent) {
  if (event.detail < 2) row.pick()
}

/** Hidden and locked ones are left alone. */
function selectAll(objects: Iterable<MapObject>) {
  const { value: untouchable } = editor.untouchable
  editor.tool.value = 'select'
  editor.selection.value = new Set([...objects].flatMap((x) => (untouchable.has(x.key) ? [] : [x.key])))
}

function flipHidden(prefabs: ReadonlySet<number>, isHidden: boolean) {
  const keys = [...editor.document.value!.objects.values()].filter((x) => prefabs.has(x.prefab)).map((x) => x.key)
  if (isHidden) editor.show(keys)
  else editor.hide(keys)
}

const unlock = (prefab: number) => editor.unlock(allOf(new Set([prefab])).map((x) => x.key))

function pickPath(path: MapPathItem) {
  editor.tool.value = 'paths'
  editor.route.key = path.key
}
</script>

<template>
  <div class="tree">
    <div class="search"><span class="find"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search this map" aria-label="Search this map" /></span>
      <select v-model="filter" class="field only" :class="{ on: filter !== 'all' }" aria-label="Show only" title="Show only some of what is on the map"><option v-for="x in FILTERS" :key="x.id" :value="x.id">{{ x.name }}</option></select>
    </div>
    <div v-if="passed" class="passed"><span>{{ isReading ? 'Measuring' : passed.length.toLocaleString('en-US') }} {{ isReading ? '' : passed.length === 1 ? 'object' : 'objects' }}</span><button v-if="passed.length && filter !== 'hidden' && filter !== 'locked'" type="button" @click="selectAll(passed)">Select them</button><button v-else-if="passed.length" type="button" @click="filter === 'hidden' ? editor.show(editor.hidden.value) : editor.unlock(editor.locked.value)">{{ filter === 'hidden' ? 'Show them all' : 'Unlock them all' }}</button><button type="button" @click="filter = 'all'">Show the whole list</button></div>
    <div ref="list" class="rows" @scroll.passive="scroll = list!.scrollTop">
      <div :style="{ height: `${lines.length * HEIGHT}px` }"><div :style="{ transform: `translateY(${first * HEIGHT}px)` }">
        <template v-for="{ id, folder, row: x } in visible" :key="id">
          <div v-if="!x" class="row-item head">
            <button type="button" class="folder" :aria-expanded="!!isOpen[folder.name] || !!words.length" @click="isOpen[folder.name] = !isOpen[folder.name]"><ChevronRight class="arrow" :size="12" /><component :is="folder.icon" class="kind" :size="13" /><span>{{ folder.name }}</span></button>
            <button v-if="folder.prefabs" type="button" class="mark" :class="{ on: folder.hidden === folder.count }" :aria-label="`${folder.hidden === folder.count ? 'Show' : 'Hide'} ${folder.name}`" :title="folder.hidden === folder.count ? 'Show all of these' : 'Hide all of these'" @click="flipHidden(folder.prefabs, folder.hidden === folder.count)"><EyeOff v-if="folder.hidden === folder.count" :size="12" /><Eye v-else :size="12" /></button>
            <button v-if="folder.prefabs" type="button" class="all" :title="`Select all ${folder.count.toLocaleString('en-US')}`" @click="selectAll(allOf(folder.prefabs))">{{ folder.count.toLocaleString('en-US') }}</button>
            <small v-else>{{ folder.count.toLocaleString('en-US') }}</small>
          </div>
          <div v-else class="row-item" :class="{ picked: x.isPicked, unseen: x.hidden && x.hidden >= x.count! }">
            <button type="button" :title="x.title" @click="click(x, $event)" @dblclick="editor.focusSelection()"><i v-if="x.color" :style="{ background: x.color }" /><span>{{ x.name }}</span><em>{{ x.note }}</em></button>
            <template v-if="x.prefab !== undefined">
              <button v-if="x.locked" type="button" class="mark on" :aria-label="`Unlock ${x.name}`" :title="`Unlock ${x.locked.toLocaleString('en-US')}`" @click="unlock(x.prefab)"><Lock :size="11" /></button>
              <button type="button" class="mark" :class="{ on: x.hidden }" :aria-label="`${x.hidden ? 'Show' : 'Hide'} ${x.name}`" :title="x.hidden ? `Show ${x.hidden.toLocaleString('en-US')}` : 'Hide'" @click="flipHidden(new Set([x.prefab]), !!x.hidden)"><EyeOff v-if="x.hidden" :size="12" /><Eye v-else :size="12" /></button>
            </template>
            <button v-if="x.prefab !== undefined && x.count! > 1" type="button" class="all" :title="`Select all ${x.count!.toLocaleString('en-US')}`" @click="selectAll(allOf(new Set([x.prefab])))">{{ x.count!.toLocaleString('en-US') }}</button>
            <button v-else type="button" class="go" :aria-label="`Go to ${x.name}`" title="Go there" @click="x.pick(), editor.focusSelection()"><Crosshair :size="12" /></button>
          </div>
        </template>
      </div></div>
      <p v-if="!shown.length" class="nothing">{{ passed && !passed.length ? 'There is nothing like that here.' : total ? 'Nothing on this map is called that.' : 'The map is empty. Drag prefabs onto it, or shape the land with the tools on the left.' }}</p>
    </div>
    <footer><span>{{ total.toLocaleString('en-US') }} {{ passed ? 'in the list' : 'on the map' }}</span><button v-if="editor.selected.value.length" type="button" title="Deselect (Esc)" @click="editor.select([])">{{ editor.selected.value.length.toLocaleString('en-US') }} selected</button><span v-else>Nothing selected</span></footer>
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search {
  display: flex;
  flex: none;
  gap: 4px;
  padding: 0 6px 6px;
}

.search select.field.only.only {
  flex: none;
  width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}

.search .only.on.on.on {
  background-color: var(--picked);
  color: #fff;
}

.find {
  position: relative;
  flex: 1;
  min-width: 0;
}

.passed {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 2px 10px;
  padding: 0 11px 5px;
  color: var(--muted);
  font-size: 12px;
}

.passed button {
  color: var(--ember);
}

.passed button:hover {
  text-decoration: underline;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--faint);
}

.search .field.field.field.field {
  height: 26px;
  min-height: 26px;
}

.search input.field.field.field {
  padding-left: 28px;
}

.rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.folder,
.row-item > button:first-child {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  height: 21px;
  padding: 0 3px 0 9px;
  text-align: left;
  white-space: nowrap;
}

.folder.folder {
  flex: 1;
  width: 0;
  font-weight: 640;
}

.folder:hover,
.row-item:hover {
  background: var(--raised);
}

.folder span {
  flex: 1;
}

.arrow {
  color: var(--faint);
  transition: transform 0.1s;
}

.folder[aria-expanded='true'] .arrow {
  transform: rotate(90deg);
}

.kind {
  color: var(--folder);
}

small,
em,
.all {
  color: var(--faint);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.row-item {
  position: relative;
  display: flex;
  align-items: center;
}

.row-item.picked {
  background: var(--picked);
}

.row-item:not(.head) > button:first-child {
  flex: 1 1 auto;
  width: auto;
  padding-left: 30px;
}

.row-item span {
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--listed);
  text-overflow: ellipsis;
}

.row-item.picked span {
  color: #fff;
}

.row-item i {
  flex: none;
  width: 9px;
  height: 3px;
}

.row-item.picked em {
  color: #c9d6b2;
}

em {
  flex: 1 1000 auto;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
}

.all {
  flex: none;
  min-width: 38px;
  height: 21px;
  padding: 0 11px 0 4px;
  color: var(--muted);
  text-align: right;
}

.all:hover {
  color: var(--text);
  text-decoration: underline;
}

/* Gives its room to a long name until it is pointed at. */
.go {
  flex: 0 100000 38px;
  min-width: 11px;
  overflow: hidden;
}

.row-item:hover .go,
.go:focus-visible {
  min-width: 38px;
}

.go,
.mark {
  display: grid;
  place-items: center;
  height: 21px;
  color: var(--faint);
  opacity: 0;
}

.mark {
  flex: none;
  width: 20px;
}

/* Over the end of the line, so the names of all lines end at the same place. */
.row-item:not(.head) .mark {
  position: absolute;
  right: 38px;
  background: var(--panel);
}

.row-item:not(.head) .mark + .mark {
  right: 38px;
}

.row-item:not(.head) .mark:has(+ .mark) {
  right: 58px;
}

.row-item:hover .mark.mark {
  background: var(--raised);
}

.row-item.picked .mark.mark {
  background: var(--picked);
}

.row-item:has(.mark.on) em {
  padding-right: 20px;
}

.row-item:has(.mark.on + .mark) em {
  padding-right: 40px;
}

.mark.on {
  opacity: 1;
}

.go:hover,
.mark:hover {
  color: var(--text);
}

.go:focus-visible,
.mark:focus-visible,
.row-item:hover .mark,
.row-item:hover .go {
  opacity: 1;
}

.head small {
  padding: 0 11px 0 4px;
  color: var(--muted);
}

.unseen span {
  opacity: 0.5;
}

.nothing {
  padding: 10px 11px;
  color: var(--faint);
  line-height: 1.45;
}

footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  height: 26px;
  padding: 0 11px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

footer button:hover {
  color: var(--text);
}
</style>
