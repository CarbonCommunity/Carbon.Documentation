import { computed, effectScope, ref, watch } from 'vue'
import { copy, defaultCanvas, migrateLayoutData, type Layout, type LayoutData } from '../model/layout'
import { buildStarter, STARTERS } from '../model/starters'
import type { LayoutPreset } from '../model/types'
import { watchQuiet } from './browser'
import { applyData, canvas, currentLayoutId, dataSources, elements, selectedIds } from './document'
import { commitHistory, forgetHistory, resetHistory } from './history'
import { describeStorageError, readJson, saveError, saveState, writeJson } from './storage'

// The saved layouts and which of them are open. They live in this browser's storage.

const STORAGE_KEY = 'carbon-layout-designer:v1'
/** What was under the key when it couldn't be read, so it isn't lost when new work is saved. */
const UNREADABLE_KEY = 'carbon-layout-designer:unreadable'

/** Set when the stored layouts couldn't be read at the start. */
export const wasUnreadable = ref(false)

const emptyData = (): LayoutData => ({ elements: [], canvas: defaultCanvas() })

export const layouts = ref<Layout[]>([])

/** The layouts with a tab, in order. Closing a tab only takes the id out of here. */
export const openTabs = ref<string[]>([])

export const currentLayout = computed(() => layouts.value.find((l) => l.id === currentLayoutId.value) ?? null)

export const openTabLayouts = computed(() => openTabs.value.map((id) => layouts.value.find((l) => l.id === id)).filter((l): l is Layout => !!l))

function openTab(id: string) {
  if (!openTabs.value.includes(id)) openTabs.value.push(id)
}

// Recent means recently closed.
const RECENT_MAX = 6

const recentIds = ref<string[]>([])

function pushRecent(...ids: string[]) {
  const incoming = ids.filter(Boolean)
  if (!incoming.length) return
  recentIds.value = [...incoming, ...recentIds.value.filter((id) => !incoming.includes(id))].slice(0, 30)
}

export const recentLayouts = computed(() => {
  const open = new Set(openTabs.value)
  const out: Layout[] = []
  for (const id of recentIds.value) {
    if (open.has(id)) continue // never list a layout that's currently open in a tab
    const l = layouts.value.find((x) => x.id === id)
    if (l) out.push(l)
    if (out.length >= RECENT_MAX) break
  }
  return out
})

export function switchLayout(id: string) {
  const l = layouts.value.find((x) => x.id === id)
  if (!l) return
  openTab(id) // selecting a layout (re)opens it as a tab
  if (id === currentLayoutId.value) return
  persist()
  currentLayoutId.value = id
  applyData(l.data)
  stampBackup(l)
  resetHistory()
}

/** Close a document tab (the layout itself is kept). Activates a neighbor, or the empty state. */
export function closeTab(id: string) {
  const idx = openTabs.value.indexOf(id)
  if (idx < 0) return
  if (currentLayoutId.value === id) persist() // save edits before leaving
  openTabs.value.splice(idx, 1)
  pushRecent(id) // closing a tab makes the layout "recent" (quick re-open)
  if (currentLayoutId.value === id) {
    const next = openTabs.value[idx] ?? openTabs.value[idx - 1] ?? null
    currentLayoutId.value = next
    applyData(currentLayout.value?.data ?? emptyData())
    stampBackup(currentLayout.value)
    resetHistory()
  }
  persist()
}

/** Every layout stays saved, and the open ones stay open. */
export function goToStart() {
  persist()
  currentLayoutId.value = null
  applyData(emptyData())
  resetHistory()
  persist()
}

/** Reorder an open tab, dropping it before `beforeId` (null = move to the end). */
export function reorderTab(id: string, beforeId: string | null) {
  if (id === beforeId) return
  const from = openTabs.value.indexOf(id)
  if (from < 0) return
  const arr = openTabs.value.slice()
  arr.splice(from, 1)
  let to = arr.length
  if (beforeId) {
    const idx = arr.indexOf(beforeId)
    if (idx >= 0) to = idx
  }
  arr.splice(to, 0, id)
  openTabs.value = arr
  persist()
}

/** Close a set of tabs at once (keeping the layouts), activating the nearest survivor if the current
 *  tab is among them. Backs the "Close others / to the left / to the right" tab commands. */
export function closeTabs(ids: string[]) {
  const set = new Set(ids.filter((id) => openTabs.value.includes(id)))
  if (!set.size) return
  const cur = currentLayoutId.value
  if (cur && set.has(cur)) persist() // save edits before leaving the active tab
  pushRecent(...openTabs.value.filter((id) => set.has(id)))
  let next = cur
  if (cur && set.has(cur)) {
    const i = openTabs.value.indexOf(cur)
    next =
      openTabs.value.slice(i).find((id) => !set.has(id)) ?? // nearest survivor to the right
      [...openTabs.value.slice(0, i)].reverse().find((id) => !set.has(id)) ?? // else to the left
      null
  }
  openTabs.value = openTabs.value.filter((id) => !set.has(id))
  if (next !== currentLayoutId.value) {
    currentLayoutId.value = next
    applyData(currentLayout.value?.data ?? emptyData())
    stampBackup(currentLayout.value)
    resetHistory()
  }
  persist()
}

