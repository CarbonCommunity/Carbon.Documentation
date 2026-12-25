// Empty container / section element — a RectTransform-only node with no graphic. Used to group
// children (a section). Oxide: a CuiElement whose only component is the rect. Carbon:
// cui.v2.CreateEmptyContainer, positioned via a chained SetAnchorAndOffset (the create method itself
// takes no position). AddUi: a node with just the RectTransform (no primary component).

import { anchorPair, color, esc, num, fullStretch, luiOff, luiPos, nameRef, offExpr, offsetPair, parentRef, posExpr, staggeredBox } from './emit'
import type { CreateArgs, ElementDefinition, EmitContext } from './emit'
import type { BaseElement, ColorRGBA, CuiComponent, CuiGridLayoutGroupComponent } from '../types'

/**
 * Editor-side auto-arrangement of a container's children. NOT a CUI component — no layout-group is
 * emitted: applying it just WRITES each child's anchors/offsets into
 * slot rects, the same "fake padding writes offsets" philosophy as Place-in-parent. Generated code
 * stays plain anchor/offset calls, which is also what the repeat/template code will emit as a
 * `foreach` — this struct is the single source of the slot math both share.
 *
 * Slots are anchored to the container's TOP-LEFT corner and laid out in tree (sibling) order:
 * `direction` is the stacking axis, `itemsPerLine` wraps it into a grid (1 = simple stack).
 */
export interface ContainerLayout {
  direction: 'vertical' | 'horizontal'
  /** children per row (vertical) / per column (horizontal); 1 = a plain stack */
  itemsPerLine: number
  /** fixed slot size, reference px */
  itemWidth: number
  itemHeight: number
  /** gap between slots, px */
  gapX: number
  gapY: number
  /** inset from the container's top-left corner, px */
  padding: number
  /**
   * Make the container a real scroll view (a wire component, unlike the rest of this struct): the
   * box becomes the viewport and the slots live on a content rect sized to fit them (see
   * {@link layoutContentSize}), scrollable along the chosen axis. Absent/null => plain container.
   */
  scroll?: 'vertical' | 'horizontal' | 'both' | null
  scrollStyle?: ScrollStyle
  /**
   * Also send the game's own grid (GridLayoutGroup), with the same slots. It closes the gap when the
   * plugin hides or removes an item. Doesn't go together with scrolling: the game keeps what is inside a
   * scroll view in an element of its own, which the grid would not reach.
   */
  isLive?: boolean
  /** Injected at emit time (codegen's annotateScroll) — never persisted or edited. */
  content?: { w: number; h: number }
}

export interface ScrollStyle {
  /** Gives a little at the end instead of stopping. */
  elastic?: boolean
  /** Keeps going after a drag. */
  inertia?: boolean
  /** How far one turn of the mouse wheel goes. The game starts with 1. */
  sensitivity?: number
  /** Width of the bar, 0 for none. */
  barSize?: number
  handleColor?: ColorRGBA
  trackColor?: ColorRGBA
}

export const DEFAULT_BAR_SIZE = 12

/** The rect the slots span for `count` children — the scroll content size. */
export function layoutContentSize(l: ContainerLayout, count: number): { w: number; h: number } {
  const per = Math.max(1, Math.floor(l.itemsPerLine))
  const lines = Math.max(1, Math.ceil(count / per))
  const across = Math.min(Math.max(count, 1), per)
  const spanX = (n: number) => l.padding * 2 + n * l.itemWidth + (n - 1) * l.gapX
  const spanY = (n: number) => l.padding * 2 + n * l.itemHeight + (n - 1) * l.gapY
  return l.direction === 'vertical' ? { w: spanX(across), h: spanY(lines) } : { w: spanX(lines), h: spanY(across) }
}

/** Content-rect anchors/offsets per scroll axis: pinned to the viewport's top/left edge and extended
 *  to the content size along each scrolling axis (the AutoBuildSnapshot recipe). */
