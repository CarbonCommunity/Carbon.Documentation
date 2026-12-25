import { computed, ref } from 'vue'
import type { ButtonProps } from '../model/elements/button'
import { layoutSlot, type ContainerLayout, type ContainerProps } from '../model/elements/container'
import type { CountdownProps } from '../model/elements/countdown'
import type { InputProps } from '../model/elements/input'
import { definitionOf, getDefinition } from '../model/elements/registry'
import { tabsPageRect, type TabsProps } from '../model/elements/tabs'
import { offsetsForAxis, offsetsForRect, rootRect } from '../model/geometry'
import { copy } from '../model/layout'
import type { CanvasConfig, DesignerElement, ElementModifiers, ElementType, ItemModifier, PanelProps, Rect, StackModifier, TextProps } from '../model/types'
import { byId, canvas, childrenOf, createByType, descendantIds, elements, isAncestor, isInStack, nextId, rectOf, selectedIds } from './document'
import { ensureLayout } from './layouts'

// Everything that changes the elements of the open layout.

/**
 * Add an element of the given type on the root canvas (or inside `parentId`), select it, and seed any
 * related children the type defines (e.g. a button's label). The per-type defaults + seeding live in
 * the element registry, so this stays type-agnostic.
 */
export function addElement(type: ElementType, parentId: string | null = null): DesignerElement {
  ensureLayout() // adding from the empty state spins up a fresh layout to hold it
  const def = getDefinition(type)
  const el = createByType(type, parentId)
  elements.value.push(el)
  const seeds = def.seedChildren?.(el, (t, pid) => createByType(t, pid)) ?? []
  if (seeds.length) elements.value.push(...seeds)
  // A tab view's seeded bar sits visually ABOVE the view — list it above in the tree too.
  if (el.type === 'tabs') {
    const arr = elements.value
    const barIdx = arr.findIndex((e2) => e2.parentId === parentId && e2.name === `${el.name} Bar`)
    const elIdx = arr.findIndex((e2) => e2.id === el.id)
    if (barIdx > elIdx) {
      const [bar] = arr.splice(barIdx, 1)
      arr.splice(elIdx, 0, bar)
    }
  }
  selectedIds.value = [el.id]
  applyContainerLayout(parentId)
  return el
}

/** Add a Text child that FILLS `parentId` — a caption for a panel/button/container (a real nested
 *  element, so it stays independently editable and can be ungrouped via "Move out of parent"). */
export function addLabel(parentId: string): DesignerElement {
  const parent = byId.value.get(parentId)
  const label = addElement('text', parentId) // selects the new label
  if (!parent?.modifiers?.stack) fill(label.id, 'both')
  update(label.id, { name: parent ? `${parent.name} Label` : 'Label', passthrough: true, props: { text: 'Label' } })
  return label
}

/** A text on an input that shows while nothing is typed, in the input's own style. */
export function addInputHint(inputId: string) {
  const input = byId.value.get(inputId)
  if (input?.type !== 'input') return
  const hint = addElement('text', inputId)
  fill(hint.id, 'both')
  const { font, fontSize, align, color } = input.props
  update(hint.id, { name: `${input.name} Hint`, passthrough: true, modifiers: { placeholder: true }, props: { text: 'Type here…', font, fontSize, align, color: { ...color, a: color.a / 2 } } })
}

/** "Text + background": a panel with a filled Text child — a captioned box in one action. The panel is
 *  left selected (the group root). Built from the same nesting primitives as {@link addLabel}. */
export function addTextWithBackground(parentId: string | null = null): DesignerElement {
  const panel = addElement('panel', parentId)
  addLabel(panel.id)
  selectedIds.value = [panel.id]
  return panel
}

// Delete each id and its subtree, pruning the removed ids from the current selection (other
// selections are kept). Shared by remove/removeSelected.
function removeByIds(ids: string[]) {
  const toRemove = new Set<string>()
  for (const id of ids) {
    toRemove.add(id)
    for (const d of descendantIds(id)) toRemove.add(d)
  }
  // Parents losing a child may need their layout reflowed once the removal lands.
  const holed = [...new Set(ids.map((id) => byId.value.get(id)?.parentId ?? null))]
  elements.value = elements.value.filter((e) => !toRemove.has(e.id))
  selectedIds.value = selectedIds.value.filter((s) => !toRemove.has(s))
  for (const p of holed) if (p && byId.value.has(p)) applyContainerLayout(p)
}

export function remove(id: string) {
  removeByIds([id])
}

