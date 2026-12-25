<script setup lang="ts">
import { ChevronDown, ChevronUp, Ellipsis, PanelLeft, PanelRight, PictureInPicture2, X } from '@lucide/vue'
import { type Component, computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { TITLE, type WindowId, type Workspace } from './workspace'

const props = defineProps<{ id: WindowId; title: string; /** The key that opens it, or picks what it is about. */ hotkey?: string; workspace: Workspace }>()
const { workspace } = props
const state = workspace.get(props.id)
const box = computed(() => workspace.boxes.value.get(props.id))
const isFloating = computed(() => state.place === 'float' || workspace.dragged.value === props.id)
/** A drawer has no title of its own: its first row says enough, and leaves room for the buttons. */
const isBare = computed(() => props.id === 'prefabs' && state.place === 'bottom' && !isFloating.value && !state.isCollapsed)

const inner = useTemplateRef('inner')
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ borderBoxSize: [size] }]) => size.blockSize && workspace.tall.set(props.id, Math.ceil(size.blockSize) + 1))
watch(inner, (element) => {
  observer?.disconnect()
  if (element) observer?.observe(element)
})

// ---------- What the three dots open ----------

const dots = useTemplateRef('dots')
const list = useTemplateRef('list')
const isListOpen = ref(false)
const WIDE = 188
const LINE = 28
interface Choice {
  name: string
  icon: Component
  run: () => void
}
const choices = computed<Choice[]>(() => {
  const isToLeft = workspace.otherSide(props.id) === 'left'
  const fold = { name: state.isCollapsed ? 'Unfold it' : 'Fold it', icon: state.isCollapsed ? ChevronDown : ChevronUp, run: () => (state.isCollapsed = !state.isCollapsed) }
  const close = { name: 'Close', icon: X, run: () => workspace.close(props.id) }
  if (workspace.isNarrow.value) return [fold, close]
  return [
    fold,
    { name: isToLeft ? 'Put it on the left' : 'Put it on the right', icon: isToLeft ? PanelLeft : PanelRight, run: () => workspace.moveOver(props.id) },
    { name: isFloating.value ? 'Back to its place' : 'A window of its own', icon: PictureInPicture2, run: () => workspace.toggleFloat(props.id) },
    close,
  ]
})
/** Below the dots, or above them near the bottom of the screen. */
const listPlace = computed(() => {
  if (!box.value) return {}
  const { x, y, width } = box.value
  const tall = choices.value.length * LINE + 10
  const below = y + TITLE - 2
  return { left: `${Math.max(4, x + width - WIDE - 4)}px`, top: `${below + tall > workspace.area.height ? y - tall : below}px`, width: `${WIDE}px` }
})

async function toggleList() {
  isListOpen.value = !isListOpen.value
  if (!isListOpen.value) return
  await nextTick()
  list.value?.focus({ preventScroll: true })
}

function closeList() {
  isListOpen.value = false
  dots.value?.focus({ preventScroll: true })
}

function step(by: number) {
  const all = [...list.value!.querySelectorAll<HTMLElement>('button')]
  const at = all.indexOf(document.activeElement as HTMLElement)
  all.at(at < 0 ? (by > 0 ? 0 : -1) : (at + by) % all.length)?.focus()
}

const away = (event: Event) => isListOpen.value && !list.value?.contains(event.target as Node) && !dots.value?.contains(event.target as Node) && (isListOpen.value = false)
onMounted(() => addEventListener('pointerdown', away, true))
onBeforeUnmount(() => {
  removeEventListener('pointerdown', away, true)
  observer?.disconnect()
})

// ---------- Moving it ----------

/** Follows the pointer until it is let go. */
function follow(event: PointerEvent, onMove: (x: number, y: number) => void, onEnd: (isCancelled: boolean) => void) {
  const target = event.currentTarget as HTMLElement
  const area = target.closest('.workspace')!.getBoundingClientRect()
  target.setPointerCapture(event.pointerId)
  const move = (e: PointerEvent) => onMove(e.clientX - area.left, e.clientY - area.top)
  const end = (isCancelled: boolean) => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
    target.removeEventListener('pointercancel', cancel)
    removeEventListener('keydown', key, true)
    onEnd(isCancelled)
  }
  const up = () => end(false)
  const cancel = () => end(true)
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopImmediatePropagation()
    end(true)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', cancel)
  addEventListener('keydown', key, true)
}

function drag(event: PointerEvent) {
  if (event.button !== 0 || workspace.isNarrow.value) return
  const area = (event.currentTarget as HTMLElement).closest('.workspace')!.getBoundingClientRect()
  const start = { x: event.clientX - area.left, y: event.clientY - area.top }
  let from = { ...box.value! }
  const before = { ...state }
  let isMoving = false
  follow(event, (x, y) => {
    if (!isMoving && Math.hypot(x - start.x, y - start.y) < 4) return
    if (!isMoving) {
      workspace.grab(props.id, start.x)
      if (state.place !== 'float') from = { ...from, x: state.x }
    }
    isMoving = true
    workspace.move(from.x + x - start.x, Math.max(0, from.y + y - start.y), { x, y })
  }, (isCancelled) => {
    if (!isMoving) return
    workspace.release(isCancelled)
    if (isCancelled) Object.assign(state, before)
  })
}

