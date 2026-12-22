<script setup lang="ts" generic="T">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * Draws only the rows that can be seen. Every row has the same height.
 * Scrolls with the page, or on its own when `maxHeight` is set.
 */
const props = defineProps<{ items: T[]; rowHeight: number; itemKey: (item: T) => string | number; maxHeight?: string }>()

const EXTRA = 6
const root = ref<HTMLElement>()
const top = ref(0)
const height = ref(900)

const first = computed(() => Math.max(0, Math.min(props.items.length, Math.floor(top.value / props.rowHeight) - EXTRA)))
const last = computed(() => Math.min(props.items.length, Math.ceil((top.value + height.value) / props.rowHeight) + EXTRA))
const visible = computed(() => props.items.slice(first.value, last.value).map((item, i) => ({ item, index: first.value + i })))

function measure() {
  const element = root.value
  if (!element) return
  top.value = props.maxHeight ? element.scrollTop : Math.max(0, -element.getBoundingClientRect().top)
  height.value = props.maxHeight ? element.clientHeight : innerHeight
}

let observer: ResizeObserver | undefined

onMounted(() => {
  measure()
  if (!props.maxHeight) addEventListener('scroll', measure, { passive: true })
  addEventListener('resize', measure)
  observer = new ResizeObserver(measure)
  observer.observe(root.value!)
})

onBeforeUnmount(() => {
  removeEventListener('scroll', measure)
  removeEventListener('resize', measure)
  observer?.disconnect()
})

watch(() => props.items, measure, { flush: 'post' })

defineExpose({
  toStart: () => {
    if (props.maxHeight) root.value?.scrollTo({ top: 0 })
  },
})
</script>

<template>
  <div ref="root" class="virtual" :class="{ scrolls: maxHeight }" :style="{ maxHeight }" role="rowgroup" @scroll="measure">
    <div role="presentation" class="space" :style="{ height: `${items.length * rowHeight}px` }">
      <div
        v-for="row in visible"
        :key="itemKey(row.item)"
        role="row"
        class="row"
        :aria-rowindex="row.index + 2"
        :style="{ height: `${rowHeight}px`, transform: `translateY(${row.index * rowHeight}px)` }"
      >
        <slot :item="row.item" :index="row.index" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.scrolls {
  overflow-y: auto;
  overscroll-behavior: auto;
  scrollbar-width: thin;
}

.space {
  position: relative;
}

.row {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
}
</style>