export function removeSelected() {
  if (!selectedIds.value.length) return
  removeByIds(selectedIds.value)
  selectedIds.value = []
}

/** Re-parent an element, preserving its on-screen position by recomputing offsets. */
export function reparent(id: string, newParentId: string | null) {
  if (id === newParentId) return
  if (newParentId && isAncestor(id, newParentId)) return // would create a cycle
  const el = byId.value.get(id)
  if (!el || el.parentId === newParentId) return

  const oldParentId = el.parentId
  const curRect = rectOf(id)
  const newParentRect = newParentId ? rectOf(newParentId) : rootRect(canvas)
  el.parentId = newParentId
  // Only an input can have a hint.
  if (el.modifiers?.placeholder && (!newParentId || byId.value.get(newParentId)?.type !== 'input')) update(id, { modifiers: { placeholder: null } })

  if (curRect && newParentRect) {
    if (isInStack(el)) pin(el)
    const o = offsetsForRect(el, newParentRect, curRect)
    el.offsetMin = o.offsetMin
    el.offsetMax = o.offsetMax
  }
  applyContainerLayout(oldParentId)
  applyContainerLayout(newParentId)
}

/**
 * Move an element to a new parent and/or sibling position (used by the element-tree drag & drop).
 * Reparenting preserves the on-screen rect via `reparent`; ordering is the array order among
 * siblings (also the render/z order). `beforeId` = the sibling to drop in front of (null = last
 * child). No-ops on cycles (dropping onto self or a descendant).
 */
export function moveElement(id: string, newParentId: string | null, beforeId: string | null = null) {
  if (id === beforeId) return
  const el = byId.value.get(id)
  if (!el) return
  if (newParentId === id || (newParentId && isAncestor(id, newParentId))) return // would create a cycle
  if (el.parentId !== newParentId) reparent(id, newParentId)
  const arr = elements.value.slice()
  const from = arr.findIndex((e) => e.id === id)
  if (from < 0) return
  const [moved] = arr.splice(from, 1)
  let to = arr.length
  if (beforeId) {
    const idx = arr.findIndex((e) => e.id === beforeId)
    if (idx >= 0) to = idx
  }
  arr.splice(to, 0, moved)
  elements.value = arr
  applyContainerLayout(newParentId) // reorder within a layout container re-slots its children
}

/** `id`'s active ContainerLayout, or null (not a container / layout not enabled). */
export function layoutOf(id: string | null): ContainerLayout | null {
  if (!id) return null
  const el = byId.value.get(id)
  return el?.type === 'container' ? (el.props.layout ?? null) : null
}

function pin(el: DesignerElement) {
  el.anchorMin = { x: 0, y: 1 }
  el.anchorMax = { x: 0, y: 1 }
}

/** Gives an element that size, where it is now. */
function holdSize(el: DesignerElement, rect: Rect) {
  const parent = (el.parentId && rectOf(el.parentId)) || rootRect(canvas)
  pin(el)
  Object.assign(el, offsetsForRect(el, parent, rect))
}

/** Turns an element into a row or column, or back. What is inside keeps the size it has, and its place when it is turned off. */
export function setStack(id: string, stack: StackModifier | null) {
  const el = byId.value.get(id)
  if (!el) return
  const isSwitched = !el.modifiers?.stack !== !stack
  if (isSwitched) for (const { kid, rect } of childrenOf(id).map((kid) => ({ kid, rect: rectOf(kid.id) }))) if (rect && !kid.modifiers?.item?.ignore) holdSize(kid, rect)
  // Without a row there is no content to take a size from, so it stays as large as it is.
  const rect = rectOf(id)
  if (!stack && el.modifiers?.fit && rect) {
    const parent = (el.parentId && rectOf(el.parentId)) || rootRect(canvas)
    Object.assign(el, offsetsForRect(el, parent, rect))
  }
  update(id, { modifiers: stack ? { stack } : { stack: null, fit: null } })
  // The game only takes one of the two.
  if (stack && el.type === 'container' && el.props.layout) el.props = { ...el.props, layout: null }
}

/** Takes an element out of the row it is in, or puts it back. It stays where it is until something moves it. */
export function setIgnored(id: string, isIgnored: boolean) {
  const el = byId.value.get(id)
  const rect = rectOf(id)
  if (!el || !rect) return
  holdSize(el, rect)
  const { ignore: _, ...item } = el.modifiers?.item ?? {}
  setItem(id, isIgnored ? { ...item, ignore: true } : item)
}

