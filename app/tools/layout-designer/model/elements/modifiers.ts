// Cross-cutting element modifiers — CUI behavior components (cursor, keyboard, …) that can attach to
// ANY element, unlike the per-type props owned by each element module. Their emit therefore lives here
// and is invoked by the shared codegen assembly (genOxide / genCarbon / adduiElement), so element
// modules stay untouched and a modifier is added in exactly one place.

import { addFields, color, esc, lf, num, parentRef, type EmitContext } from './emit'
import { hasOwnWish, SIZING } from '../stack'
import type { CuiComponent, CuiContentSizeFitterComponent, CuiElement, CuiGraphicFields, CuiLayoutElementComponent, CuiLayoutGroupComponent, DesignerElement, DraggableModifier } from '../types'

/** Outline distance as a CUI "x y" string / the pair used across the emit paths. */
const distanceStr = (d: { x: number; y: number }) => `${num(d.x, 2)} ${num(d.y, 2)}`

// ---------- Rows, columns and sizes ----------

function groupOf(el: DesignerElement): CuiLayoutGroupComponent | null {
  const stack = el.modifiers?.stack
  if (!stack) return null
  return {
    type: stack.direction === 'horizontal' ? 'UnityEngine.UI.HorizontalLayoutGroup' : 'UnityEngine.UI.VerticalLayoutGroup',
    ...(stack.gap ? { spacing: stack.gap } : {}),
    childAlignment: stack.align,
    childForceExpandWidth: SIZING[stack.widths].isSpread,
    childForceExpandHeight: SIZING[stack.heights].isSpread,
    childControlWidth: SIZING[stack.widths].isSized,
    childControlHeight: SIZING[stack.heights].isSized,
    // The game reads whole numbers here.
    ...(stack.padding ? { padding: String(Math.round(stack.padding)) } : {}),
  }
}

function fitterOf(el: DesignerElement): CuiContentSizeFitterComponent | null {
  const fit = el.modifiers?.fit
  // Around nothing with a size, the game would shrink it to nothing.
  if ((!fit?.width && !fit?.height) || !hasOwnWish(el)) return null
  return { type: 'UnityEngine.UI.ContentSizeFitter', ...(fit.width ? { horizontalFit: 'PreferredSize' as const } : {}), ...(fit.height ? { verticalFit: 'PreferredSize' as const } : {}) }
}

function itemOf(el: DesignerElement): CuiLayoutElementComponent | null {
  const item = el.modifiers?.item
  if (!item) return null
  if (item.ignore) return { type: 'UnityEngine.UI.LayoutElement', ignoreLayout: true }
  const fields = {
    ...(item.width ? { preferredWidth: item.width } : {}),
    ...(item.height ? { preferredHeight: item.height } : {}),
    ...(item.minWidth ? { minWidth: item.minWidth } : {}),
    ...(item.minHeight ? { minHeight: item.minHeight } : {}),
    ...(item.growWidth ? { flexibleWidth: item.growWidth } : {}),
    ...(item.growHeight ? { flexibleHeight: item.growHeight } : {}),
  }
  return Object.keys(fields).length ? { type: 'UnityEngine.UI.LayoutElement', ...fields } : null
}

const placementComponents = (el: DesignerElement) => [groupOf(el), fitterOf(el), itemOf(el)].filter((x) => x !== null)

/** Oxide's class for a component, and its fields under Oxide's names. */
function oxidePlacement({ type, ...fields }: ReturnType<typeof placementComponents>[number]): { component: string; fields: string[] } {
  const value = (key: string, x: string | number | boolean) =>
    key === 'childAlignment' ? `TextAnchor.${x}` : key.endsWith('Fit') ? `UnityEngine.UI.ContentSizeFitter.FitMode.${x}` : typeof x === 'number' ? lf(x, 2) : typeof x === 'string' ? `"${x}"` : String(x)
  return {
    component: `Cui${type.replace('UnityEngine.UI.', '')}Component`,
    fields: Object.entries(fields).map(([key, x]) => `${key[0].toUpperCase()}${key.slice(1)} = ${value(key, x)}`),
  }
}

