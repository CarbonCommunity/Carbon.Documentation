import { ref } from 'vue'
import { addPane, closePane, defaultDockTree, dockMove, isCompleteTree, leavesOf, locate, PANE_TITLES, type DockNode, type DockSide, type PaneId, type SplitNode, type TabsNode } from './dockTree'
import { trackPointer } from './browser'
import { stopSharing } from './screenShare'
import { readJson, stored, writeJson } from './storage'

// Where the panes are. A pane that isn't in the tree is hidden.

const KEY = 'carbon-layout-designer:workspace:dockTree'

function load(): DockNode {
  try {
    const saved = readJson<DockNode>(KEY)
    if (saved && isCompleteTree(saved)) return saved
  } catch {
    // Not a tree this can read.
  }
  return defaultDockTree()
}

export const tree = ref<DockNode>(load())

/** Where each hidden pane was, so it comes back in the same place. */
const hiddenSpots = stored<Partial<Record<PaneId, { target: PaneId; side: DockSide }>>>('carbon-layout-designer:workspace:hiddenSpots', {})

const HOME: Record<Exclude<PaneId, 'canvas'>, { target: PaneId; side: DockSide }> = {
  elements: { target: 'canvas', side: 'left' },
  project: { target: 'elements', side: 'center' },
  dataSources: { target: 'elements', side: 'bottom' },
  inspector: { target: 'canvas', side: 'right' },
  code: { target: 'canvas', side: 'bottom' },
  debug: { target: 'code', side: 'center' },
  screenShare: { target: 'canvas', side: 'right' },
}

export type HideablePane = keyof typeof HOME
export const HIDEABLE = Object.keys(HOME) as HideablePane[]
export const titleOf = (pane: PaneId) => PANE_TITLES[pane]

export function saveTree() {
  try {
    writeJson(KEY, tree.value)
  } catch {
    // The panes go back to their old places after a reload. Nothing else is lost.
  }
}

function setTree(next: DockNode) {
  if (next === tree.value) return
  tree.value = next
  saveTree()
}

export const isShown = (pane: PaneId) => leavesOf(tree.value).includes(pane)

export function hidePane(pane: HideablePane) {
  const spot = locate(tree.value, pane)
  if (spot) hiddenSpots.value[pane] = spot
  if (pane === 'screenShare') stopSharing()
  setTree(closePane(tree.value, pane))
}

export function showPane(pane: HideablePane) {
  const spots = [hiddenSpots.value[pane], HOME[pane], { target: 'canvas' as const, side: HOME[pane].side === 'center' ? ('left' as const) : HOME[pane].side }]
  const spot = spots.find((x) => x && isShown(x.target))!
  if (!isShown(pane)) setTree(addPane(tree.value, pane, spot.target, spot.side))
  else focusPane(tree.value, pane)
  delete hiddenSpots.value[pane]
}

/** Puts the pane's tab in front, if it shares its place, and opens it if it was folded away. */
function focusPane(node: DockNode, pane: PaneId): boolean {
  if (node.type === 'leaf') return node.pane === pane
  const index = node.children.findIndex((child) => focusPane(child, pane))
  if (index < 0) return false
  if (node.type === 'tabs') node.active = index
  node.collapsed = false
  node.children[index].collapsed = false
  saveTree()
  return true
}

export const togglePane = (pane: HideablePane) => (isShown(pane) ? hidePane(pane) : showPane(pane))

function movePane(pane: PaneId, target: PaneId, side: DockSide) {
  setTree(dockMove(tree.value, pane, target, side))
}

/** Saved when the divider is let go. */
export function setSizes(node: SplitNode, sizes: number[]) {
  node.sizes = sizes
}

export function setActiveTab(node: TabsNode, index: number) {
  node.active = index
  saveTree()
}

export function setCollapsed(node: DockNode, value: boolean) {
  node.collapsed = value
  saveTree()
}

export function resetWorkspace() {
  hiddenSpots.value = {}
  setTree(defaultDockTree())
}

// ---------- Moving panes ----------

export const dragging = ref<PaneId | null>(null)
export const dropSpot = ref<{ pane: PaneId; side: DockSide } | null>(null)
export const dragPointer = ref({ x: 0, y: 0 })

/** Below this it was a click. */
const DRAG_AFTER = 5

export function startPaneDrag(pane: PaneId, e: PointerEvent) {
  if (e.button !== 0 || pane === 'canvas') return
  const from = { x: e.clientX, y: e.clientY }

  trackPointer(
    (e) => {
      dragPointer.value = { x: e.clientX, y: e.clientY }
      if (dragging.value || Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_AFTER) return
      dragging.value = pane
      document.body.style.userSelect = 'none'
    },
    () => {
      const spot = dropSpot.value
      if (dragging.value && spot && spot.pane !== pane) movePane(pane, spot.pane, spot.side)
      dragging.value = null
      dropSpot.value = null
      document.body.style.userSelect = ''
    }
  )
}