/** An item that asks for nothing isn’t worth a component. */
export function setItem(id: string, item: ItemModifier) {
  const used = Object.fromEntries(Object.entries(item).filter(([, x]) => x)) as ItemModifier
  update(id, { modifiers: { item: Object.keys(used).length ? used : null } })
}

/** Slam `id`'s children into their layout slots, in tree (sibling) order. No-op without an active
 *  layout. Runs after every structural change — add, remove, reorder, reparent, duplicate, param
 *  edit — so slots are law: a hand-moved child snaps back on the next reflow. A TABS parent is the
 *  same idea with one slot: every page fills the content rect below the bar. */
export function applyContainerLayout(id: string | null) {
  if (!id) return
  const parent = byId.value.get(id)
  if (parent?.type === 'tabs') {
    const rect = tabsPageRect(parent.props)
    for (const kid of childrenOf(id)) Object.assign(kid, { anchorMin: { ...rect.anchorMin }, anchorMax: { ...rect.anchorMax }, offsetMin: { ...rect.offsetMin }, offsetMax: { ...rect.offsetMax } })
    // deleting/reordering pages can strand the active index past the end
    if (parent.props.activeTab >= childrenOf(id).length) parent.props.activeTab = Math.max(0, childrenOf(id).length - 1)
    return
  }
  // A stretched element has no size of its own there.
  if (parent?.modifiers?.stack) {
    for (const kid of childrenOf(id)) {
      const isStretched = kid.anchorMin.x !== kid.anchorMax.x || kid.anchorMin.y !== kid.anchorMax.y
      const rect = rectOf(kid.id)
      if (isStretched && rect && isInStack(kid)) holdSize(kid, rect)
    }
    return
  }
  const l = layoutOf(id)
  if (!l) return
  childrenOf(id).forEach((kid, i) => {
    const slot = layoutSlot(l, i)
    kid.anchorMin = { x: 0, y: 1 }
    kid.anchorMax = { x: 0, y: 1 }
    kid.offsetMin = slot.offsetMin
    kid.offsetMax = slot.offsetMax
  })
}

/** Add an empty page to a tab view (a container child; reflow slams it to the page rect) and show it. */
export function addTabPage(tabsId: string): DesignerElement | null {
  const tv = byId.value.get(tabsId)
  if (!tv || tv.type !== 'tabs') return null
  const page = createByType('container', tabsId)
  page.name = `Page ${childrenOf(tabsId).length + 1}`
  elements.value.push(page)
  applyContainerLayout(tabsId)
  tv.props.activeTab = childrenOf(tabsId).length - 1
  selectedIds.value = [page.id]
  return page
}

/** Add a switch button wired to a tab view. If every existing switch button lives in one container
 *  (the bar) the row is re-split equally to fit the newcomer; otherwise it lands just above the view.
 *  Buttons stay ordinary elements — restyle or move them freely afterwards. */
export function addTabButton(tabsId: string): DesignerElement | null {
  const tv = byId.value.get(tabsId)
  if (!tv || tv.type !== 'tabs') return null
  const siblings = elements.value.filter((e): e is DesignerElement & { type: 'button' } => e.type === 'button' && (e.props as ButtonProps).tabSwitch?.target === tabsId)
  const page = Math.min(siblings.length, Math.max(0, childrenOf(tabsId).length - 1))
  const barId = siblings.length && siblings.every((b) => b.parentId === siblings[0].parentId) ? siblings[0].parentId : null
  const btn = createByType('button', barId ?? tv.parentId)
  btn.name = `${tv.name} Tab ${siblings.length + 1}`
  if (btn.type === 'button') {
    btn.props.color = { r: 0.12, g: 0.13, b: 0.16, a: 1 }
    btn.props.tabSwitch = { target: tabsId, page }
    btn.props.activeColor = { r: 0.99, g: 0.35, b: 0.23, a: 1 }
  }
  if (barId) {
    // uniform default: equal horizontal split across the bar for the whole set
    const all = [...siblings, btn]
    const w = 1 / all.length
    all.forEach((b, i) => {
      b.anchorMin = { x: i * w, y: 0 }
      b.anchorMax = { x: (i + 1) * w, y: 1 }
      b.offsetMin = { x: i === 0 ? 0 : 1, y: 0 }
      b.offsetMax = { x: i === all.length - 1 ? 0 : -1, y: 0 }
    })
  } else {
    btn.anchorMin = { ...tv.anchorMin }
    btn.anchorMax = { ...tv.anchorMax }
    btn.offsetMin = { x: tv.offsetMin.x, y: tv.offsetMax.y + 2 }
    btn.offsetMax = { x: tv.offsetMin.x + 100, y: tv.offsetMax.y + 26 }
  }
  elements.value.push(btn)
  const label = createByType('text', btn.id)
  label.name = `${btn.name} Label`
  label.anchorMin = { x: 0, y: 0 }
  label.anchorMax = { x: 1, y: 1 }
  label.offsetMin = { x: 0, y: 0 }
  label.offsetMax = { x: 0, y: 0 }
  label.passthrough = true
  if (label.type === 'text') {
    label.props.text = `Page ${page + 1}`
    label.props.fontSize = 12
  }
  elements.value.push(label)
  selectedIds.value = [btn.id]
  return btn
}

