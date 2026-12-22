<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ResizeEdge } from '../model/geometry'
import { boxOf, hasText, paintOf, repeatedBoxes, rowsOf, visibleChildren, type Box } from '../model/paint'
import type { DesignerElement } from '../model/types'
import { byId, childrenOf, dataSources, isSelected, openContextMenu, select, selectedId } from '../state/document'
import { elementsUnder, useElementDrag } from '../state/drag'
import { inlineEditId, update } from '../state/edit'
import { paintContext } from '../state/paintContext'
import { repeatSourceOf } from '../state/sources'
import ElementPaint from './ElementPaint.vue'

/** `scale` is how many pixels on this page one pixel of the game takes. */
const props = defineProps<{ element: DesignerElement; parentW: number; parentH: number; scale: number }>()

const { isBlocked, startMove, startResize } = useElementDrag(
  () => props.element,
  () => props.scale
)

const box = computed(() => boxOf(props.element, props.parentW, props.parentH))
const place = ({ x, y, w, h }: Box) => ({ left: `${x * props.scale}px`, top: `${y * props.scale}px`, width: `${w * props.scale}px`, height: `${h * props.scale}px` })

// Inside a repeated template the real elements show the first row.
const paint = computed(() => paintOf(props.element, paintContext, props.element.itemBindings ? repeatSourceOf(props.element.id)?.items[0] : undefined))
const children = computed(() => visibleChildren(props.element, childrenOf))
const repeated = computed(() => repeatedBoxes(props.element, box.value, childrenOf, paintContext))
const rowCount = computed(() => rowsOf(props.element, dataSources.value)?.length)
const scroll = computed(() => (props.element.type === 'container' && props.element.props.layout?.scroll) || null)

const isOnlySelected = computed(() => selectedId.value === props.element.id)

/** The part of the parent this element is held to, seen from the element itself. */
const anchors = computed(() => {
  const { offsetMin, offsetMax } = props.element
  const { w, h } = box.value
  const left = -offsetMin.x * props.scale
  const right = (w - offsetMax.x) * props.scale
  const top = offsetMax.y * props.scale
  const bottom = (h + offsetMin.y) * props.scale
  return {
    area: { left: `${Math.min(left, right)}px`, top: `${Math.min(top, bottom)}px`, width: `${Math.abs(right - left)}px`, height: `${Math.abs(bottom - top)}px` },
    corners: [left, right].flatMap((x) => [top, bottom].map((y) => ({ left: `${x}px`, top: `${y}px` }))),
  }
})

