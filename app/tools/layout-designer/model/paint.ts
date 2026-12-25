import { DEFAULT_BAR_SIZE, layoutSlot } from './elements/container'
import { clamp01, cssColor, rootRect } from './geometry'
import type { LayoutData } from './layout'
import { ownBox, placeChildren, shownText, type Box, type PlacementContext } from './stack'
import { applyItemBindings, BLUR_MATERIAL, fontDef, takesMaterial, type ColorRGBA, type DataSource, type DesignerElement, type Rect, type TextAlign } from './types'

// How an element looks on this page. Used by the canvas, the repeated rows and the small previews.

export interface ImagePaint {
  url: string
  /** The game fits item icons into the box and stretches everything else. */
  isIcon: boolean
  /** Null for white, which changes nothing. */
  tint: string | null
  alpha: number
}

export interface Paint {
  color: string | null
  image: ImagePaint | null
  /** Stands in for an image only the game has. */
  placeholder: string | null
  text: string | null
  textStyle: Record<string, string> | null
  /** In reference pixels. */
  fontSize: number
  border: { width: number; color: string } | null
  /** Blurs what is behind it. */
  isBlurred: boolean
  /** Draws lines that don’t fit below the box. */
  overflows: boolean
}

export interface PaintContext extends PlacementContext {
  /** Undefined while the item list is loading and for ids that don't exist. */
  itemIcon: (id: number) => { /** Null without the game's files. */ url: string | null; name: string } | undefined
  byId: (id: string) => DesignerElement | undefined
}

/**
 * The game multiplies the texture with the color, per channel. An SVG color matrix does the same,
 * also for half transparent pixels.
 */
function tint({ r, g, b }: ColorRGBA): string | null {
  const [red, green, blue] = [r, g, b].map(clamp01)
  return red === 1 && green === 1 && blue === 1 ? null : `${red} 0 0 0 0  0 ${green} 0 0 0  0 0 ${blue} 0 0  0 0 0 1 0`
}

const FLEX: Record<string, string> = { Upper: 'flex-start', Lower: 'flex-end', Middle: 'center', Left: 'flex-start', Right: 'flex-end', Center: 'center' }

function placeText(align: TextAlign): Record<string, string> {
  const [, vertical, horizontal] = /^(Upper|Middle|Lower)(Left|Center|Right)$/.exec(align) ?? ['', 'Middle', 'Center']
  return { alignItems: FLEX[vertical], justifyContent: FLEX[horizontal], textAlign: horizontal.toLowerCase() }
}

export const hasText = (el: DesignerElement) => el.type === 'text' || el.type === 'input' || el.type === 'countdown'

const nothing: Paint = { color: null, image: null, placeholder: null, text: null, textStyle: null, fontSize: 0, border: null, isBlurred: false, overflows: false }

/** What the game puts over a button that can’t be clicked. */
const DISABLED: ColorRGBA = { r: 0.78, g: 0.78, b: 0.78, a: 0.5 }
const multiply = (a: ColorRGBA, b: ColorRGBA): ColorRGBA => ({ r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a })