// Bumped to ask the Inspector to focus + select its text field (e.g. from "Edit label text").
export const textEditSignal = ref(0)

export function requestTextEdit() {
  textEditSignal.value++
}

// Element being text-edited inline on the canvas (double-click). Store-level because the double-click
// can land on a container (button) while the editor opens on its caption CHILD — a different
// CanvasElement instance. One editor at a time; null when none.
export const inlineEditId = ref<string | null>(null)

/** All elements that share `id`'s group (so a canvas click can select them together), or just [id] when
 *  it isn't grouped. */
export function groupMembersOf(id: string): string[] {
  const g = byId.value.get(id)?.groupId
  if (!g) return [id]
  return elements.value.filter((e) => e.groupId === g).map((e) => e.id)
}

/** The element a click/drag should actually act on: climb out of any child flagged `passthrough` (a
 *  label filling its button) and out of tab view PAGES (full-bleed by design, so a click on an
 *  "empty" spot of a tab view would otherwise always hit the page and the view itself could never
 *  be grabbed or resized). Alt-click and the tree bypass this; page CONTENT is deeper and still
 *  hits normally. (Slotted layout children are NOT climbed: they select and resize normally — only
 *  their MOVE is blocked, with a hint; see CanvasElement.startMove.) */
export function surfaceOf(id: string): string {
  let cur = id
  let el = byId.value.get(cur)
  while (el?.parentId && (el.passthrough || byId.value.get(el.parentId)?.type === 'tabs')) {
    cur = el.parentId
    el = byId.value.get(cur)
  }
  return cur
}

/** The selected ids that aren't nested inside another selected id — the top-level "roots" to group. */
function selectionRoots(): string[] {
  const sel = new Set(selectedIds.value)
  return selectedIds.value.filter((id) => {
    let p = byId.value.get(id)?.parentId ?? null
    while (p) {
      if (sel.has(p)) return false
      p = byId.value.get(p)?.parentId ?? null
    }
    return true
  })
}

export const canGroup = computed(() => selectionRoots().length > 1)

export const selectionHasGroup = computed(() => selectedIds.value.some((id) => !!byId.value.get(id)?.groupId))

/** Tag the selected top-level elements with a shared `groupId` so they select and move as one. */
export function groupSelection() {
  const roots = selectionRoots()
  if (roots.length < 2) return
  const gid = nextId().id
  for (const id of roots) {
    const el = byId.value.get(id)
    if (el) el.groupId = gid
  }
  selectedIds.value = roots
}

/** Remove the group tag from every member of `id`'s group. */
export function ungroup(id: string) {
  const g = byId.value.get(id)?.groupId
  if (!g) return
  for (const el of elements.value) if (el.groupId === g) delete el.groupId
}

/** Ungroup every group represented in the current selection (the Ungroup command / Ctrl+Shift+G). */
export function ungroupSelection() {
  const gids = new Set(selectedIds.value.map((id) => byId.value.get(id)?.groupId).filter((g): g is string => !!g))
  if (!gids.size) return
  for (const el of elements.value) if (el.groupId && gids.has(el.groupId)) delete el.groupId
}

/** Align each selected element within its parent (keeping size + anchors), on one axis or centred. */
type AlignMode = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom'

