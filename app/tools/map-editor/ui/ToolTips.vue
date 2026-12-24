<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import ToolPicture from './ToolPicture.vue'

/**
 * The tooltips of the whole editor. They are read from `title`, where a key in brackets at the end stands out: "Save the map file (Ctrl S)".
 * Tools add `data-tip` with their name and `data-picture` for a small moving picture.
 * They come quicker than the browser's own, and at once from one button to the next.
 */
const props = defineProps<{ area: HTMLElement | null }>()

interface Shown {
  name: string
  text: string
  key: string
  picture: string
}

const WAIT = 420
/** For so long after the last one, the next comes at once (ms). */
const WARM = 450

const shown = ref<Shown | null>(null)
const place = ref({ left: '0px', top: '0px' })
const box = useTemplateRef('box')
let target: HTMLElement | null = null
let title = ''
let timer: ReturnType<typeof setTimeout> | undefined
let hiddenAt = -WARM

function take(from: HTMLElement) {
  title = from.title
  // Or the browser shows its own on top. It goes back when the pointer leaves, as screen readers use it too.
  from.removeAttribute('title')
  target = from
}

function letGo() {
  clearTimeout(timer)
  if (target && title && !target.title) target.title = title
  target = null
  if (shown.value) hiddenAt = performance.now()
  shown.value = null
}

async function show() {
  if (!target?.isConnected) return letGo()
  const found = title.match(/^([\s\S]*?) \(([^()]{1,18})\)(\.?[\s\S]*)$/)
  // Numbers and the like in brackets aren't keys.
  const isKey = !!found && /^(Ctrl |Shift |Alt )*(Del|End|Home|Esc|Enter|Tab|Space|F\d+|.)$/.test(found[2])
  shown.value = { name: target.dataset.tip ?? '', text: isKey ? found[1] + found[3] : title, key: isKey ? found[2] : '', picture: target.dataset.picture ?? '' }
  await nextTick()
  if (!target || !box.value) return
  const at = target.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = box.value
  // Beside the tools, or it would cover the next one.
  if (target.closest('.strip') && innerWidth > 719) {
    place.value = { left: `${Math.round(at.right + 7)}px`, top: `${Math.round(Math.max(6, Math.min(innerHeight - height - 6, at.top + at.height / 2 - height / 2)))}px` }
    return
  }
  const left = Math.max(6, Math.min(innerWidth - width - 6, at.left + at.width / 2 - width / 2))
  const below = at.bottom + 7
  place.value = { left: `${Math.round(left)}px`, top: `${Math.round(below + height > innerHeight - 4 ? at.top - height - 7 : below)}px` }
}

function onOver(event: Event) {
  const from = (event.target as Element).closest?.<HTMLElement>('[title]')
  if (target && (target === from || target.contains(event.target as Node))) {
    // What it says can change under the pointer.
    if (from === target) {
      title = target.title
      target.removeAttribute('title')
      if (shown.value) void show()
    }
    return
  }
  letGo()
  if (!from?.title || (event as PointerEvent).pointerType === 'touch') return
  // A click focuses too, and its tooltip has been read.
  if (event.type === 'focusin' && !from.matches(':focus-visible')) return
  take(from)
  timer = setTimeout(show, performance.now() - hiddenAt < WARM ? 0 : WAIT)
}

const onOut = (event: PointerEvent) => target && !target.contains(event.relatedTarget as Node | null) && letGo()
/** Pressed is understood. It stays away until the pointer comes back. */
function onPress() {
  letGo()
  hiddenAt = -WARM
}

onMounted(() => {
  const { area } = props
  area?.addEventListener('pointerover', onOver)
  area?.addEventListener('focusin', onOver)
  area?.addEventListener('focusout', letGo)
  area?.addEventListener('pointerout', onOut)
  area?.addEventListener('pointerdown', onPress, true)
  addEventListener('keydown', onPress, true)
})
onBeforeUnmount(() => {
  letGo()
  removeEventListener('keydown', onPress, true)
})
</script>

<template>
  <div v-if="shown" ref="box" class="tooltip" :class="{ rich: shown.name }" :style="place" aria-hidden="true">
    <ToolPicture v-if="shown.picture" :tool="shown.picture" />
    <p v-if="shown.name" class="name"><strong>{{ shown.name }}</strong><kbd v-if="shown.key">{{ shown.key }}</kbd></p>
    <p class="text">{{ shown.text }}<kbd v-if="shown.key && !shown.name">{{ shown.key }}</kbd></p>
  </div>
</template>

<style scoped>
.tooltip {
  position: fixed;
  z-index: 120;
  max-width: 270px;
  padding: 5px 9px;
  border: 1px solid var(--line-strong);
  background: #191a16;
  box-shadow: 0 6px 22px rgb(0 0 0 / 0.5);
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.4;
  pointer-events: none;
}

.rich {
  width: 216px;
  padding: 7px 10px 9px;
}

.text {
  overflow-wrap: break-word;
  white-space: pre-line;
}

.name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 5px;
  font-size: 13.5px;
}

.rich .text {
  color: var(--muted);
}

kbd {
  margin-left: 8px;
  padding: 1px 6px;
  background: var(--raised);
  color: var(--listed);
  font: inherit;
  font-size: 11.5px;
  font-weight: 620;
  white-space: nowrap;
}
</style>
