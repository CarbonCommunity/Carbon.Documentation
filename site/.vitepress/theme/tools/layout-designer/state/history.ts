import { ref } from 'vue'
import { applyData, currentLayoutId, elements, selectedIds, snapshot } from './document'
import { readJson, stored } from './storage'

// Every layout has its own steps, so undo never leads into another layout. They are kept for as
// long as the browser tab is open.

/** Off means that switching to another layout forgets the steps. */
export const preserveHistory = stored('carbon-layout-designer:settings:preserveHistory', true)

/** The oldest steps go once a layout has more than this. */
export const historyLimitKb = stored('carbon-layout-designer:settings:historyLimitKb', 256)

export const historySteps = ref(0)
export const historyBytes = ref(0)

interface LayoutHistory {
  past: string[]
  future: string[]
  current: string | null
}

const histories = new Map<string, LayoutHistory>()

export const canUndo = ref(false)
export const canRedo = ref(false)

const HISTORY_STORE_KEY = 'carbon-layout-designer:history:v1'
try {
  for (const [id, h] of Object.entries(readJson<Record<string, LayoutHistory>>(HISTORY_STORE_KEY, sessionStorage) ?? {})) {
    if (Array.isArray(h?.past) && Array.isArray(h?.future)) histories.set(id, { past: h.past, future: h.future, current: typeof h.current === 'string' ? h.current : null })
  }
} catch {
  // Not readable, so this tab starts without steps to undo.
}
window.addEventListener('pagehide', persistHistoriesNow)

let persistTimer: ReturnType<typeof setTimeout> | null = null

function persistHistoriesNow() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  try {
    window.sessionStorage.setItem(HISTORY_STORE_KEY, JSON.stringify(Object.fromEntries(histories)))
  } catch {
    // No room. The steps still work, they just don't survive a reload.
  }
}

/** Commits fire per edit; write once after the burst settles (pagehide flushes the tail). */
function schedulePersistHistories() {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(persistHistoriesNow, 400)
}

/** The active layout's history, created on demand; null in the no-layout (empty) state. */
function activeHistory(): LayoutHistory | null {
  const id = currentLayoutId.value
  if (!id) return null
  let h = histories.get(id)
  if (!h) {
    h = { past: [], future: [], current: null }
    histories.set(id, h)
  }
  return h
}

function applySnapshot(s: string) {
  // Snapshots only ever come from snapshot() above directly or via this tab's persisted stacks
  // (same serializer, versioned key) so the shape is exact.
  const kept = selectedIds.value
  applyData(JSON.parse(s))
  selectedIds.value = kept.filter((id) => elements.value.some((e) => e.id === id))
}

function updateHistoryFlags() {
  const h = currentLayoutId.value ? (histories.get(currentLayoutId.value) ?? null) : null
  canUndo.value = !!h && h.past.length > 0
  canRedo.value = !!h && h.future.length > 0
  historySteps.value = h?.past.length ?? 0
  // The KB readout covers ALL kept stacks (with per-layout history, several can be alive at once).
  let bytes = 0
  for (const hist of histories.values()) {
    bytes += hist.current?.length ?? 0
    for (const s of hist.past) bytes += s.length
    for (const s of hist.future) bytes += s.length
  }
  historyBytes.value = bytes
  // every stack mutation funnels through here keep the persisted copy in step
  schedulePersistHistories()
}

/** Drop a stack's oldest undo steps until it fits the user's KB budget . */
function trimHistory(h: LayoutHistory) {
  const cap = Math.max(1, historyLimitKb.value) * 1024
  let bytes = (h.current?.length ?? 0) + h.future.reduce((a, s) => a + s.length, 0) + h.past.reduce((a, s) => a + s.length, 0)
  while (h.past.length > 1 && bytes > cap) bytes -= h.past.shift()!.length
}

let isHeld = false

/** Makes everything until `releaseHistory` one step, for drags that take a while. */
export function holdHistory() {
  commitHistory()
  isHeld = true
}

export function releaseHistory() {
  isHeld = false
  commitHistory()
}

export function commitHistory() {
  if (isHeld) return
  const h = activeHistory()
  if (!h) return
  const snap = snapshot()
  if (h.current === null) {
    h.current = snap
    updateHistoryFlags()
    return
  }
  if (snap === h.current) return // no change (also covers post-undo/redo state)
  h.past.push(h.current)
  h.current = snap
  h.future = []
  trimHistory(h)
  updateHistoryFlags()
}

export function resetHistory() {
  // Runs after a layout becomes active (switch/new/close/delete). With "keep per-layout history" on,
  // every layout's own stack survives switching coming back resumes exactly where that layout's
  // undo left off. Off = switching away forgets all history (the pre-per-layout behavior, minus the
  // cross-layout walking).
  if (!preserveHistory.value) histories.clear()
  // Record the just-loaded state on the ACTIVE layout's stack. Normally it equals the stack's last
  // committed state (a no-op); if the layout changed while inactive (restore, import) it lands as a
  // regular undoable step.
  commitHistory()
  updateHistoryFlags()
}

/** Drop all undo/redo stacks but keep the current state (Settings -> Clear history). */
export function clearHistory() {
  histories.clear()
  const h = activeHistory()
  if (h) h.current = snapshot()
  updateHistoryFlags()
}

export function undo() {
  if (isHeld) return
  commitHistory() // an edit from a moment ago is a step too
  const h = activeHistory()
  if (!h || !h.past.length) return
  h.future.push(h.current!)
  h.current = h.past.pop()!
  applySnapshot(h.current)
  updateHistoryFlags()
}

export function redo() {
  if (isHeld) return
  commitHistory()
  const h = activeHistory()
  if (!h || !h.future.length) return
  h.past.push(h.current!)
  h.current = h.future.pop()!
  applySnapshot(h.current)
  updateHistoryFlags()
}

export function forgetHistory(id: string) {
  histories.delete(id)
  schedulePersistHistories()
}