/** `row` holds the values of one list entry when the element is part of a repeated template. */
export function paintOf(element: DesignerElement, ctx: PaintContext, row?: Record<string, string>): Paint {
  const el = row ? applyItemBindings(element, row) : element
  if (el.modifiers?.mask?.hideShape) return nothing

  if (el.type === 'text' || el.type === 'input' || el.type === 'countdown') {
    const field = el.modifiers?.placeholder && el.parentId ? ctx.byId(el.parentId) : undefined
    if (field?.type === 'input' && field.props.text) return nothing

    const font = fontDef(el.props.font)
    return {
      ...nothing,
      text: shownText(el, ctx.sources),
      overflows: el.type === 'text' && !!el.props.overflow,
      textStyle: { ...placeText(el.props.align), color: cssColor(el.props.color), fontFamily: font.css, fontWeight: String(font.weight ?? 400) },
      fontSize: el.props.fontSize,
    }
  }

  if (el.type === 'button') {
    const { tabSwitch, activeColor, color, disabled, states, material } = el.props
    const view = tabSwitch && activeColor ? ctx.byId(tabSwitch.target) : undefined
    const shown = view?.type === 'tabs' && view.props.activeTab === tabSwitch?.page ? activeColor! : color
    return { ...nothing, color: cssColor(disabled ? (states?.disabled ?? multiply(states ? { r: 1, g: 1, b: 1, a: 1 } : shown, DISABLED)) : shown), isBlurred: material === BLUR_MATERIAL }
  }

  if (el.type === 'panel') {
    const { image, color, border } = el.props
    const paint: Paint = { ...nothing, isBlurred: el.props.material === BLUR_MATERIAL && takesMaterial(el.props), border: border && border.width > 0 ? { width: border.width, color: cssColor(border.color) } : null }
    if (!image) return { ...paint, color: cssColor(color) }

    const item = image.kind === 'itemicon' ? ctx.itemIcon(image.itemId) : undefined
    const url = image.kind === 'url' || image.kind === 'imagedb' ? image.url : item?.url
    if (url) return { ...paint, image: { url, isIcon: image.kind === 'itemicon', tint: tint(color), alpha: clamp01(color.a) } }
    return { ...paint, placeholder: { url: 'Image', sprite: 'Sprite', png: 'Stored image', itemicon: item?.name || 'Item icon', steamavatar: 'Avatar', imagedb: 'Image' }[image.kind] }
  }

  return nothing
}

// ---------- Boxes ----------

/** Turned elements, like the game does it: an element has an angle of its own, whatever its parent has. Clockwise, for CSS. */
export const turnOf = (el: DesignerElement, parent?: DesignerElement) => (parent?.modifiers?.rotation ?? 0) - (el.modifiers?.rotation ?? 0)

export interface PaintedBox extends Box {
  key: string
  /** Degrees clockwise, compared to what it is drawn in. */
  turn: number
  opacity: number
  paint: Paint
}

type Children = (parentId: string | null) => readonly DesignerElement[]

/** What a repeating container adds to its first row: the same boxes again, one step further each time. */
export function repeatedBoxes(container: DesignerElement, size: Pick<Box, 'w' | 'h'>, ctx: PaintContext): PaintedBox[] {
  const rows = rowsOf(container, ctx.sources)
  const template = ctx.childrenOf(container.id)[0]
  if (!rows || !template || container.type !== 'container' || !container.props.layout) return []

  type Flat = { el: DesignerElement; box: Omit<PaintedBox, 'key' | 'paint'> }[]
  const walk = (flat: Flat, el: DesignerElement, { x, y, w, h }: Box, parent: Flat[number]['box'], row: Record<string, string>) => {
    // From center to center, because that is what everything turns around.
    const dx = x + w / 2 - parent.w / 2
    const dy = y + h / 2 - parent.h / 2
    const angle = (parent.turn * Math.PI) / 180
    const placed = {
      x: parent.x + parent.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle) - w / 2,
      y: parent.y + parent.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) - h / 2,
      w,
      h,
      turn: turnOf(el, container),
      opacity: parent.opacity * opacityOf(el),
    }
    flat.push({ el, box: placed })
    const boxes = placeChildren(el, placed, ctx, row)
    for (const child of ctx.childrenOf(el.id)) walk(flat, child, boxes?.get(child.id) ?? ownBox(child, w, h, ctx, row), placed, row)
    return flat
  }
  const boxesFor = (row: Record<string, string>) => walk([], template, ownBox(template, size.w, size.h, ctx, row), { x: 0, y: 0, w: size.w, h: size.h, turn: 0, opacity: 1 }, row)
  // Every row has the same boxes, unless they take their size from the texts in it.
  const same = boxesFor(rows[0])
  const isSame = !same.some((x) => x.el.modifiers?.stack || x.el.modifiers?.fit)

  const layout = container.props.layout
  const first = layoutSlot(layout, 0)
  return rows.slice(1).flatMap((row, index) => {
    const slot = layoutSlot(layout, index + 1)
    const dx = slot.offsetMin.x - first.offsetMin.x
    const dy = first.offsetMax.y - slot.offsetMax.y
    return (isSame ? same : boxesFor(row)).map(({ el, box }) => ({ ...box, key: `${el.id}.${index + 1}`, x: box.x + dx, y: box.y + dy, paint: paintOf(el, ctx, row) }))
  })
}

