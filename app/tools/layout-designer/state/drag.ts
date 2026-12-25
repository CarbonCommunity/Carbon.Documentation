import { onUnmounted, ref } from 'vue'
import { definitionOf } from '../model/elements/registry'
import { applyResize, clampPatchToParent, offsetsForRect, resizeEdgeMask, rootRect, round, snapAndAlignMove, snapResizePatch, type OffsetPatch, type ResizeEdge } from '../model/geometry'
import { hasOwnWish, SIZING } from '../model/stack'
import type { DesignerElement, Rect, Vec2 } from '../model/types'
import { trackPointer } from './browser'
import { byId, canvas, childrenOf, clearGuides, constrain, gridSize, isInStack, rectOf, select, selectedIds, setGuides } from './document'
import { holdHistory, releaseHistory } from './history'
import { groupMembersOf, layoutOf, surfaceOf, update } from './edit'

// Moving and resizing on the canvas.

interface Member {
  id: string
  before: DesignerElement
  parent: Rect
}

type Drag =
  /** The parent container places this element, so moving only explains that. */
  | { mode: 'blocked'; startX: number; startY: number }
  /** `alignX` and `alignY` are the edges and centers of the neighbors, relative to the parent. */
  | { mode: 'move'; startX: number; startY: number; subject: Member; others: Member[]; alignX: number[]; alignY: number[] }
  | { mode: 'resize'; startX: number; startY: number; subject: Member; edge: ResizeEdge }

/** Screen pixels within which an edge jumps to a neighbor's edge. */
const ALIGN_WITHIN = 6

const parentRect = (el: DesignerElement): Rect => (el.parentId && rectOf(el.parentId)) || rootRect(canvas)

function member(el: DesignerElement): Member {
  const before = {
    ...el,
    anchorMin: { ...el.anchorMin },
    anchorMax: { ...el.anchorMax },
    offsetMin: { ...el.offsetMin },
    offsetMax: { ...el.offsetMax },
    props: definitionOf(el).cloneProps(el),
  } as DesignerElement
  // What the game places or sizes starts from where it is, not from where it was drawn.
  const parent = parentRect(el)
  const rect = rectOf(el.id)
  if (isInStack(el)) Object.assign(before, { anchorMin: { x: 0, y: 1 }, anchorMax: { x: 0, y: 1 } })
  if (rect && (isInStack(el) || el.modifiers?.fit)) Object.assign(before, offsetsForRect(before, parent, rect))
  return { id: el.id, before, parent }
}

/** A size set by hand counts from then on, instead of the size of the content. */
function keepSize(id: string, edge: ResizeEdge, isBoth: boolean) {
  const el = byId.value.get(id)
  if (!el) return
  const width = /[ew]/.test(edge) || (isBoth && edge.length === 2)
  const height = /[ns]/.test(edge) || (isBoth && edge.length === 2)
  const { fit, item } = el.modifiers ?? {}
  if (fit && ((width && fit.width) || (height && fit.height))) {
    const next = { ...(fit.width && !width ? { width: true } : {}), ...(fit.height && !height ? { height: true } : {}) }
    update(id, { modifiers: { fit: Object.keys(next).length ? next : null } })
  }
  const stack = isInStack(el) && hasOwnWish(el) ? byId.value.get(el.parentId!)?.modifiers?.stack : undefined
  const fixed = { ...(width && stack && SIZING[stack.widths].isSized ? { fixedWidth: true } : {}), ...(height && stack && SIZING[stack.heights].isSized ? { fixedHeight: true } : {}) }
  if (Object.keys(fixed).length) update(id, { modifiers: { item: { ...item, ...fixed } } })
}

const turnOf = (el: DesignerElement | undefined) => el?.modifiers?.rotation ?? 0

/** The same vector on axes that are turned by so many degrees. Both have Y going up. */
function onTurnedAxes({ x, y }: Vec2, degrees: number): Vec2 {
  const angle = (degrees * Math.PI) / 180
  return { x: x * Math.cos(angle) + y * Math.sin(angle), y: y * Math.cos(angle) - x * Math.sin(angle) }
}

/** A box turns around its center, so the center has to move along the turned axes to keep the opposite edge in place. */
function keepOppositeEdge(before: DesignerElement, patch: OffsetPatch, degrees: number): OffsetPatch {
  const shift = {
    x: (patch.offsetMin.x + patch.offsetMax.x - before.offsetMin.x - before.offsetMax.x) / 2,
    y: (patch.offsetMin.y + patch.offsetMax.y - before.offsetMin.y - before.offsetMax.y) / 2,
  }
  const turned = onTurnedAxes(shift, -degrees)
  const move = (p: Vec2) => ({ x: round(p.x + turned.x - shift.x), y: round(p.y + turned.y - shift.y) })
  return { offsetMin: move(patch.offsetMin), offsetMax: move(patch.offsetMax) }
}

/** Every element under a point, the top one first. */
export function elementsUnder(x: number, y: number): string[] {
  const ids = document.elementsFromPoint(x, y).map((node) => (node instanceof HTMLElement ? node.dataset.elementId : undefined))
  return [...new Set(ids.filter((id): id is string => !!id))]
}

