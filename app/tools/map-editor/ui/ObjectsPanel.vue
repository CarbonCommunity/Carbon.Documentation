<script setup lang="ts">
import { ChevronRight, Crosshair, Route, Search, SquareDashed, Waypoints } from '@lucide/vue'
import { type Component, computed, inject, reactive, ref } from 'vue'
import { editorKey } from '../editor'
import type { MapPathItem } from '../model/document'
import { KINDS, kindOf, OTHER } from '../model/kinds'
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
  pick: () => void
  pickAll?: () => void
}
interface Folder {
  name: string
  icon: Component
  count: number
  rows: Row[]
}

/** Counting takes a while on big maps, so it's apart from what is picked. */
const kinds = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  void editor.prefabs.isKnown.value
  const counts = new Map<number, number>()
  for (const { prefab } of document?.objects.values() ?? []) counts.set(prefab, (counts.get(prefab) ?? 0) + 1)
  const folders = new Map([...KINDS.slice(1), OTHER].map((x) => [x, [] as { prefab: number; count: number; path: string; name: string }[]]))
  for (const [prefab, count] of counts) {
    const path = editor.prefabs.pathOf(prefab) ?? ''
    folders.get(path ? kindOf(path) : OTHER)!.push({ prefab, count, path, name: path ? readableName(path) : `Prefab ${prefab}` })
  }
  for (const rows of folders.values()) rows.sort((a, b) => a.name.localeCompare(b.name))
  return folders
})