/** The first row of a drawer moves it, where nothing else is in it. */
function dragHead(event: PointerEvent) {
  const target = event.target as HTMLElement
  if (isBare.value && target.closest('.head') && !target.closest('button, input, select, a, label')) drag(event)
}

function resize(event: PointerEvent) {
  const from = { ...box.value! }
  follow(event, (x, y) => {
    state.width = Math.max(200, x - from.x)
    state.height = Math.max(120, y - from.y)
  }, () => {})
}
</script>

<template>
  <section v-if="box" class="dock-window" :data-window="id" :class="{ floating: isFloating, bare: isBare, narrow: workspace.isNarrow.value }" :data-side="isFloating ? undefined : state.place" :aria-label="title" :style="{ transform: `translate(${box.x}px, ${box.y}px)`, width: `${box.width}px`, height: `${box.height}px`, zIndex: isFloating ? 10 + state.z : 2 }" @pointerdown.capture="workspace.raise(id)">
    <header :style="{ height: `${TITLE}px` }" @pointerdown="drag" @dblclick="state.isCollapsed = !state.isCollapsed">
      <h2 v-if="!isBare" title="Drag it to another side or out onto the map. Double click folds it">{{ title }}<small v-if="hotkey">{{ hotkey }}</small></h2>
      <slot v-if="!isBare" name="actions" />
      <button ref="dots" type="button" class="act" aria-haspopup="menu" :aria-expanded="isListOpen" :aria-label="`Move or fold ${title}`" title="Fold it, move it or make it a window of its own" @pointerdown.stop @dblclick.stop @click="toggleList"><Ellipsis :size="16" /></button>
      <button v-if="id !== 'tool' || isFloating || workspace.isNarrow.value" type="button" class="act" :aria-label="`Close ${title}`" title="Close" @pointerdown.stop @dblclick.stop @click="workspace.close(id)"><X :size="16" /></button>
    </header>
    <div v-show="!state.isCollapsed" class="content" @pointerdown="dragHead"><div ref="inner" class="inner"><slot /></div></div>
    <span v-if="isFloating && !state.isCollapsed" class="corner" @pointerdown.stop="resize" />
  </section>
  <div v-if="box && isListOpen" ref="list" class="choices-list" role="menu" tabindex="-1" :aria-label="title" :style="listPlace" @keydown.esc.stop="closeList" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)">
    <button v-for="x in choices" :key="x.name" type="button" role="menuitem" @click="(x.run(), (isListOpen = false))"><component :is="x.icon" :size="15" /> {{ x.name }}</button>
  </div>
</template>

<style scoped>
.dock-window {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 0 solid var(--edge);
  background: var(--glass);
  backdrop-filter: var(--frost);
  contain: strict;
  container-type: inline-size;
}

.dock-window[data-side='left'] {
  border-width: 0 1px 1px 0;
}

.dock-window[data-side='right'] {
  border-width: 0 0 1px 1px;
}

.dock-window[data-side='bottom'],
.dock-window.narrow {
  border-width: 1px 0 0;
}

.floating {
  border-width: 1px;
  border-color: var(--line-strong);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.55);
}

header {
  display: flex;
  flex: none;
  align-items: center;
  padding: 0 4px 0 11px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

header:active {
  cursor: grabbing;
}

.bare > header {
  position: absolute;
  z-index: 2;
  top: 1px;
  right: 0;
  padding: 0 5px 0 0;
}

.bare > .content {
  --dots: 62px;
}

h2 {
  flex: 1;
  overflow: hidden;
  font-size: 13.5px;
  font-weight: 700;
  line-height: 32px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

h2 small {
  margin-left: 7px;
  color: var(--faint);
  font-size: 11.5px;
  font-weight: 450;
}

.act {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  color: var(--faint);
}

.act:hover,
.act[aria-expanded='true'] {
  background: var(--hover);
  color: var(--text);
}

.content {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  scrollbar-width: thin;
  scrollbar-color: #55584d transparent;
}

/* As wide with a scrollbar as without one. It lies in the margin at the right, so nothing moves when it comes. */
.inner {
  width: 100cqw;
}

/* Those that take all the room there is fill it, the others are as tall as what is in them. */
.dock-window:is([data-window='objects'], [data-window='places'], [data-window='prefabs'], [data-window='clothes'], [data-window='keys']) .inner {
  height: 100%;
}

.corner {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  background: linear-gradient(135deg, transparent 55%, var(--faint) 55%, var(--faint) 65%, transparent 65%, transparent 78%, var(--faint) 78%, var(--faint) 88%, transparent 88%);
  cursor: nwse-resize;
  touch-action: none;
}

.choices-list {
  position: absolute;
  z-index: 60;
  padding: 4px;
  border: 1px solid var(--edge);
  outline: none;
  background: var(--glass);
  backdrop-filter: var(--frost);
}

.choices-list button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  text-align: left;
}

.choices-list button:hover,
.choices-list button:focus-visible {
  outline: none;
  background: var(--hover);
}

.choices-list svg {
  color: var(--muted);
}
</style>