export function layoutNameTaken(name: string, exceptId?: string): boolean {
  const n = name.trim().toLowerCase()
  return !!n && layouts.value.some((l) => l.id !== exceptId && l.name.trim().toLowerCase() === n)
}

/** `name`, or `name (2)`, `name (3)`… — the first variant not already taken by another layout. */
export function uniqueLayoutName(name: string, exceptId?: string): string {
  const base = name.trim() || 'Layout'
  if (!layoutNameTaken(base, exceptId)) return base
  let i = 2
  while (layoutNameTaken(`${base} ${i}`, exceptId)) i++
  return `${base} ${i}`
}

export function renameLayout(id: string, name: string) {
  const l = layouts.value.find((x) => x.id === id)
  if (!l) return
  const trimmed = name.trim()
  if (!trimmed) return // empty keeps the old name
  l.name = uniqueLayoutName(trimmed, id) // never let two layouts share a name
  persist()
}

/** Moves a layout in front of `beforeId`, or to the end. Folders show this order too. */
export function moveLayout(id: string, beforeId: string | null) {
  if (id === beforeId) return
  const from = layouts.value.findIndex((l) => l.id === id)
  if (from < 0) return
  const arr = layouts.value.slice()
  const [moved] = arr.splice(from, 1)
  let to = arr.length
  if (beforeId) {
    const idx = arr.findIndex((l) => l.id === beforeId)
    if (idx >= 0) to = idx
  }
  arr.splice(to, 0, moved)
  layouts.value = arr
  persist()
}

/** An empty folder takes it out of any. */
export function setLayoutFolder(id: string, folder: string) {
  const l = layouts.value.find((x) => x.id === id)
  if (!l) return
  if (folder.trim()) l.folder = folder.trim()
  else delete l.folder
  persist()
}

export function deleteLayout(id: string) {
  const i = layouts.value.findIndex((x) => x.id === id)
  if (i < 0) return
  layouts.value.splice(i, 1)
  forgetHistory(id)
  const tabIdx = openTabs.value.indexOf(id)
  if (tabIdx >= 0) openTabs.value.splice(tabIdx, 1)
  if (currentLayoutId.value === id) {
    const next = openTabs.value[tabIdx] ?? openTabs.value[tabIdx - 1] ?? null
    currentLayoutId.value = next
    applyData(currentLayout.value?.data ?? emptyData())
    stampBackup(currentLayout.value)
    resetHistory()
  }
  persist()
}

export const folders = computed(() => [...new Set(layouts.value.flatMap((x) => x.folder ?? []))].sort((a, b) => a.localeCompare(b)))

/** The ones without a folder first. */
export const groupedLayouts = computed(() => [
  { folder: null, items: layouts.value.filter((x) => !x.folder) },
  ...folders.value.map((folder) => ({ folder, items: layouts.value.filter((x) => x.folder === folder) })),
])

// ---------- Storage ----------

interface PersistedStore {
  layouts: Layout[]
  currentLayoutId: string | null
  openTabs: string[]
  recentIds: string[]
}

/** Reads what any earlier version stored. Null when there are no layouts in it. */
function migrate(raw: unknown): PersistedStore | null {
  const o = raw as Partial<Record<'layouts' | 'currentLayoutId' | 'openTabs' | 'recentIds', unknown>> | null
  const list = Array.isArray(o?.layouts) ? (o.layouts as Layout[]).filter((x) => x?.id && x.data) : []
  if (!o || !list.length) return null
  for (const l of list) migrateLayoutData(l.data)

  const exists = new Set(list.map((l) => l.id))
  const known = (ids: unknown) => (Array.isArray(ids) ? ids.filter((id: string) => exists.has(id)) : [])
  const current = exists.has(o.currentLayoutId as string) ? (o.currentLayoutId as string) : null
  // Before there were tabs, only the current layout was stored.
  const open = known(o.openTabs)
  if (!open.length && current) open.push(current)

  return { layouts: list, currentLayoutId: current && open.includes(current) ? current : (open[0] ?? null), openTabs: open, recentIds: known(o.recentIds) }
}

/** What is saved, the newest first, for a list to pick from. */
export function savedLayouts(): Pick<Layout, 'id' | 'name' | 'updatedAt'>[] {
  try {
    return (migrate(readJson(STORAGE_KEY))?.layouts ?? []).map(({ id, name, updatedAt }) => ({ id, name, updatedAt })).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  } catch {
    return []
  }
}

