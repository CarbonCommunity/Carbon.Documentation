import { formatTime } from './elements/countdown'
import { applyItemBindings, resolveText, type DataSource, type DesignerElement, type TextFont } from './types'

// Rows and columns that the game lines up itself, and elements that take the size of what is in them.
// The same math as Unity's HorizontalOrVerticalLayoutGroup, ContentSizeFitter and LayoutElement.

/** Pixels in the parent, counted from its top left corner. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface PlacementContext {
  sources: DataSource[]
  childrenOf: (parentId: string | null) => readonly DesignerElement[]
  /** The size of a text. Without a width it stays on its own lines. */
  measure: (text: string, style: { font?: TextFont; fontSize: number }, width?: number) => { w: number; h: number }
}

type Row = Record<string, string>
type Axis = 'x' | 'y'

/** Unity's three sizes: the least it takes, what it would like, and its share of what is left. */
interface Wish {
  min: number
  preferred: number
  flexible: number
}

/** What a text says on the canvas. `row` holds the values of one list entry. */
export function shownText(element: DesignerElement, sources: DataSource[], row?: Row): string {
  const el = row ? applyItemBindings(element, row) : element
  if (el.type === 'text') return resolveText(el, sources)
  if (el.type === 'countdown') return el.props.text.replaceAll('%TIME_LEFT%', formatTime(el.props.startTime, el.props.format))
  return el.type === 'input' ? el.props.text : ''
}

/** Whether the game knows how large it would like to be. Everything else is sent with the size it was drawn in. */
export const hasOwnWish = (el: DesignerElement) => el.type === 'text' || el.type === 'countdown' || !!el.modifiers?.stack

/** Whether the row or column it is in places it. */
export const isStacked = (el: DesignerElement, parent: DesignerElement | undefined) => !!parent?.modifiers?.stack && !el.modifiers?.item?.ignore

/** The game only looks at the offsets here, so a stretched element counts as the difference between them. */
const drawnSize = (el: DesignerElement, axis: Axis) => el.offsetMax[axis] - el.offsetMin[axis]

export function boxOf(el: Pick<DesignerElement, 'anchorMin' | 'anchorMax' | 'offsetMin' | 'offsetMax'>, parentW: number, parentH: number): Box {
  const left = el.anchorMin.x * parentW + el.offsetMin.x
  const right = el.anchorMax.x * parentW + el.offsetMax.x
  const bottom = el.anchorMin.y * parentH + el.offsetMin.y
  const top = el.anchorMax.y * parentH + el.offsetMax.y
  return { x: left, y: parentH - top, w: right - left, h: top - bottom }
}