export function scrollContentRect(scroll: 'vertical' | 'horizontal' | 'both', c: { w: number; h: number }): {
  anchorMin: { x: number; y: number }
  anchorMax: { x: number; y: number }
  offsetMin: { x: number; y: number }
  offsetMax: { x: number; y: number }
} {
  if (scroll === 'vertical') return { anchorMin: { x: 0, y: 1 }, anchorMax: { x: 1, y: 1 }, offsetMin: { x: 0, y: -c.h }, offsetMax: { x: 0, y: 0 } }
  if (scroll === 'horizontal') return { anchorMin: { x: 0, y: 0 }, anchorMax: { x: 0, y: 1 }, offsetMin: { x: 0, y: 0 }, offsetMax: { x: c.w, y: 0 } }
  return { anchorMin: { x: 0, y: 1 }, anchorMax: { x: 0, y: 1 }, offsetMin: { x: 0, y: -c.h }, offsetMax: { x: c.w, y: 0 } }
}

/** The slot rect for child `i`, as top-left-anchored offsets (CUI y-up: top edge is negative-down). */
export function layoutSlot(l: ContainerLayout, i: number): { offsetMin: { x: number; y: number }; offsetMax: { x: number; y: number } } {
  const per = Math.max(1, Math.floor(l.itemsPerLine))
  const line = Math.floor(i / per)
  const inLine = i % per
  const col = l.direction === 'vertical' ? inLine : line
  const row = l.direction === 'vertical' ? line : inLine
  const x0 = l.padding + col * (l.itemWidth + l.gapX)
  const yTop = -(l.padding + row * (l.itemHeight + l.gapY))
  return { offsetMin: { x: x0, y: yTop - l.itemHeight }, offsetMax: { x: x0 + l.itemWidth, y: yTop } }
}

/** A container renders nothing — it groups children through its RectTransform alone. `layout`, when
 *  set, auto-arranges those children (editor concept only; see {@link ContainerLayout}). */
export interface ContainerProps {
  layout?: ContainerLayout | null
}

export interface ContainerElement extends BaseElement {
  type: 'container'
  props: ContainerProps
}

/** The active scroll config once codegen's annotateScroll injected the content size, else null. */
function scrollOf(el: ContainerElement): { axis: 'vertical' | 'horizontal' | 'both'; content: { w: number; h: number } } | null {
  const l = el.props.layout
  return l?.scroll && l.content ? { axis: l.scroll, content: l.content } : null
}

/** The scrollbar's fields, or null for none. */
function barOf(l: ContainerLayout) {
  const { barSize = DEFAULT_BAR_SIZE, handleColor, trackColor } = l.scrollStyle ?? {}
  return barSize > 0 ? { autoHide: true, size: barSize, ...(handleColor ? { handleColor: color(handleColor) } : {}), ...(trackColor ? { trackColor: color(trackColor) } : {}) } : null
}

/** The same bar as a C# initializer. Oxide's names start with a capital, LUI's don't. */
function barCode(type: string, bar: NonNullable<ReturnType<typeof barOf>>, isPascal: boolean): string {
  const fields = Object.entries(bar).map(([key, value]) => `${isPascal ? key[0].toUpperCase() + key.slice(1) : key} = ${typeof value === 'string' ? `"${value}"` : typeof value === 'number' ? `${num(value, 2)}f` : value}`)
  return `new ${type} { ${fields.join(', ')} }`
}

function gridOf(el: ContainerElement): CuiGridLayoutGroupComponent | null {
  const l = el.props.layout
  if (!l?.isLive || l.scroll) return null
  return {
    type: 'UnityEngine.UI.GridLayoutGroup',
    cellSize: `${num(l.itemWidth, 2)} ${num(l.itemHeight, 2)}`,
    spacing: `${num(l.gapX, 2)} ${num(l.gapY, 2)}`,
    startAxis: l.direction === 'vertical' ? 'Horizontal' : 'Vertical',
    constraint: l.direction === 'vertical' ? 'FixedColumnCount' : 'FixedRowCount',
    constraintCount: Math.max(1, Math.floor(l.itemsPerLine)),
    // The game reads whole numbers here.
    ...(l.padding ? { padding: String(Math.round(l.padding)) } : {}),
  }
}