export function persist() {
  const cur = currentLayout.value
  if (cur) {
    const data = copy({ elements: elements.value, dataSources: dataSources.value, canvas })
    if (JSON.stringify(data) !== JSON.stringify(cur.data)) {
      cur.data = data
      cur.updatedAt = Date.now()
    }
  }
  try {
    writeJson(STORAGE_KEY, { version: 1, layouts: layouts.value, currentLayoutId: currentLayoutId.value, openTabs: openTabs.value, recentIds: recentIds.value })
    saveState.value = 'saved'
  } catch (error) {
    saveError.value = describeStorageError(error)
    saveState.value = 'failed'
  }
}

function stampBackup(l: Layout | null) {
  if (l) l.backup = copy(l.data)
}

/** Back to how the layout was when it was last opened. Can be undone. */
export function restoreBackup(id: string): boolean {
  const l = layouts.value.find((x) => x.id === id)
  if (!l?.backup) return false
  l.data = copy(l.backup)
  if (currentLayoutId.value === id) applyData(l.data)
  persist()
  return true
}

function load() {
  try {
    const store = migrate(readJson(STORAGE_KEY))
    if (!store) return
    layouts.value = store.layouts
    openTabs.value = store.openTabs
    recentIds.value = store.recentIds
    currentLayoutId.value = store.currentLayoutId
    applyData(currentLayout.value?.data ?? emptyData())
    stampBackup(currentLayout.value)
  } catch (error) {
    if (error instanceof DOMException) {
      saveError.value = describeStorageError(error)
      saveState.value = 'failed'
      return
    }
    wasUnreadable.value = true
    try {
      localStorage.setItem(UNREADABLE_KEY, localStorage.getItem(STORAGE_KEY) ?? '')
    } catch {
      // No room for the copy. The warning on the page says what happened.
    }
  }
}

/** Another browser tab saved. Takes its layouts, except the one that is open here. */
function onStorage(e: StorageEvent) {
  if (e.key !== STORAGE_KEY || !e.newValue) return
  try {
    const store = migrate(JSON.parse(e.newValue))
    if (!store) return
    const mine = currentLayout.value
    const merged = store.layouts.map((l) => (l.id === mine?.id ? mine : l))
    if (mine && !merged.includes(mine)) merged.push(mine)
    layouts.value = merged
    openTabs.value = openTabs.value.filter((id) => merged.some((l) => l.id === id))
  } catch {
    // Written by something else. What is open here stays as it is.
  }
}

let isStarted = false

/** Reads the stored layouts and starts saving. Everything is saved 350 ms after the last change. */
export function start() {
  if (isStarted) return
  isStarted = true
  load()
  resetHistory()

  const save = () => {
    commitHistory()
    persist()
  }
  // Detached, so it goes on when the page is left and opened again.
  effectScope(true).run(() => {
    watch([elements, dataSources, canvas], () => currentLayoutId.value && (saveState.value = 'saving'), { deep: true })
    watchQuiet([elements, dataSources, canvas], save, 350)
  })
  window.addEventListener('pagehide', () => saveState.value === 'saving' && save())
  window.addEventListener('storage', onStorage)
}

// ---------- New layouts ----------

let made = 0
const newLayoutId = () => `layout-${Date.now()}-${++made}`

/** Adds a layout without opening it. */
export function addLayout(name: string, data: LayoutData, folder?: string): Layout {
  const layout: Layout = { id: newLayoutId(), name: uniqueLayoutName(name), data: migrateLayoutData(copy(data)), updatedAt: Date.now(), ...(folder ? { folder } : {}) }
  layouts.value.push(layout)
  return layout
}

export function newLayout(preset: LayoutPreset = 'empty', folder?: string) {
  const { id } = addLayout(uniqueLayoutName(preset === 'empty' ? 'Layout' : STARTERS.find((x) => x.id === preset)!.name), buildStarter(preset), folder)
  switchLayout(id)
  const root = elements.value[0]
  if (root) selectedIds.value = [root.id]
}

/** Edits need a layout to go into. */
export function ensureLayout() {
  if (!currentLayoutId.value) newLayout()
}

export function duplicateLayout(id: string) {
  persist()
  const source = layouts.value.find((l) => l.id === id)
  if (source) switchLayout(addLayout(`${source.name} copy`, source.data, source.folder).id)
}

/** Replaces everything in a folder. Used for the examples, so opening them again brings the originals back. */
export function replaceFolder(folder: string, items: { name: string; data: LayoutData }[]) {
  for (const l of layouts.value.filter((x) => x.folder === folder)) deleteLayout(l.id)
  const added = items.map((x) => addLayout(x.name, x.data, folder))
  persist()
  return added
}