/** LUI leaves out a size of -1, which stands for one that isn't set. */
const pair = (width?: number, height?: number) => [...(width ? [`width: ${lf(width, 2)}`] : []), ...(height ? [`height: ${lf(height, 2)}`] : [])].join(', ')

function carbonPlacement(el: DesignerElement): string {
  let chain = ''
  const group = groupOf(el)
  if (group) {
    const set = `.Set${group.type.includes('Horizontal') ? 'Horizontal' : 'Vertical'}Layout`
    if (group.spacing) chain += `${set}Spacing(${lf(group.spacing, 2)})`
    chain += `${set}Alignment(TextAnchor.${group.childAlignment})${set}ForceExpand(${group.childForceExpandWidth}, ${group.childForceExpandHeight})${set}Control(${group.childControlWidth}, ${group.childControlHeight})`
    if (group.padding) chain += `${set}Padding("${group.padding}")`
  }
  const fitter = fitterOf(el)
  const fitMode = 'UnityEngine.UI.ContentSizeFitter.FitMode.'
  if (fitter) chain += `.SetFitMode(${fitMode}${fitter.horizontalFit ?? 'Unconstrained'}, ${fitMode}${fitter.verticalFit ?? 'Unconstrained'})`
  const item = itemOf(el)
  if (item?.ignoreLayout) chain += '.SetIgnoreLayout(true)'
  // The name is spelled like that in LUI.
  if (item?.preferredWidth || item?.preferredHeight) chain += `.SetPrefferedSize(${pair(item.preferredWidth, item.preferredHeight)})`
  if (item?.minWidth || item?.minHeight) chain += `.SetMinimalSize(${pair(item.minWidth, item.minHeight)})`
  if (item?.flexibleWidth || item?.flexibleHeight) chain += `.SetFlexible(${pair(item.flexibleWidth, item.flexibleHeight)})`
  return chain
}

// ---------- The component that draws the element ----------

const GRAPHICS = ['UnityEngine.UI.Image', 'UnityEngine.UI.RawImage', 'UnityEngine.UI.Text', 'UnityEngine.UI.Button', 'UnityEngine.UI.InputField']

/** Containers and tab views draw nothing, so there is nothing to fade in, cut to or point at. */
export const hasGraphic = (el: DesignerElement) => el.type !== 'container' && el.type !== 'tabs'

/** LUI's class for that component. */
function luiGraphic(el: DesignerElement): string {
  if (el.type === 'button') return 'LuiButtonComp'
  if (el.type === 'input') return 'LuiInputComp'
  if (el.type !== 'panel') return 'LuiTextComp'
  return el.props.image?.kind === 'url' || el.props.image?.kind === 'steamavatar' ? 'LuiRawImageComp' : 'LuiImageComp'
}

function graphicFields(el: DesignerElement, ctx: EmitContext): CuiGraphicFields {
  const m = el.modifiers
  if (!m || !hasGraphic(el)) return {}
  return {
    ...(m.fade?.in ? { fadeIn: m.fade.in } : {}),
    ...(m.clickThrough ? { blocksRaycast: false } : {}),
    ...(m.placeholder && el.type === 'text' && el.parentId ? { placeholderParentId: parentRef(el, ctx) } : {}),
  }
}