function oxide(el: ContainerElement, ctx: EmitContext): string[] {
  const parent = esc(parentRef(el, ctx))
  const name = esc(nameRef(el, ctx))
  const scroll = scrollOf(el)
  const grid = gridOf(el)
  const style = el.props.layout?.scrollStyle ?? {}
  const bar = el.props.layout ? barOf(el.props.layout) : null
  const scrollLines = scroll
    ? (() => {
        const r = scrollContentRect(scroll.axis, scroll.content)
        return [
          '        new CuiScrollViewComponent',
          '        {',
          `            Vertical = ${scroll.axis !== 'horizontal'},`,
          `            Horizontal = ${scroll.axis !== 'vertical'},`,
          `            MovementType = ScrollRect.MovementType.${style.elastic ? 'Elastic' : 'Clamped'},`,
          ...(style.inertia ? ['            Inertia = true,'] : []),
          ...(style.sensitivity ? [`            ScrollSensitivity = ${num(style.sensitivity, 2)}f,`] : []),
          '            ContentTransform = new CuiRectTransform',
          '            {',
          `                AnchorMin = "${anchorPair(r.anchorMin)}",`,
          `                AnchorMax = "${anchorPair(r.anchorMax)}",`,
          `                OffsetMin = "${offsetPair(r.offsetMin)}",`,
          `                OffsetMax = "${offsetPair(r.offsetMax)}"`,
          '            },',
          ...(bar && scroll.axis !== 'horizontal' ? [`            VerticalScrollbar = ${barCode('CuiScrollbar', bar, true)},`] : []),
          ...(bar && scroll.axis !== 'vertical' ? [`            HorizontalScrollbar = ${barCode('CuiScrollbar', bar, true)},`] : []),
          '        },',
        ]
      })()
    : []
  return [
    'container.Add(new CuiElement',
    '{',
    `    Name = "${name}",`,
    `    Parent = "${parent}",`,
    '    Components =',
    '    {',
    ...scrollLines,
    ...(grid
      ? [
          '        new CuiGridLayoutGroupComponent',
          '        {',
          `            CellSize = "${grid.cellSize}",`,
          `            Spacing = "${grid.spacing}",`,
          `            StartAxis = UnityEngine.UI.GridLayoutGroup.Axis.${grid.startAxis},`,
          `            Constraint = UnityEngine.UI.GridLayoutGroup.Constraint.${grid.constraint},`,
          `            ConstraintCount = ${grid.constraintCount}${grid.padding ? ',' : ''}`,
          ...(grid.padding ? [`            Padding = "${grid.padding}"`] : []),
          '        },',
        ]
      : []),
    '        new CuiRectTransformComponent',
    '        {',
    `            AnchorMin = "${anchorPair(el.anchorMin)}",`,
    `            AnchorMax = "${anchorPair(el.anchorMax)}",`,
    `            OffsetMin = "${offsetPair(el.offsetMin)}",`,
    `            OffsetMax = "${offsetPair(el.offsetMax)}"`,
    '        }',
    '    }',
    '});',
    '',
  ]
}