export function alignSelection(mode: AlignMode) {
  for (const id of selectedIds.value) {
    const el = byId.value.get(id)
    if (!el || isInStack(el)) continue
    const pr = el.parentId ? rectOf(el.parentId) : rootRect(canvas)
    const er = rectOf(id)
    if (!pr || !er) continue
    const offsetMin = { ...el.offsetMin }
    const offsetMax = { ...el.offsetMax }
    if (mode === 'left' || mode === 'centerH' || mode === 'right') {
      const left = mode === 'left' ? pr.x : mode === 'right' ? pr.x + pr.w - er.w : pr.x + (pr.w - er.w) / 2
      const o = offsetsForAxis(el, pr, 'x', left, er.w)
      offsetMin.x = o.min
      offsetMax.x = o.max
    } else {
      // CUI y is up: 'top' pins the element's top edge to the parent's top.
      const bottom = mode === 'bottom' ? pr.y : mode === 'top' ? pr.y + pr.h - er.h : pr.y + (pr.h - er.h) / 2
      const o = offsetsForAxis(el, pr, 'y', bottom, er.h)
      offsetMin.y = o.min
      offsetMax.y = o.max
    }
    update(id, { offsetMin, offsetMax })
  }
}

/** Place each selected element in its parent, inset by `pad` px. `pad` is anchor-aware "padding" — there
 *  is no real CUI padding, so it just writes offsets: a STRETCHED axis is inset on both sides (works even
 *  when the element fills its parent); a PINNED axis is positioned by h/v and pushed `pad` off that edge;
 *  a CENTERED placement ignores pad. Keeps size + anchors. */
type HPlace = 'left' | 'center' | 'right'

type VPlace = 'top' | 'middle' | 'bottom'

export function snapSelection(h: HPlace, v: VPlace, pad = 0) {
  for (const id of selectedIds.value) {
    const el = byId.value.get(id)
    if (!el || isInStack(el)) continue
    const pr = el.parentId ? rectOf(el.parentId) : rootRect(canvas)
    const er = rectOf(id)
    if (!pr || !er) continue
    const offsetMin = { ...el.offsetMin }
    const offsetMax = { ...el.offsetMax }
    if (el.anchorMin.x !== el.anchorMax.x) {
      offsetMin.x = pad // stretched → inset both sides
      offsetMax.x = -pad
    } else {
      const left = h === 'left' ? pr.x + pad : h === 'right' ? pr.x + pr.w - er.w - pad : pr.x + (pr.w - er.w) / 2
      const o = offsetsForAxis(el, pr, 'x', left, er.w)
      offsetMin.x = o.min
      offsetMax.x = o.max
    }
    if (el.anchorMin.y !== el.anchorMax.y) {
      offsetMin.y = pad
      offsetMax.y = -pad
    } else {
      const bottom = v === 'bottom' ? pr.y + pad : v === 'top' ? pr.y + pr.h - er.h - pad : pr.y + (pr.h - er.h) / 2
      const o = offsetsForAxis(el, pr, 'y', bottom, er.h)
      offsetMin.y = o.min
      offsetMax.y = o.max
    }
    update(id, { offsetMin, offsetMax })
  }
}

// Every prop key across all element types (container has none). The shared keys (color, text, font…)
// have identical types in every element module, so the intersection is well-formed — and a typo'd or
// unknown key in an inspector setter is a compile error instead of a silently dropped patch.
type AnyElementProps = PanelProps & TextProps & ButtonProps & InputProps & CountdownProps & ContainerProps & TabsProps

type ElementPatch = Partial<Pick<DesignerElement, 'name' | 'anchorMin' | 'anchorMax' | 'offsetMin' | 'offsetMax' | 'passthrough'>> & {
  // A modifier key set to null/false clears it (merged in, then falsy keys are pruned).
  modifiers?: { [K in keyof ElementModifiers]?: ElementModifiers[K] | null }
  // Accept any prop from any element type; the inspector only sends fields valid for the
  // selected element, so a panel never receives text props and vice-versa.
  props?: Partial<AnyElementProps>
}

export function update(id: string, patch: ElementPatch) {
  const el = byId.value.get(id)
  if (!el) return
  if (patch.name !== undefined) el.name = patch.name
  if (patch.anchorMin) el.anchorMin = patch.anchorMin
  if (patch.anchorMax) el.anchorMax = patch.anchorMax
  if (patch.offsetMin) el.offsetMin = patch.offsetMin
  if (patch.offsetMax) el.offsetMax = patch.offsetMax
  if (patch.passthrough !== undefined) el.passthrough = patch.passthrough
  if (patch.modifiers) {
    // Merge the sent key(s), then prune falsy ones so `?.modifier` checks + emit stay clean; an empty
    // set collapses back to undefined so an element with no modifiers emits byte-identically.
    const merged = { ...el.modifiers, ...patch.modifiers } as Record<string, unknown>
    for (const k of Object.keys(merged)) if (!merged[k]) delete merged[k]
    el.modifiers = Object.keys(merged).length ? (merged as ElementModifiers) : undefined
  }
  if (patch.props) {
    el.props = { ...(el.props as AnyElementProps), ...patch.props }
    if ('layout' in patch.props || el.type === 'tabs') applyContainerLayout(id) // layout/tabs param edits re-slot immediately
  }
}