/** Oxide: what goes into the lines of the element itself. */
export function withOxideFields(el: DesignerElement, ctx: EmitContext, lines: string[]): string[] {
  const { fadeIn, blocksRaycast, placeholderParentId } = graphicFields(el, ctx)
  let out = addFields(lines, [
    ...(fadeIn ? [`FadeIn = ${lf(fadeIn, 2)}`] : []),
    ...(blocksRaycast === false ? ['BlocksRaycast = false'] : []),
    ...(placeholderParentId ? [`PlaceholderParentId = "${esc(placeholderParentId)}"`] : []),
  ])
  const rotation = el.modifiers?.rotation
  // The element's own rect is the last one. A scroll view has another for its content.
  const at = rotation ? out.findLastIndex((x) => /^\s*OffsetMax = "/.test(x)) : -1
  if (at >= 0) out = [...out.slice(0, at), `${out[at]},`, `${/^\s*/.exec(out[at])![0]}Rotation = ${lf(rotation!, 2)}`, ...out.slice(at + 1)]
  return out
}

/** Carbon: these setters return nothing, so they get lines of their own behind the element. */
export function carbonStatements(el: DesignerElement, ctx: EmitContext): string[] {
  const { fadeIn, blocksRaycast, placeholderParentId } = graphicFields(el, ctx)
  const type = luiGraphic(el)
  const calls = [
    ...(fadeIn ? [`SetFadeIn<${type}>(${lf(fadeIn, 2)})`] : []),
    ...(blocksRaycast === false ? [`SetBlocksRaycast<${type}>(false)`] : []),
    ...(placeholderParentId ? [`SetPlaceholderParentId<${type}>("${esc(placeholderParentId)}")`] : []),
    // LUI leaves an interval of 1 out, and the game then takes the step for it.
    ...(el.type === 'countdown' && el.props.interval === 1 && el.props.step !== 1 ? ['UpdateComp<LuiCountdownComp>().interval = 1f'] : []),
  ]
  return calls.map((x) => `cui.v2.elements[cui.v2.elements.Count - 1].${x};`)
}

/** AddUi: everything that isn't a component of its own. */
export function withWireFields(el: DesignerElement, ctx: EmitContext, node: CuiElement): CuiElement {
  const m = el.modifiers
  if (!m) return node
  const fields = graphicFields(el, ctx)
  const graphic = node.components.findIndex((x) => GRAPHICS.includes(x.type))
  return {
    ...node,
    ...(m.hidden ? { activeSelf: false } : {}),
    ...(m.fade?.out ? { fadeOut: m.fade.out } : {}),
    components: node.components.map((x, i) => (i === graphic ? ({ ...x, ...fields } as CuiComponent) : x.type === 'RectTransform' && m.rotation ? { ...x, rotation: m.rotation } : x)),
  }
}

/**
 * Oxide: a standalone `CuiElement` per behavior component, parented to `name` so it lives and dies with
 * the host. NeedsCursor / NeedsKeyboard aren't fields on the typed `CuiPanel`/`CuiButton` shortcuts the
 * element modules emit, so they're their own elements here — which works for any host element type.
 */
export function oxideModifierLines(el: DesignerElement, name: string): string[] {
  const m = el.modifiers
  if (!m) return []
  const out: string[] = []
  // Graphic-attached components (outline/draggable/slot) append to the element just added — its own
  // Components list — BEFORE the standalone cursor/keyboard elements below change what `container` ends with.
  const attach = (component: string, fields: string[]) => {
    if (!fields.length) {
      out.push(`container[container.Count - 1].Components.Add(new ${component}());`, '')
      return
    }
    out.push(`container[container.Count - 1].Components.Add(new ${component}`, '{', fields.map((f, i) => `    ${f}${i < fields.length - 1 ? ',' : ''}`).join('\n'), '});', '')
  }
  if (m.outline) {
    const o = m.outline
    attach('CuiOutlineComponent', [`Color = "${color(o.color)}"`, `Distance = "${distanceStr(o.distance)}"`, ...(o.useGraphicAlpha ? ['UseGraphicAlpha = true'] : [])])
  }
  if (m.draggable) attach('CuiDraggableComponent', [...draggableFields(m.draggable, (k, v) => `${k} = ${v}`), ...(m.draggable.dragAlpha !== undefined ? [`DragAlpha = ${lf(m.draggable.dragAlpha, 2)}`] : [])])
  if (m.slot) attach('CuiSlotComponent', m.slot.filter ? [`Filter = "${esc(m.slot.filter)}"`] : [])
  for (const { component, fields } of placementComponents(el).map(oxidePlacement)) attach(component, fields)
  if (m.tooltip) {
    const { text, type, position, delay, offset, fromMiddle } = m.tooltip
    attach('CuiTooltipComponent', [
      `Text = "${esc(text)}"`,
      ...(type ? [`TooltipType = CommunityEntity.TooltipType.${type}`] : []),
      ...(position ? [`Position = TooltipContainer.PositionMode.${position}`] : []),
      ...(delay ? [`Delay = Tooltip.DelayType.${delay}`] : []),
      ...(offset ? [`Offset = "${distanceStr(offset)}"`] : []),
      ...(fromMiddle ? ['UseCentre = true'] : []),
    ])
  }
  if (m.group) {
    attach('CuiCanvasGroupComponent', [`Alpha = ${lf(m.group.alpha, 2)}`, ...(m.group.clickThrough ? ['BlocksRaycasts = false'] : []), ...(m.group.disabled ? ['Interactable = false'] : [])])
  }
  if (m.mask && hasGraphic(el)) attach('CuiMaskComponent', [`ShowMaskGraphic = ${!m.mask.hideShape}`])
  if (m.fade?.out) out.push(`container[container.Count - 1].FadeOut = ${lf(m.fade.out, 2)};`, '')
  if (m.hidden) out.push('container[container.Count - 1].ActiveSelf = false;', '')
  // Cursor/keyboard are behavior-only — emit as standalone child elements (works for any host type).
  // In something the game lines up, an element of their own would count as one more item.
  const isLinedUp = !!m.stack || (el.type === 'container' && !!el.props.layout?.isLive)
  const add = (suffix: string, component: string) => {
    if (isLinedUp) return attach(component, [])
    out.push(
      'container.Add(new CuiElement',
      '{',
      `    Name = "${esc(name)}_${suffix}",`,
      `    Parent = "${esc(name)}",`,
      `    Components = { new ${component}() }`,
      '});',
      '',
    )
  }
  if (m.cursor) add('cursor', 'CuiNeedsCursorComponent')
  if (m.keyboard) add('keyboard', 'CuiNeedsKeyboardComponent')
  return out
}

/**
 * The set draggable fields, formatted via `fmt(key, value)` — used with C#-property style (`Key = val`)
 * for the Oxide component and named-arg style (`key: val`) for the Carbon chain. Only present fields are
 * emitted; the rest fall back to framework defaults. `keyCase` picks PascalCase (Oxide) vs camelCase.
 */
function draggableFields(d: DraggableModifier, fmt: (key: string, value: string) => string, keyCase: 'pascal' | 'camel' = 'pascal'): string[] {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  const k = (name: string) => (keyCase === 'pascal' ? cap(name) : name)
  const out: string[] = []
  if (d.filter) out.push(fmt(k('filter'), `"${esc(d.filter)}"`))
  if (d.dropAnywhere !== undefined) out.push(fmt(k('dropAnywhere'), String(d.dropAnywhere)))
  if (d.keepOnTop !== undefined) out.push(fmt(k('keepOnTop'), String(d.keepOnTop)))
  if (d.limitToParent !== undefined) out.push(fmt(k('limitToParent'), String(d.limitToParent)))
  if (d.maxDistance !== undefined) out.push(fmt(k('maxDistance'), `${num(d.maxDistance, 2)}f`))
  if (d.allowSwapping !== undefined) out.push(fmt(k('allowSwapping'), String(d.allowSwapping)))
  return out
}

/** Carbon: the fluent `.AddCursor()` / `.AddKeyboard()` suffix chained onto the element's Create call. */
export function carbonModifierChain(el: DesignerElement): string {
  const m = el.modifiers
  if (!m) return ''
  let chain = ''
  if (m.outline) {
    const o = m.outline
    chain += `.SetOutline("${color(o.color)}", new Vector2(${lf(o.distance.x, 2)}, ${lf(o.distance.y, 2)})${o.useGraphicAlpha ? ', true' : ''})`
  }
  if (m.draggable) {
    chain += `.SetDraggable(${draggableFields(m.draggable, (k, v) => `${k}: ${v}`, 'camel').join(', ')})`
    if (m.draggable.dragAlpha !== undefined) chain += `.SetDragAlpha(${lf(m.draggable.dragAlpha, 2)})`
  }
  if (m.slot) chain += `.SetSlot(${m.slot.filter ? `"${esc(m.slot.filter)}"` : ''})`
  chain += carbonPlacement(el)
  if (m.tooltip) {
    const { text, type, position, delay, offset, fromMiddle } = m.tooltip
    const args = [
      `"${esc(text)}"`,
      ...(type ? [`tooltipType: CommunityEntity.TooltipType.${type}`] : []),
      ...(offset ? [`offset: "${distanceStr(offset)}"`] : []),
      ...(fromMiddle ? ['useCentre: true'] : []),
      ...(delay ? [`delay: Tooltip.DelayType.${delay}`] : []),
      ...(position ? [`position: TooltipContainer.PositionMode.${position}`] : []),
    ]
    chain += `.SetTooltip(${args.join(', ')})`
  }
  if (m.group) chain += `.SetCanvasGroup(${lf(m.group.alpha, 2)}, ${!m.group.clickThrough}, ${!m.group.disabled})`
  if (m.mask && hasGraphic(el)) chain += `.SetMask(${!m.mask.hideShape})`
  if (m.rotation) chain += `.SetRotation(${lf(m.rotation, 2)})`
  if (m.fade?.out) chain += `.SetFadeOut(${lf(m.fade.out, 2)})`
  if (m.hidden) chain += '.SetActiveSelf(false)'
  if (m.cursor) chain += '.AddCursor()'
  if (m.keyboard) chain += '.AddKeyboard()'
  return chain
}

/** AddUi wire components contributed by an element's modifiers (appended to its component list). */
export function adduiModifierComponents(el: DesignerElement): CuiComponent[] {
  const m = el.modifiers
  if (!m) return []
  const comps: CuiComponent[] = []
  if (m.outline) {
    comps.push({
      type: 'UnityEngine.UI.Outline',
      color: color(m.outline.color),
      distance: distanceStr(m.outline.distance),
      ...(m.outline.useGraphicAlpha ? { useGraphicAlpha: true } : {}),
    })
  }
  if (m.draggable) {
    const d = m.draggable
    comps.push({
      type: 'Draggable',
      ...(d.filter ? { filter: d.filter } : {}),
      ...(d.dropAnywhere !== undefined ? { dropAnywhere: d.dropAnywhere } : {}),
      ...(d.keepOnTop !== undefined ? { keepOnTop: d.keepOnTop } : {}),
      ...(d.limitToParent !== undefined ? { limitToParent: d.limitToParent } : {}),
      ...(d.maxDistance !== undefined ? { maxDistance: d.maxDistance } : {}),
      ...(d.allowSwapping !== undefined ? { allowSwapping: d.allowSwapping } : {}),
      ...(d.dragAlpha !== undefined ? { dragAlpha: d.dragAlpha } : {}),
    })
  }
  if (m.slot) comps.push({ type: 'Slot', ...(m.slot.filter ? { filter: m.slot.filter } : {}) })
  comps.push(...placementComponents(el))
  if (m.tooltip) {
    const { text, type, position, delay, offset, fromMiddle } = m.tooltip
    comps.push({ type: 'Tooltip', text, ...(type ? { tooltipType: type } : {}), ...(offset ? { offset: distanceStr(offset) } : {}), ...(fromMiddle ? { useCentre: true } : {}), ...(position ? { position } : {}), ...(delay ? { delay } : {}) })
  }
  if (m.group) comps.push({ type: 'UnityEngine.UI.CanvasGroup', alpha: m.group.alpha, ...(m.group.clickThrough ? { blocksRaycasts: false } : {}), ...(m.group.disabled ? { interactable: false } : {}) })
  if (m.mask && hasGraphic(el)) comps.push({ type: 'UnityEngine.UI.Mask', ...(m.mask.hideShape ? { showMaskGraphic: false } : {}) })
  if (m.cursor) comps.push({ type: 'NeedsCursor' })
  if (m.keyboard) comps.push({ type: 'NeedsKeyboard' })
  return comps
}
