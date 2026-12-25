import { computed, reactive, ref } from 'vue'
import { rootRect } from '../model/geometry'
import { getDefinition } from '../model/elements/registry'
import { copy, defaultCanvas, type LayoutData } from '../model/layout'
import { rowsOf } from '../model/paint'
import { isStacked, ownBox, placeChildren, type Box, type PlacementContext } from '../model/stack'
import type { CanvasConfig, ColorRGBA, DataSource, DesignerElement, ElementType, Provider, Rect } from '../model/types'
import { measureText } from './measure'
import { stored } from './storage'

// The layout on screen, and everything that can be read from it.

/** The layout that is open. Null shows the start screen. */
export const currentLayoutId = ref<string | null>(null)

export const elements = ref<DesignerElement[]>([])

/** Static data sources (shared strings / template lists) — see types.ts. Bound elements resolve through these. */
export const dataSources = ref<DataSource[]>([])

export const selectedIds = ref<string[]>([])

export const canvas = reactive<CanvasConfig>(defaultCanvas())

/** Target framework for the generated code (see codegen.ts). */
export const provider = stored<Provider>('carbon-layout-designer:settings:provider', 'carbon')

/** Snap grid in reference px — drag/resize land on multiples, keeping pixel values clean. */
export const gridSize = ref(8)

/** Keep elements inside their parent (and root panels inside the canvas) while editing. */
export const constrain = ref(true)

// Active alignment guides (global CUI coords), shown while dragging.
export const guides = reactive<{
  v: { x: number; y0: number; y1: number } | null
  h: { y: number; x0: number; x1: number } | null
}>({ v: null, h: null })

export function setGuides(v: typeof guides.v, h: typeof guides.h) {
  guides.v = v
  guides.h = h
}

export function clearGuides() {
  guides.v = null
  guides.h = null
}

// Right-click context menu state (shared by the canvas and the element tree).
// `under` = the z-stack of element ids at the click point (top → bottom), so the menu can offer a
// "Select under" list to reach a box occluded by a full-bleed sibling.
export const contextMenu = reactive<{ open: boolean; x: number; y: number; targetId: string | null; under: string[] }>({ open: false, x: 0, y: 0, targetId: null, under: [] })

export function openContextMenu(id: string | null, x: number, y: number, under: string[] = []) {
  if (id && !selectedIds.value.includes(id)) selectedIds.value = [id]
  contextMenu.open = true
  contextMenu.x = x
  contextMenu.y = y
  contextMenu.targetId = id
  contextMenu.under = under
}

export function closeContextMenu() {
  contextMenu.open = false
  contextMenu.targetId = null
}

export const byId = computed<Map<string, DesignerElement>>(() => {
  const m = new Map<string, DesignerElement>()
  for (const el of elements.value) m.set(el.id, el)
  return m
})

const childMap = computed(() => {
  const m = new Map<string | null, DesignerElement[]>()
  for (const el of elements.value) {
    const siblings = m.get(el.parentId)
    if (siblings) siblings.push(el)
    else m.set(el.parentId, [el])
  }
  return m
})

/** In drawing order: the last one is on top. */
export function childrenOf(parentId: string | null): readonly DesignerElement[] {
  return childMap.value.get(parentId) ?? []
}

export const rootElements = computed(() => childrenOf(null))

/** Single selected id (only when exactly one is selected — drives the inspector). */
export const selectedId = computed<string | null>(() => (selectedIds.value.length === 1 ? selectedIds.value[0] : null))

export const selected = computed<DesignerElement | null>(() => (selectedId.value ? byId.value.get(selectedId.value) ?? null : null))

export function isSelected(id: string): boolean {
  return selectedIds.value.includes(id)
}

const placement: PlacementContext = {
  get sources() {
    return dataSources.value
  },
  childrenOf,
  measure: measureText,
}

/** `box` is where the element is in its parent, `rect` where it is on the screen. */
const resolved = computed(() => {
  const map = new Map<string, { box: Box; rect: Rect }>()
  const walk = (parent: DesignerElement | null, around: Rect, row?: Record<string, string>) => {
    const placed = parent && placeChildren(parent, around, placement, row)
    for (const el of childrenOf(parent?.id ?? null)) {
      const box = placed?.get(el.id) ?? ownBox(el, around.w, around.h, placement, row)
      const rect = { x: around.x + box.x, y: around.y + around.h - box.y - box.h, w: box.w, h: box.h }
      map.set(el.id, { box, rect })
      // Inside a repeated template the real elements show the first row.
      walk(el, rect, rowsOf(el, dataSources.value)?.[0] ?? row)
    }
  }
  walk(null, rootRect(canvas))
  return map
})

export function rectOf(id: string): Rect | undefined {
  return resolved.value.get(id)?.rect
}

export function boxInParent(id: string): Box | undefined {
  return resolved.value.get(id)?.box
}

/** Whether a row or column of the game places it. */
export const isInStack = (el: DesignerElement) => isStacked(el, el.parentId ? byId.value.get(el.parentId) : undefined)

export function descendantIds(id: string): string[] {
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    for (const child of childrenOf(cur)) {
      out.push(child.id)
      stack.push(child.id)
    }
  }
  return out
}

export function isAncestor(maybeAncestor: string, id: string): boolean {
  let cur = byId.value.get(id)?.parentId ?? null
  while (cur) {
    if (cur === maybeAncestor) return true
    cur = byId.value.get(cur)?.parentId ?? null
  }
  return false
}

export function select(id: string | null, additive = false) {
  if (id === null) {
    selectedIds.value = []
    return
  }
  if (additive) {
    selectedIds.value = selectedIds.value.includes(id) ? selectedIds.value.filter((x) => x !== id) : [...selectedIds.value, id]
  } else {
    selectedIds.value = [id]
  }
}

// ---------- Ids ----------

let lastElement = 0
let lastSource = 0

export const nextId = () => ({ id: `el-${lastElement + 1}`, n: ++lastElement })
export const nextSourceId = () => `ds-${++lastSource}`

/** Goes on counting after the highest id in use. Old layouts have `panel-N` ids, which count too. */
export function reindexIds() {
  const highest = (ids: string[]) => ids.reduce((max, id) => Math.max(max, Number(/-(\d+)$/.exec(id)?.[1] ?? 0)), 0)
  lastElement = highest(elements.value.map((x) => x.id))
  lastSource = highest(dataSources.value.map((x) => x.id))
}

const COLORS: ColorRGBA[] = [
  { r: 0.99, g: 0.35, b: 0.23, a: 0.85 },
  { r: 0.2, g: 0.55, b: 0.85, a: 0.85 },
  { r: 0.25, g: 0.7, b: 0.45, a: 0.85 },
  { r: 0.7, g: 0.45, b: 0.85, a: 0.85 },
]

/** A new element with the defaults of its type. The caller adds it to the layout. */
export function createByType(type: ElementType, parentId: string | null): DesignerElement {
  const { id, n } = nextId()
  const index = elements.value.length
  return getDefinition(type).create({ id, n, parentId, index, color: COLORS[index % COLORS.length] })
}

// ---------- The whole document ----------

export const snapshot = () => JSON.stringify({ elements: elements.value, dataSources: dataSources.value, canvas })

export function applyData(data: LayoutData) {
  elements.value = copy(data.elements ?? [])
  dataSources.value = copy(data.dataSources ?? [])
  Object.assign(canvas, defaultCanvas(), data.canvas)
  reindexIds()
  selectedIds.value = []
}