/** The game makes every part of a group see-through by itself, not the group as one picture. */
export const opacityOf = (el: DesignerElement) => clamp01(el.modifiers?.group?.alpha ?? 1) * (el.modifiers?.hidden ? 0.35 : 1)

/** Whether what is inside ends at the edge of the element. */
export const clipsChildren = (el: DesignerElement) => !!el.modifiers?.mask || (el.type === 'container' && !!el.props.layout?.scroll)

/** Size and colors of the scrollbars, or null for none. */
export function scrollbarOf(el: DesignerElement) {
  if (el.type !== 'container' || !el.props.layout?.scroll) return null
  const { barSize = DEFAULT_BAR_SIZE, handleColor, trackColor } = el.props.layout.scrollStyle ?? {}
  return barSize > 0 ? { size: barSize, handle: handleColor ? cssColor(handleColor) : null, track: trackColor ? cssColor(trackColor) : null } : null
}

export function rowsOf(el: DesignerElement, sources: DataSource[]) {
  if (el.type !== 'container' || !el.props.layout || !el.repeat?.source) return null
  const source = sources.find((x) => x.id === el.repeat!.source)
  return source?.kind === 'list' ? source.items : null
}

/** A tab view only shows the page that is picked. */
export function visibleChildren(el: DesignerElement, childrenOf: Children): readonly DesignerElement[] {
  const children = childrenOf(el.id)
  if (el.type !== 'tabs' || !children.length) return children
  return [children[Math.min(Math.max(el.props.activeTab, 0), children.length - 1)]]
}

export interface PaintNode extends PaintedBox {
  clips: boolean
  children: PaintNode[]
  repeated: PaintedBox[]
}

/** The whole layout, ready to draw without the editor. */
export function paintTree({ elements, dataSources = [], canvas }: LayoutData, itemIcon: PaintContext['itemIcon'], measure: PaintContext['measure']): { nodes: PaintNode[]; size: Rect } {
  const map = new Map(elements.map((x) => [x.id, x]))
  const childrenOf: Children = (parentId) => elements.filter((x) => x.parentId === parentId && !x.modifiers?.hidden)
  const ctx: PaintContext = { sources: dataSources, itemIcon, byId: (id) => map.get(id), childrenOf, measure }

  const node = (el: DesignerElement, box: Box, opacity = 1, inherited?: Record<string, string>): PaintNode => {
    const row = rowsOf(el, dataSources)?.[0] ?? inherited
    const own = opacity * opacityOf(el)
    const placed = placeChildren(el, box, ctx, row)
    return {
      ...box,
      key: el.id,
      turn: turnOf(el, el.parentId ? map.get(el.parentId) : undefined),
      opacity: own,
      paint: paintOf(el, ctx, inherited),
      clips: clipsChildren(el),
      children: visibleChildren(el, childrenOf).map((child) => node(child, placed?.get(child.id) ?? ownBox(child, box.w, box.h, ctx, row), own, row)),
      repeated: repeatedBoxes(el, box, ctx).map((x) => ({ ...x, opacity: x.opacity * own })),
    }
  }
  const size = rootRect(canvas)
  return { nodes: childrenOf(null).map((el) => node(el, ownBox(el, size.w, size.h, ctx))), size }
}
