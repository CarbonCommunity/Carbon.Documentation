<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import AssetCard from './AssetCard.vue'
import AssetRow from './AssetRow.vue'
import type { SectionInfo } from './kinds'
import type { Thumbnails } from './thumbnails'

/** Draws only the cards that can be seen, out of tens of thousands. */
const props = defineProps<{ paths: string[]; section: SectionInfo; thumbnails: Thumbnails; selected: string; isLarge: boolean }>()
const emit = defineEmits<{ pick: [path: string] }>()

const GAP = 10
const SIDE = 22
const EXTRA_ROWS = 1

const root = useTemplateRef('root')
const top = ref(0)
const width = ref(0)
const height = ref(0)

const isWide = computed(() => ['prefab', 'model', 'material', 'font'].includes(props.section.id))
const side = computed(() => (width.value < 600 ? 14 : SIDE))
const columns = computed(() => {
  if (props.section.isList) return 1
  const least = props.isLarge ? (isWide.value ? 270 : 210) : isWide.value ? 176 : 124
  return Math.max(2, Math.floor((width.value - side.value * 2 + GAP) / (least + GAP)))
})
const cardWidth = computed(() => (width.value - side.value * 2 - GAP * (columns.value - 1)) / columns.value)
const pictureHeight = computed(() => Math.round(cardWidth.value * (isWide.value ? 0.75 : 1)))
const gap = computed(() => (props.section.isList ? 2 : GAP))
const rowHeight = computed(() => (props.section.isList ? 50 : pictureHeight.value + 36) + gap.value)
const rowCount = computed(() => Math.ceil(props.paths.length / columns.value))
const first = computed(() => Math.max(0, Math.min(rowCount.value - 1, Math.floor(top.value / rowHeight.value) - EXTRA_ROWS)))
const last = computed(() => Math.min(rowCount.value, Math.ceil((top.value + height.value) / rowHeight.value) + EXTRA_ROWS))
const visible = computed(() => (width.value ? props.paths.slice(first.value * columns.value, last.value * columns.value) : []))

function measure() {
  const element = root.value!
  top.value = element.scrollTop
  width.value = element.clientWidth
  height.value = element.clientHeight
}

/** Has the row of a card in view, and nothing moves when it already is. */
function reveal(path: string) {
  const index = props.paths.indexOf(path)
  const element = root.value
  if (index < 0 || !element) return
  const start = Math.floor(index / columns.value) * rowHeight.value
  if (start < element.scrollTop) element.scrollTop = start
  else if (start + rowHeight.value > element.scrollTop + element.clientHeight) element.scrollTop = start + rowHeight.value - element.clientHeight
  measure()
}

async function focus(path: string) {
  reveal(path)
  await nextTick()
  root.value?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus({ preventScroll: true })
}

function onKey(event: KeyboardEvent) {
  const path = (event.target as HTMLElement).dataset.path
  const index = path ? props.paths.indexOf(path) : -1
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns.value, ArrowDown: columns.value }[event.key]
  if (index < 0 || !step || event.ctrlKey || event.altKey || event.metaKey) return
  event.preventDefault()
  const next = props.paths[index + step]
  if (!next) return
  if (props.selected) emit('pick', next)
  void focus(next)
}

let observer: ResizeObserver | undefined
onMounted(() => {
  measure()
  observer = new ResizeObserver(() => {
    const path = props.selected
    measure()
    // Another number of columns moves everything: what is selected stays in view.
    if (path) reveal(path)
  })
  observer.observe(root.value!)
  if (props.selected) reveal(props.selected)
})
onBeforeUnmount(() => observer?.disconnect())

defineExpose({
  focus,
  toStart() {
    if (root.value) root.value.scrollTop = 0
    if (props.selected) reveal(props.selected)
  },
})
</script>

<template>
  <div ref="root" class="scroller" @scroll.passive="measure" @keydown="onKey">
    <div class="space" :style="{ height: `${rowCount * rowHeight + 20}px` }">
      <ul :style="{ gap: `${gap}px`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, padding: `0 ${side}px`, transform: `translateY(${first * rowHeight}px)` }">
        <li v-for="path in visible" :key="path" :style="{ height: `${rowHeight - gap}px` }">
          <AssetRow v-if="section.isList" :path="path" :icon="section.icon" :is-sound="section.id === 'sound'" :is-selected="path === selected" @pick="$emit('pick', path)" />
          <AssetCard v-else :path="path" :section="section" :thumbnails="thumbnails" :picture-height="pictureHeight" :is-selected="path === selected" @pick="$emit('pick', path)" />
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.scroller {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  scrollbar-gutter: stable;
}

.space {
  overflow: hidden;
}

ul {
  display: grid;
  padding: 0;
  list-style: none;
}
</style>