const chosen = computed(() => new Set(editor.selected.value.map((x) => x.prefab)))
const folders = computed<Folder[]>(() => {
  const document = editor.document.value
  if (!document) return []
  void document.revision.value
  const out: Folder[] = []
  for (const [kind, rows] of kinds.value) {
    if (!rows.length) continue
    out.push({ name: kind.name, icon: kind.icon, count: rows.reduce((sum, x) => sum + x.count, 0), rows: rows.map((x) => ({
      id: `o${x.prefab}`, name: x.name, note: x.path.split('/').at(-2)?.replaceAll('_', ' ') ?? '', title: `${x.path}\n${x.count > 1 ? 'Click to select the next one. ' : ''}${GO}`, count: x.count, isPicked: chosen.value.has(x.prefab), pick: () => next(x.prefab), pickAll: () => selectAll(x.prefab),
    })) })
  }
  const paths = [...document.paths.values()]
  if (paths.length) {
    out.push({ name: 'Roads, rivers and tracks', icon: Route, count: paths.length, rows: paths.map((x) => ({
      id: `p${x.key}`, name: x.name, note: `${routeLabel(routeKind(x))}, ${Math.round(lengthOf(x.nodes)).toLocaleString('en-US')} m`, title: GO, color: routeColor(routeKind(x)), isPicked: editor.tool.value === 'paths' && editor.route.key === x.key, pick: () => pickPath(x),
    })) })
  }
  const routes = [...document.logic.values()].flatMap((x) => (x.kind === 'cargo' || x.kind === 'bradley' ? [x] : []))
  if (routes.length) {
    out.push({ name: 'Ship and Bradley routes', icon: Waypoints, count: routes.length, rows: routes.map((x) => ({
      id: `l${x.key}`, name: x.kind === 'cargo' ? 'Cargo ship' : x.name, note: x.kind === 'cargo' ? 'Route' : 'Patrol', title: GO, isPicked: editor.tool.value === 'logic' && editor.logic.key === x.key, pick: () => {
        editor.tool.value = 'logic'
        Object.assign(editor.logic, { tab: x.kind, key: x.key })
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
/** So many rows would hold up the page. */
const MOST = 200

const allOf = (prefab: number) => [...editor.document.value!.objects.values()].filter((x) => x.prefab === prefab)

/** One after the other with each click. */
function next(prefab: number) {
  const all = allOf(prefab)
  const [key] = editor.selection.value
  const at = all[(all.findIndex((x) => x.key === key) + 1) % all.length]
  editor.tool.value = 'select'
  editor.select([at.key])
}

/** The second click of a double click is still about the same one. */
function click(row: Row, event: MouseEvent) {
  if (event.detail < 2) row.pick()
}

function selectAll(prefab: number) {
  editor.tool.value = 'select'
  editor.selection.value = new Set(allOf(prefab).map((x) => x.key))
}

function pickPath(path: MapPathItem) {
  editor.tool.value = 'paths'
  editor.route.key = path.key
}
</script>

<template>
  <div class="tree">
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search this map" aria-label="Search this map" /></div>
    <div class="rows">
      <template v-for="folder in shown" :key="folder.name">
        <button type="button" class="folder" :aria-expanded="!!isOpen[folder.name] || !!words.length" @click="isOpen[folder.name] = !isOpen[folder.name]"><ChevronRight class="arrow" :size="12" /><component :is="folder.icon" class="kind" :size="13" /><span>{{ folder.name }}</span><small>{{ folder.count.toLocaleString('en-US') }}</small></button>
        <template v-if="isOpen[folder.name] || words.length">
          <div v-for="x in folder.rows.slice(0, MOST)" :key="x.id" class="row-item" :class="{ picked: x.isPicked }">
            <button type="button" :title="x.title" @click="click(x, $event)" @dblclick="editor.focusSelection()"><i v-if="x.color" :style="{ background: x.color }" /><span>{{ x.name }}</span><em>{{ x.note }}</em></button>
            <button v-if="x.pickAll && x.count! > 1" type="button" class="all" :title="`Select all ${x.count}`" @click="x.pickAll">{{ x.count!.toLocaleString('en-US') }}</button>
            <button v-else type="button" class="go" :aria-label="`Go to ${x.name}`" title="Go there" @click="x.pick(), editor.focusSelection()"><Crosshair :size="12" /></button>
          </div>
          <p v-if="folder.rows.length > MOST" class="more">{{ (folder.rows.length - MOST).toLocaleString('en-US') }} more. Search to find them.</p>
        </template>
      </template>
      <p v-if="!shown.length" class="nothing">{{ total ? 'Nothing on this map is called that.' : 'The map is empty. Drag prefabs onto it, or shape the land with the tools at the top.' }}</p>
    </div>
    <footer><span>{{ total.toLocaleString('en-US') }} on the map</span><button v-if="editor.selected.value.length" type="button" title="Deselect (Esc)" @click="editor.select([])">{{ editor.selected.value.length.toLocaleString('en-US') }} selected</button><span v-else>Nothing selected</span></footer>
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search {
  position: relative;
  flex: none;
  padding: 2px 5px 5px;
}

.search svg {
  position: absolute;
  top: 7px;
  left: 12px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

.rows {
  flex: 1;
  min-height: 0;
  padding: 0 4px 6px;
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
  height: 20px;
  padding: 0 6px 0 3px;
  border-radius: 2px;
  text-align: left;
  white-space: nowrap;
}

.folder {
  font-weight: 560;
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
.all,
footer {
  color: var(--faint);
  font-size: 11.5px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.row-item {
  display: flex;
  align-items: center;
  border-radius: 2px;
}

.row-item.picked {
  background: var(--picked);
}

.row-item > button:first-child {
  flex: 1;
  width: 0;
  padding-left: 21px;
}

.row-item span {
  flex: none;
  max-width: 70%;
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
  border-radius: 1px;
}

em {
  flex: 1;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
}

.all {
  flex: none;
  min-width: 24px;
  height: 20px;
  padding: 0 5px;
  text-align: right;
}

.all:hover {
  color: var(--text);
  text-decoration: underline;
}

.go {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 20px;
  color: var(--faint);
  opacity: 0;
}

.go:hover {
  color: var(--text);
}

.go:focus-visible,
.row-item:hover .go {
  opacity: 1;
}

.more,
.nothing {
  padding: 4px 8px 6px 24px;
  color: var(--faint);
}

.nothing {
  padding: 10px;
  line-height: 1.45;
}

footer {
  display: flex;
  flex: none;
  justify-content: space-between;
  padding: 3px 9px;
}

footer button:hover {
  color: var(--text);
}
</style>
