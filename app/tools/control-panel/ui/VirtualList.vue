<script setup lang="ts" generic="T extends { id: string | number }">
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'

/** A long list that only draws the rows on screen. Rows can have any height: it is measured once they show. */
const props = defineProps<{ items: T[]; rowHeight: number; label: string; followsEnd?: boolean; /** Another order starts at the top again. */ order?: string }>()
defineSlots<{ default(props: { item: T; index: number }): unknown }>()

const OVERSCAN = 6

const box = useTemplateRef('box')
const top = ref(0)
const height = ref(600)
const isAtEnd = ref(true)

/** Rows that get measured move the end too. Only a person scrolling can leave it. */
let isHeld = false
let lastInput = -Infinity
const INPUT_TIME = 400
const onInput = () => (lastInput = performance.now())
const release = () => (isHeld = false)

/** The row at the top edge, to stay on it when rows above it go away. */
let anchor: { id: string | number; offset: number } | null = null

const heights = new Map<string | number, number>()
const measured = ref(0)

/** Where every row starts, with the total height at the end. */
const offsets = computed(() => {
  void measured.value
  const result = new Float64Array(props.items.length + 1)
  props.items.forEach((item, i) => (result[i + 1] = result[i] + (heights.get(item.id) ?? props.rowHeight)))
  return result
})
const total = computed(() => offsets.value[props.items.length])

function indexAt(y: number) {
  let low = 0
  let high = props.items.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (offsets.value[middle + 1] <= y) low = middle + 1
    else high = middle
  }
  return low
}

const first = computed(() => Math.max(0, indexAt(top.value) - OVERSCAN))
const last = computed(() => Math.min(props.items.length, indexAt(top.value + height.value) + OVERSCAN + 1))
const rows = computed(() => props.items.slice(first.value, last.value).map((item, i) => ({ item, index: first.value + i })))

const sizes = new ResizeObserver((entries) => {
  let isChanged = false
  for (const entry of entries) {
    if (entry.target === box.value) {
      height.value = entry.contentRect.height
      continue
    }
    const key = (entry.target as HTMLElement & { rowId: string | number }).rowId
    const size = entry.borderBoxSize[0].blockSize
    if (size === 0 || heights.get(key) === size) continue
    heights.set(key, size)
    isChanged = true
  }
  if (isChanged) measured.value++
  if (props.followsEnd && isAtEnd.value) void nextTick(toEnd)
  else if (isChanged) void nextTick(toAnchor)
})

const vMeasure = {
  mounted(element: HTMLElement & { rowId?: string | number }, { value }: { value: string | number }) {
    element.rowId = value
    sizes.observe(element)
  },
  unmounted: (element: HTMLElement) => sizes.unobserve(element),
}

function onScroll() {
  if (!box.value) return
  const { scrollTop, scrollHeight, clientHeight } = box.value
  top.value = scrollTop
  const isNear = scrollHeight - scrollTop - clientHeight < 4
  if (props.followsEnd && isAtEnd.value && !isNear && !isHeld && performance.now() - lastInput > INPUT_TIME) return toEnd()
  isAtEnd.value = isNear
  const index = indexAt(scrollTop)
  const item = props.items[index]
  anchor = item ? { id: item.id, offset: scrollTop - offsets.value[index] } : null
}

function toAnchor() {
  const index = anchor ? props.items.findIndex((x) => x.id === anchor!.id) : -1
  if (index < 0 || !box.value) return
  const target = offsets.value[index] + anchor!.offset
  if (Math.abs(target - box.value.scrollTop) > 1) box.value.scrollTop = target
}

function toEnd() {
  if (!box.value) return
  box.value.scrollTop = box.value.scrollHeight
  isAtEnd.value = true
}

watch(
  () => [props.items, props.items.length, props.items[0]?.id] as const,
  async () => {
    if (heights.size > props.items.length * 2 + 500) {
      const known = new Set(props.items.map((x) => x.id))
      for (const key of heights.keys()) if (!known.has(key)) heights.delete(key)
    }
    if (!props.followsEnd) return
    await nextTick()
    if (isAtEnd.value) toEnd()
    else toAnchor()
  }
)

watch(
  () => props.order,
  () => {
    anchor = null
    if (box.value) box.value.scrollTop = 0
  },
  { flush: 'post' }
)

onMounted(() => {
  sizes.observe(box.value!)
  addEventListener('pointerup', release)
  if (props.followsEnd) toEnd()
})
onUnmounted(() => {
  sizes.disconnect()
  removeEventListener('pointerup', release)
})

defineExpose({ toEnd, isAtEnd })
</script>

<template>
  <div ref="box" class="virtual" role="list" tabindex="0" :aria-label="label" @scroll.passive="onScroll" @wheel.passive="onInput" @touchmove.passive="onInput" @keydown="onInput" @pointerdown="isHeld = true">
    <div :style="{ height: `${total}px` }">
      <div :style="{ transform: `translateY(${offsets[first]}px)` }">
        <div v-for="{ item, index } in rows" :key="item.id" v-measure="item.id" role="listitem" :aria-setsize="items.length" :aria-posinset="index + 1"><slot :item="item" :index="index" /></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.virtual {
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
}

.virtual:focus-visible {
  outline-offset: -2px;
}
</style>