export function useElementDrag(element: () => DesignerElement, scale: () => number) {
  const isBlocked = ref(false)
  let drag: Drag | null = null
  let stop: (() => void) | null = null

  function begin(next: Drag) {
    holdHistory()
    drag = next
    stop = trackPointer(move, end)
  }

  /** With `isExact` it moves this element, also when clicks on it go to its parent. */
  function startMove(e: PointerEvent, isExact = false) {
    if (e.button !== 0) return
    e.stopPropagation()

    // Alt goes one deeper with every click, to reach what is covered.
    if (e.altKey) {
      const stack = elementsUnder(e.clientX, e.clientY)
      const at = selectedIds.value.length === 1 ? stack.indexOf(selectedIds.value[0]) : -1
      if (stack.length) select(stack[(at + 1) % stack.length])
      return
    }

    const id = isExact ? element().id : surfaceOf(element().id)
    const members = groupMembersOf(id)
    const isWhole = members.every((x) => selectedIds.value.includes(x))
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      selectedIds.value = isWhole ? selectedIds.value.filter((x) => !members.includes(x)) : [...new Set([...selectedIds.value, ...members])]
      return
    }
    if (!isWhole) selectedIds.value = members

    const subject = byId.value.get(id) ?? element()
    if ((subject.parentId && layoutOf(subject.parentId)) || isInStack(subject)) return begin({ mode: 'blocked', startX: e.clientX, startY: e.clientY })

    const parent = parentRect(subject)
    const alignX: number[] = []
    const alignY: number[] = []
    for (const sibling of childrenOf(subject.parentId)) {
      const rect = rectOf(sibling.id)
      if (sibling.id === subject.id || !rect) continue
      const x = rect.x - parent.x
      const y = rect.y - parent.y
      alignX.push(x, x + rect.w / 2, x + rect.w)
      alignY.push(y, y + rect.h / 2, y + rect.h)
    }
    const others = selectedIds.value.filter((x) => x !== subject.id && !isInStack(byId.value.get(x)!)).flatMap((x) => byId.value.get(x) ?? [])
    begin({ mode: 'move', startX: e.clientX, startY: e.clientY, subject: member(subject), others: others.map(member), alignX, alignY })
  }

  function startResize(e: PointerEvent, edge: ResizeEdge) {
    if (e.button !== 0) return
    e.stopPropagation()
    select(element().id)
    begin({ mode: 'resize', startX: e.clientX, startY: e.clientY, subject: member(element()), edge })
  }

  function move(e: PointerEvent) {
    if (!drag) return
    if (drag.mode === 'blocked') {
      if (Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > ALIGN_WITHIN) isBlocked.value = true
      return
    }
    const { before, parent } = drag.subject
    const parentTurn = turnOf(before.parentId ? byId.value.get(before.parentId) : undefined)
    const ownTurn = turnOf(before)
    const pulled = { x: (e.clientX - drag.startX) / scale(), y: -(e.clientY - drag.startY) / scale() }
    const { x: dx, y: dy } = onTurnedAxes(pulled, drag.mode === 'resize' ? ownTurn : parentTurn)

    if (drag.mode === 'resize') {
      // Only the edges being pulled go to the grid. Alt pulls the opposite edge too.
      keepSize(before.id, drag.edge, e.altKey)
      let patch = snapResizePatch(applyResize(before, parent.w, parent.h, drag.edge, dx, dy, e.altKey), gridSize.value, resizeEdgeMask(drag.edge, e.altKey))
      if (constrain.value && !e.altKey) patch = clampPatchToParent(before, patch, parent.w, parent.h, false)
      const { anchorMin, anchorMax } = before
      update(before.id, { anchorMin, anchorMax, ...patch, ...(ownTurn === parentTurn ? {} : keepOppositeEdge(before, patch, ownTurn - parentTurn)) })
      return
    }

    const snapped = snapAndAlignMove(before, dx, dy, parent.w, parent.h, gridSize.value, ALIGN_WITHIN / scale(), drag.alignX, drag.alignY)
    let patch: OffsetPatch = { offsetMin: snapped.offsetMin, offsetMax: snapped.offsetMax }
    if (constrain.value) patch = clampPatchToParent(before, patch, parent.w, parent.h, true)
    // The lines are drawn straight, which would be wrong inside something that is turned.
    setGuides(
      snapped.guideX === null || parentTurn ? null : { x: parent.x + snapped.guideX, y0: parent.y, y1: parent.y + parent.h },
      snapped.guideY === null || parentTurn ? null : { y: parent.y + snapped.guideY, x0: parent.x, x1: parent.x + parent.w }
    )
    const movedX = patch.offsetMin.x - before.offsetMin.x
    const movedY = patch.offsetMin.y - before.offsetMin.y
    for (const other of drag.others) {
      const { offsetMin, offsetMax } = other.before
      const moved: OffsetPatch = { offsetMin: { x: offsetMin.x + movedX, y: offsetMin.y + movedY }, offsetMax: { x: offsetMax.x + movedX, y: offsetMax.y + movedY } }
      update(other.id, constrain.value ? clampPatchToParent(other.before, moved, other.parent.w, other.parent.h, true) : moved)
    }
    update(before.id, patch)
  }

  function end() {
    // The size of one item in a container is the size of all of them.
    const { parentId, id } = element()
    const layout = layoutOf(parentId)
    const rect = rectOf(id)
    if (drag?.mode === 'resize' && layout && rect) update(parentId!, { props: { layout: { ...layout, itemWidth: Math.max(1, Math.round(rect.w)), itemHeight: Math.max(1, Math.round(rect.h)) } } })
    clearGuides()
    isBlocked.value = false
    drag = null
    stop = null
    releaseHistory()
  }

  onUnmounted(() => stop?.())

  return { isBlocked, startMove, startResize }
}