const EDGES: ResizeEdge[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

function onContextMenu(e: MouseEvent) {
  let el: DesignerElement | undefined = props.element
  while (el?.passthrough && el.parentId) el = byId.value.get(el.parentId)
  openContextMenu(el?.id ?? props.element.id, e.clientX, e.clientY, elementsUnder(e.clientX, e.clientY))
}

// ---------- Editing text in place ----------

const editor = ref<HTMLTextAreaElement | null>(null)
const isEditing = computed(() => inlineEditId.value === props.element.id)

watch(isEditing, async (on) => {
  if (!on) return
  await nextTick()
  editor.value?.focus()
  editor.value?.select()
})

function onDoubleClick() {
  const el = props.element
  // A button that switches tabs shows its page, also when the click lands on its caption.
  const button = el.type === 'button' ? el : el.passthrough && el.parentId ? byId.value.get(el.parentId) : undefined
  if (button?.type === 'button' && button.props.tabSwitch) return update(button.props.tabSwitch.target, { props: { activeTab: button.props.tabSwitch.page } })

  const target = hasText(el) ? el : childrenOf(el.id).find((x) => x.type === 'text')
  if (!target || target.bindings?.text || target.itemBindings?.text) return
  select(target.id)
  inlineEditId.value = target.id
}

function finishEdit() {
  if (!isEditing.value) return
  if (editor.value) update(props.element.id, { props: { text: editor.value.value } })
  inlineEditId.value = null
}

function onEditorKey(e: KeyboardEvent) {
  e.stopPropagation()
  if (e.key === 'Escape') inlineEditId.value = null
  if (e.key !== 'Enter' || e.shiftKey) return
  e.preventDefault()
  finishEdit()
}
</script>

<template>
  <div class="element" :class="{ selected: isSelected(element.id) }" :style="place(box)" :data-element-id="element.id" @pointerdown="startMove($event)" @dblclick.stop="onDoubleClick" @contextmenu.prevent.stop="onContextMenu">
    <ElementPaint v-if="!isEditing" :paint="paint" :scale="scale" />
    <textarea
      v-else
      ref="editor"
      :aria-label="`Text of ${element.name}`"
      :style="{ ...paint.textStyle, fontSize: `${paint.fontSize * scale}px` }"
      :value="paint.text ?? ''"
      spellcheck="false"
      @pointerdown.stop
      @dblclick.stop
      @keydown="onEditorKey"
      @blur="finishEdit"
    />

    <div class="children" :class="{ clips: scroll }">
      <CanvasElement v-for="child in children" :key="child.id" :element="child" :parent-w="box.w" :parent-h="box.h" :scale="scale" />
      <div v-for="row in repeated" :key="row.key" class="repeated" :style="place(row)"><ElementPaint :paint="row.paint" :scale="scale" /></div>
    </div>

    <div v-if="scroll && scroll !== 'horizontal'" class="scrollbar vertical" />
    <div v-if="scroll && scroll !== 'vertical'" class="scrollbar horizontal" />
    <!-- After the children, because the game draws borders over them too. -->
    <div v-if="paint.border" class="border" :style="{ boxShadow: `inset 0 0 0 ${paint.border.width * scale}px ${paint.border.color}` }" />

    <span v-if="rowCount" class="rows">{{ rowCount }} rows</span>
    <template v-if="isOnlySelected">
      <span class="name" title="Drag to move it" @pointerdown="startMove($event, true)">{{ element.name }}</span>
      <div class="anchor-area" :style="anchors.area" />
      <span v-for="(corner, i) in anchors.corners" :key="i" class="anchor" :style="corner" />
      <span v-for="edge in EDGES" :key="edge" class="handle" :class="edge" @pointerdown="startResize($event, edge)" />
    </template>
    <p v-if="isBlocked" class="note">The container places this one. Change the order in the element list, or the gaps in the container’s properties.</p>
  </div>
</template>

<style scoped>
.element {
  position: absolute;
  outline: 1px solid rgb(255 255 255 / calc(0.12 * var(--design-opacity, 1)));
  touch-action: none;
  user-select: none;
}

.element.selected {
  z-index: 1;
  outline: 1.5px solid var(--ember);
}

.children {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.children > .element {
  pointer-events: auto;
}

.clips {
  overflow: hidden;
}

.repeated {
  position: absolute;
  outline: 1px dashed rgb(255 255 255 / calc(0.18 * var(--design-opacity, 1)));
}

textarea {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  outline: 1px dashed var(--ember);
  background: rgb(0 0 0 / 0.4);
  line-height: 1.1;
  resize: none;
}

.border {
  position: absolute;
  inset: 0;
  opacity: var(--design-opacity, 1);
  pointer-events: none;
}

.scrollbar {
  position: absolute;
  border-radius: 2px;
  background: rgb(255 255 255 / calc(0.16 * var(--design-opacity, 1)));
  pointer-events: none;
}

.scrollbar.vertical {
  inset: 2px 1px 2px auto;
  width: 4px;
}

.scrollbar.horizontal {
  inset: auto 2px 1px;
  height: 4px;
}

.name,
.rows {
  position: absolute;
  bottom: 100%;
  left: -1.5px;
  padding: 0 6px;
  border-radius: 2px 2px 0 0;
  background: var(--ember-deep);
  color: #fff;
  font-size: 11.5px;
  line-height: 18px;
  white-space: nowrap;
  cursor: move;
}

.rows {
  pointer-events: none;
  right: 0;
  left: auto;
  background: var(--raised);
  color: var(--muted);
}

.anchor-area {
  position: absolute;
  z-index: 1;
  border: 1px dashed var(--info);
  opacity: 0.8;
  pointer-events: none;
}

.anchor {
  position: absolute;
  z-index: 2;
  width: 8px;
  height: 8px;
  background: var(--info);
  translate: -50% -50%;
  rotate: 45deg;
  pointer-events: none;
}

.handle {
  position: absolute;
  z-index: 2;
  width: 9px;
  height: 9px;
  border: 1.5px solid var(--ember-deep);
  border-radius: 1px;
  background: #fff;
}

/* A larger area to grab than what is drawn. */
.handle::after {
  content: '';
  position: absolute;
  inset: -5px;
}

.nw {
  top: -5px;
  left: -5px;
  cursor: nwse-resize;
}

.n {
  top: -5px;
  left: calc(50% - 4.5px);
  cursor: ns-resize;
}

.ne {
  top: -5px;
  right: -5px;
  cursor: nesw-resize;
}

.e {
  top: calc(50% - 4.5px);
  right: -5px;
  cursor: ew-resize;
}

.se {
  right: -5px;
  bottom: -5px;
  cursor: nwse-resize;
}

.s {
  bottom: -5px;
  left: calc(50% - 4.5px);
  cursor: ns-resize;
}

.sw {
  bottom: -5px;
  left: -5px;
  cursor: nesw-resize;
}

.w {
  top: calc(50% - 4.5px);
  left: -5px;
  cursor: ew-resize;
}

.note {
  position: absolute;
  bottom: calc(100% + 22px);
  left: 0;
  z-index: 3;
  width: 270px;
  padding: 8px 11px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  font-size: 13px;
  line-height: 1.45;
  pointer-events: none;
}
</style>