/** Its box when no row or column places it. An element that takes the size of its content grows from its middle. */
export function ownBox(el: DesignerElement, parentW: number, parentH: number, ctx: PlacementContext, row?: Row): Box {
  const box = boxOf(el, parentW, parentH)
  const fit = el.modifiers?.fit
  if (!fit || !hasOwnWish(el)) return box
  const w = fit.width ? contentSize(el, 'x', box.w, ctx, row) : box.w
  const h = fit.height ? contentSize(el, 'y', w, ctx, row) : box.h
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

/** Where a row or column puts what is in it. Null when the element is neither. */
export function placeChildren(el: DesignerElement, size: Pick<Box, 'w' | 'h'>, ctx: PlacementContext, row?: Row): Map<string, Box> | null {
  if (!el.modifiers?.stack) return null
  const xs = placeAlong(el, 'x', size.w, new Map(), ctx, row)
  const widths = new Map([...xs].map(([id, x]) => [id, x.size]))
  const ys = placeAlong(el, 'y', size.h, widths, ctx, row)
  return new Map([...xs].map(([id, x]) => [id, { x: x.at, w: x.size, y: ys.get(id)!.at, h: ys.get(id)!.size }]))
}

/** Hidden elements leave no gap. */
const itemsOf = (el: DesignerElement, ctx: PlacementContext) => ctx.childrenOf(el.id).filter((x) => !x.modifiers?.hidden && !x.modifiers?.item?.ignore)

function wishOf(el: DesignerElement, axis: Axis, width: number, ctx: PlacementContext, row?: Row): Wish {
  const drawn = drawnSize(el, axis)
  let wish: Wish = { min: 0, preferred: drawn, flexible: 0 }
  if (el.modifiers?.stack) wish = totalOf(el, axis, width, ctx, row)
  else if (hasOwnWish(el)) {
    const { w, h } = ctx.measure(shownText(el, ctx.sources, row), el.props as { font?: TextFont; fontSize: number }, axis === 'x' ? undefined : width)
    wish.preferred = axis === 'x' ? w : h
  }
  // What is set for the item counts instead of what it would say about itself.
  const item = el.modifiers?.item
  if (item) {
    const isX = axis === 'x'
    if (isX ? item.fixedWidth : item.fixedHeight) wish.preferred = drawn
    wish.min = (isX ? item.minWidth : item.minHeight) ?? 0
    wish.flexible = (isX ? item.growWidth : item.growHeight) ?? 0
  }
  return { ...wish, preferred: Math.max(wish.min, wish.preferred) }
}

const contentSize = (el: DesignerElement, axis: Axis, width: number, ctx: PlacementContext, row?: Row) => wishOf(el, axis, width, ctx, row).preferred

/** The size an element has when its row or column leaves it alone. */
function keptSize(el: DesignerElement, axis: Axis, width: number, ctx: PlacementContext, row?: Row): number {
  const fit = el.modifiers?.fit
  return (axis === 'x' ? fit?.width : fit?.height) ? contentSize(el, axis, width, ctx, row) : drawnSize(el, axis)
}

function itemWish(parent: DesignerElement, el: DesignerElement, axis: Axis, width: number, ctx: PlacementContext, row?: Row): Wish {
  const mode = parent.modifiers!.stack![axis === 'x' ? 'widths' : 'heights']
  const { isSized, isSpread } = SIZING[mode]
  const kept = isSized ? 0 : keptSize(el, axis, width, ctx, row)
  const wish = isSized ? wishOf(el, axis, width, ctx, row) : { min: kept, preferred: kept, flexible: 0 }
  return isSpread ? { ...wish, flexible: Math.max(wish.flexible, 1) } : wish
}

/** Unity's childControl and childForceExpand. */
export const SIZING = {
  keep: { isSized: false, isSpread: false },
  spread: { isSized: false, isSpread: true },
  content: { isSized: true, isSpread: false },
  fill: { isSized: true, isSpread: true },
} as const

const isAlong = (el: DesignerElement, axis: Axis) => (el.modifiers!.stack!.direction === 'horizontal') === (axis === 'x')

/** What a row or column would like for itself. `width` is its own, because the height of texts depends on it. */
function totalOf(el: DesignerElement, axis: Axis, width: number, ctx: PlacementContext, row?: Row): Wish {
  const { gap, padding } = el.modifiers!.stack!
  const widths = axis === 'y' ? placeAlong(el, 'x', width, new Map(), ctx, row) : null
  const wishes = itemsOf(el, ctx).map((x) => itemWish(el, x, axis, widths?.get(x.id)?.size ?? 0, ctx, row))
  const edges = 2 * padding
  const gaps = Math.max(0, wishes.length - 1) * gap
  const total = (key: keyof Wish) => (isAlong(el, axis) ? wishes.reduce((sum, x) => sum + x[key], 0) : Math.max(0, ...wishes.map((x) => x[key])))
  const extra = edges + (isAlong(el, axis) ? gaps : 0)
  const min = total('min') + extra
  return { min, preferred: Math.max(min, total('preferred') + extra), flexible: total('flexible') }
}

function placeAlong(el: DesignerElement, axis: Axis, size: number, widths: Map<string, number>, ctx: PlacementContext, row?: Row): Map<string, { at: number; size: number }> {
  const stack = el.modifiers!.stack!
  const { isSized } = SIZING[axis === 'x' ? stack.widths : stack.heights]
  const align = axis === 'x' ? (stack.align.endsWith('Left') ? 0 : stack.align.endsWith('Right') ? 1 : 0.5) : stack.align.startsWith('Upper') ? 0 : stack.align.startsWith('Lower') ? 1 : 0.5
  const out = new Map<string, { at: number; size: number }>()
  const items = itemsOf(el, ctx).map((x) => ({ el: x, wish: itemWish(el, x, axis, widths.get(x.id) ?? 0, ctx, row) }))

  const put = (item: (typeof items)[number], at: number, room: number) => {
    if (isSized) return out.set(item.el.id, { at, size: room })
    const kept = item.wish.min
    out.set(item.el.id, { at: at + (room - kept) * align, size: kept })
  }

  if (!isAlong(el, axis)) {
    for (const item of items) {
      const { min, preferred, flexible } = item.wish
      const inner = size - 2 * stack.padding
      const room = inner < min ? min : Math.min(inner, flexible > 0 ? size : preferred)
      put(item, stack.padding + (inner - room) * align, room)
    }
    return out
  }

  const sum = (key: keyof Wish) => items.reduce((total, x) => total + x.wish[key], 0)
  const extra = 2 * stack.padding + Math.max(0, items.length - 1) * stack.gap
  const min = sum('min') + extra
  const preferred = Math.max(min, sum('preferred') + extra)
  const flexible = sum('flexible')
  const left = size - preferred
  const share = left > 0 && flexible > 0 ? left / flexible : 0
  const towards = min === preferred ? 0 : Math.min(1, Math.max(0, (size - min) / (preferred - min)))
  let at = stack.padding + (left > 0 && flexible === 0 ? left * align : 0)
  for (const item of items) {
    const room = item.wish.min + (item.wish.preferred - item.wish.min) * towards + item.wish.flexible * share
    put(item, at, room)
    at += room + stack.gap
  }
  return out
}