function carbon(el: ContainerElement, ctx: EmitContext): string[] {
  const scroll = scrollOf(el)
  if (scroll) {
    const r = scrollContentRect(scroll.axis, scroll.content)
    const contentPos = luiPos(r.anchorMin, r.anchorMax)
    const contentOff = luiOff(r.offsetMin, r.offsetMax)
    const style = el.props.layout!.scrollStyle ?? {}
    const bar = barOf(el.props.layout!)
    const barExpr = bar ? barCode('LuiScrollbar', bar, false) : 'new LuiScrollbar { disabled = true }'
    const bars = [
      ...(scroll.axis !== 'horizontal' ? [`verticalScrollOptions: ${barExpr}`] : []),
      ...(scroll.axis !== 'vertical' ? [`horizontalScrollOptions: ${barExpr}`] : []),
    ].join(', ')
    const move = [
      ...(style.elastic ? ['movementType: UnityEngine.UI.ScrollRect.MovementType.Elastic'] : []),
      ...(style.inertia ? ['inertia: true'] : []),
      ...(style.sensitivity ? [`scrollSensitivity: ${num(style.sensitivity, 2)}f`] : []),
    ].map((x) => `${x}, `)
    return [
      `cui.v2.CreateScrollView("${esc(parentRef(el, ctx))}", ${posExpr(el)}, ${offExpr(el)},`,
      `    ${scroll.axis !== 'horizontal'}, ${scroll.axis !== 'vertical'}, ${move.join('')}${bars}, name: "${esc(nameRef(el, ctx))}")`,
      `    .SetScrollContent(${contentPos}, ${contentOff});`,
      '',
    ]
  }
  // CreateEmptyContainer takes no position (chain SetAnchorAndOffset) and — unlike every other
  // Create* — does NOT add itself to the build unless `add: true` is passed (LUI.cs: `if (add)
  // elements.Add(cont)`; the no-add form is a handle for referencing EXISTING panels). Omitting it
  // silently drops the container and everything parented inside from the payload.
  const grid = gridOf(el)
  const vector = (pair: string) => `new Vector2(${pair.split(' ').map((x) => `${x}f`).join(', ')})`
  return [
    `cui.v2.CreateEmptyContainer("${esc(parentRef(el, ctx))}", "${esc(nameRef(el, ctx))}", true)`,
    `    .SetAnchorAndOffset(${posExpr(el)}, ${offExpr(el)})${grid ? '' : ';'}`,
    ...(grid
      ? [
          `    .SetCellSize(${vector(grid.cellSize)}).SetCellSpacing(${vector(grid.spacing)})`,
          `    .SetStartAxis(UnityEngine.UI.GridLayoutGroup.Axis.${grid.startAxis})`,
          `    .SetContraint(UnityEngine.UI.GridLayoutGroup.Constraint.${grid.constraint}).SetContraintCount(${grid.constraintCount})${grid.padding ? `.SetGridLayoutPadding("${grid.padding}")` : ''};`,
        ]
      : []),
    '',
  ]
}

function adduiComponents(el: ContainerElement): CuiComponent[] {
  const scroll = scrollOf(el)
  if (!scroll) {
    const grid = gridOf(el)
    return grid ? [grid] : [] // rect-only: codegen appends the RectTransform
  }
  const style = el.props.layout?.scrollStyle ?? {}
  const bar = barOf(el.props.layout!)
  const r = scrollContentRect(scroll.axis, scroll.content)
  return [
    {
      type: 'UnityEngine.UI.ScrollView',
      vertical: scroll.axis !== 'horizontal',
      horizontal: scroll.axis !== 'vertical',
      movementType: style.elastic ? 'Elastic' : 'Clamped',
      ...(style.inertia ? { inertia: true } : {}),
      ...(style.sensitivity ? { scrollSensitivity: style.sensitivity } : {}),
      contentTransform: {
        anchormin: anchorPair(r.anchorMin),
        anchormax: anchorPair(r.anchorMax),
        offsetmin: offsetPair(r.offsetMin),
        offsetmax: offsetPair(r.offsetMax),
      },
      ...(bar && scroll.axis !== 'horizontal' ? { verticalScrollbar: bar } : {}),
      ...(bar && scroll.axis !== 'vertical' ? { horizontalScrollbar: bar } : {}),
    },
  ]
}

export const containerDefinition: ElementDefinition<ContainerElement> = {
  type: 'container',
  label: 'Container',
  create({ id, n, parentId, index }: CreateArgs): ContainerElement {
    return {
      id,
      name: `Container.${n}`,
      parentId,
      type: 'container',
      ...(parentId === null ? fullStretch() : staggeredBox(index, 120, 70)),
      props: {},
    }
  },
  cloneProps(el) {
    return { ...el.props, ...(el.props.layout ? { layout: { ...el.props.layout } } : {}) }
  },
  oxide,
  carbon,
  adduiComponents,
  // A scroll view keeps client state (the scroll position) — recreate rather than patch in place.
  dynamicWireComponents: ['UnityEngine.UI.ScrollView'],
}
