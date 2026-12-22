import { layoutSlot } from './elements/container'
import { clamp01, cssColor, rootRect } from './geometry'
import type { LayoutData } from './layout'
import { applyItemBindings, fontDef, resolveText, type ColorRGBA, type DataSource, type DesignerElement, type Rect, type TextAlign } from './types'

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
}

export interface PaintContext {
  sources: DataSource[]
  /** Null while the item list is loading and for ids that don't exist. */
  itemIcon: (id: number) => string | null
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

const nothing: Paint = { color: null, image: null, placeholder: null, text: null, textStyle: null, fontSize: 0, border: null }

/** `row` holds the values of one list entry when the element is part of a repeated template. */
export function paintOf(element: DesignerElement, ctx: PaintContext, row?: Record<string, string>): Paint {
  const el = row ? applyItemBindings(element, row) : element

  if (el.type === 'text' || el.type === 'input' || el.type === 'countdown') {
    const font = fontDef(el.props.font)
    return {
      ...nothing,
      text: el.type === 'text' ? resolveText(el, ctx.sources) : el.props.text,
      textStyle: { ...placeText(el.props.align), color: cssColor(el.props.color), fontFamily: font.css, fontWeight: String(font.weight ?? 400) },
      fontSize: el.props.fontSize,
    }
  }

  if (el.type === 'button') {
    const { tabSwitch, activeColor, color } = el.props
    const view = tabSwitch && activeColor ? ctx.byId(tabSwitch.target) : undefined
    return { ...nothing, color: cssColor(view?.type === 'tabs' && view.props.activeTab === tabSwitch?.page ? activeColor! : color) }
  }

  if (el.type === 'panel') {
    const { image, color, border } = el.props
    const paint = { ...nothing, border: border && border.width > 0 ? { width: border.width, color: cssColor(border.color) } : null }
    if (!image) return { ...paint, color: cssColor(color) }

    const url = image.kind === 'url' || image.kind === 'imagedb' ? image.url : image.kind === 'itemicon' ? ctx.itemIcon(image.itemId) : null
    if (url) return { ...paint, image: { url, isIcon: image.kind === 'itemicon', tint: tint(color), alpha: clamp01(color.a) } }
    return { ...paint, placeholder: { url: 'Image', sprite: 'Sprite', png: 'Stored image', itemicon: 'Item icon', steamavatar: 'Avatar', imagedb: 'Image' }[image.kind] }
  }

  return nothing
}

// ---------- Boxes ----------

/** Pixels in the parent, counted from its top left corner. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function boxOf(el: DesignerElement, parentW: number, parentH: number): Box {
  const left = el.anchorMin.x * parentW + el.offsetMin.x
  const right = el.anchorMax.x * parentW + el.offsetMax.x
  const bottom = el.anchorMin.y * parentH + el.offsetMin.y
  const top = el.anchorMax.y * parentH + el.offsetMax.y
  return { x: left, y: parentH - top, w: right - left, h: top - bottom }
}

export interface PaintedBox extends Box {
  key: string
  paint: Paint
}

type Children = (parentId: string | null) => readonly DesignerElement[]

/** What a repeating container adds to its first row: the same boxes again, one step further each time. */
export function repeatedBoxes(container: DesignerElement, size: Pick<Box, 'w' | 'h'>, childrenOf: Children, ctx: PaintContext): PaintedBox[] {
  const rows = rowsOf(container, ctx.sources)
  const template = childrenOf(container.id)[0]
  if (!rows || !template || container.type !== 'container' || !container.props.layout) return []

  const flat: { el: DesignerElement; box: Box }[] = []
  const walk = (el: DesignerElement, parent: Box) => {
    const box = boxOf(el, parent.w, parent.h)
    const placed = { ...box, x: parent.x + box.x, y: parent.y + box.y }
    flat.push({ el, box: placed })
    for (const child of childrenOf(el.id)) walk(child, placed)
  }
  walk(template, { x: 0, y: 0, w: size.w, h: size.h })

  const layout = container.props.layout
  const first = layoutSlot(layout, 0)
  return rows.slice(1).flatMap((row, index) => {
    const slot = layoutSlot(layout, index + 1)
    const dx = slot.offsetMin.x - first.offsetMin.x
    const dy = first.offsetMax.y - slot.offsetMax.y
    return flat.map(({ el, box }) => ({ ...box, key: `${el.id}.${index + 1}`, x: box.x + dx, y: box.y + dy, paint: paintOf(el, ctx, row) }))
  })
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
export function paintTree({ elements, dataSources = [], canvas }: LayoutData, itemIcon: PaintContext['itemIcon']): { nodes: PaintNode[]; size: Rect } {
  const map = new Map(elements.map((x) => [x.id, x]))
  const childrenOf: Children = (parentId) => elements.filter((x) => x.parentId === parentId)
  const ctx: PaintContext = { sources: dataSources, itemIcon, byId: (id) => map.get(id) }

  const node = (el: DesignerElement, parent: Pick<Box, 'w' | 'h'>, inherited?: Record<string, string>): PaintNode => {
    const box = boxOf(el, parent.w, parent.h)
    const row = rowsOf(el, dataSources)?.[0] ?? inherited
    return {
      ...box,
      key: el.id,
      paint: paintOf(el, ctx, inherited),
      clips: el.type === 'container' && !!el.props.layout?.scroll,
      children: visibleChildren(el, childrenOf).map((child) => node(child, box, row)),
      repeated: repeatedBoxes(el, box, childrenOf, ctx),
    }
  }
  const size = rootRect(canvas)
  return { nodes: childrenOf(null).map((el) => node(el, size)), size }
}