export function setCanvas(patch: Partial<CanvasConfig>) {
  Object.assign(canvas, patch)
}

/** Nudge all selected elements by a CUI-px delta (arrow keys). */
export function nudge(dx: number, dy: number) {
  for (const id of selectedIds.value) {
    const el = byId.value.get(id)
    if (!el || isInStack(el)) continue
    el.offsetMin = { x: el.offsetMin.x + dx, y: el.offsetMin.y + dy }
    el.offsetMax = { x: el.offsetMax.x + dx, y: el.offsetMax.y + dy }
  }
}

/** Render order = array order among siblings. Move to end => drawn last => on top. */
export function bringToFront(id: string) {
  const i = elements.value.findIndex((e) => e.id === id)
  if (i < 0) return
  const [el] = elements.value.splice(i, 1)
  elements.value.push(el)
}

export function sendToBack(id: string) {
  const i = elements.value.findIndex((e) => e.id === id)
  if (i < 0) return
  const [el] = elements.value.splice(i, 1)
  elements.value.unshift(el)
}

/** Deep-clone an element and its subtree with fresh ids; returns the new root id. */
function cloneSubtree(id: string): string | null {
  const src = byId.value.get(id)
  if (!src) return null
  const subtree = [src, ...descendantIds(id).map((d) => byId.value.get(d)!)]
  const idMap = new Map<string, string>()
  const clones: DesignerElement[] = subtree.map((el) => {
    const { id: nid } = nextId()
    idMap.set(el.id, nid)
    return {
      ...el,
      id: nid,
      name: `${el.name} copy`,
      anchorMin: { ...el.anchorMin },
      anchorMax: { ...el.anchorMax },
      offsetMin: { ...el.offsetMin },
      offsetMax: { ...el.offsetMax },
      props: definitionOf(el).cloneProps(el),
      // Objects, so the copy needs its own.
      bindings: el.bindings ? { ...el.bindings } : el.bindings,
      repeat: el.repeat ? { ...el.repeat } : el.repeat,
      itemBindings: el.itemBindings ? { ...el.itemBindings } : el.itemBindings,
      modifiers: el.modifiers ? copy(el.modifiers) : el.modifiers,
    } as DesignerElement
  })
  clones.forEach((c, i) => {
    const origParent = subtree[i].parentId
    c.parentId = origParent && idMap.has(origParent) ? idMap.get(origParent)! : origParent
  })
  const root = clones[0]
  root.offsetMin = { x: root.offsetMin.x + 16, y: root.offsetMin.y - 16 }
  root.offsetMax = { x: root.offsetMax.x + 16, y: root.offsetMax.y - 16 }
  elements.value.push(...clones)
  applyContainerLayout(root.parentId) // a copy dropped into a layout container takes the next slot
  return root.id
}

export function duplicate(id: string) {
  const nid = cloneSubtree(id)
  if (nid) selectedIds.value = [nid]
}

export function duplicateSelected() {
  const newIds = selectedIds.value.map((id) => cloneSubtree(id)).filter((x): x is string => !!x)
  if (newIds.length) selectedIds.value = newIds
}

/** Make an element fill its parent on the given axis/axes (stretch + zero offsets). */
export function fill(id: string, mode: 'both' | 'x' | 'y' = 'both') {
  const el = byId.value.get(id)
  if (!el || isInStack(el)) return
  if (mode === 'both' || mode === 'x') {
    el.anchorMin = { ...el.anchorMin, x: 0 }
    el.anchorMax = { ...el.anchorMax, x: 1 }
    el.offsetMin = { ...el.offsetMin, x: 0 }
    el.offsetMax = { ...el.offsetMax, x: 0 }
  }
  if (mode === 'both' || mode === 'y') {
    el.anchorMin = { ...el.anchorMin, y: 0 }
    el.anchorMax = { ...el.anchorMax, y: 1 }
    el.offsetMin = { ...el.offsetMin, y: 0 }
    el.offsetMax = { ...el.offsetMax, y: 0 }
  }
}
