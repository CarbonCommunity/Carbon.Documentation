<script lang="ts">
import { reactive } from 'vue'

/** Pictures that arrived before show right away, also when an item moves to another place. */
const arrived = reactive(new Set<string>())
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { hasItemIcon, itemIcon, useItemIcons } from './item-icons'

/** The picture of an item, read once it is close to being seen. Has the size it is given. */
const props = defineProps<{ shortName: string }>()
const emit = defineEmits<{ /** There is none. */ missing: [] }>()
defineSlots<{ /** While it is on its way. */ waiting?(): unknown; /** When there is none. */ missing?(): unknown }>()

useItemIcons()
const box = useTemplateRef('box')
const isNear = ref(false)
const failed = ref('')
let observer: IntersectionObserver | undefined

const url = computed(() => (isNear.value || hasItemIcon(props.shortName) ? itemIcon(props.shortName) : undefined))
const isMissing = computed(() => url.value === null || (!!url.value && failed.value === url.value))
watch(isMissing, (value) => value && emit('missing'), { immediate: true })

onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((x) => x.isIntersecting)) return
      isNear.value = true
      observer?.disconnect()
    },
    { rootMargin: '200px' }
  )
  observer.observe(box.value!)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <span ref="box" class="item-icon" :class="{ missing: isMissing }">
    <slot v-if="isMissing" name="missing" />
    <template v-else>
      <slot v-if="!url || !arrived.has(url)" name="waiting" />
      <img v-if="url" :key="url" :src="url" alt="" loading="lazy" decoding="sync" draggable="false" :class="{ arrived: arrived.has(url) }" @load="arrived.add(url)" @error="failed = url" />
    </template>
  </span>
</template>

<style scoped>
.item-icon {
  display: grid;
  place-items: center;
}

img {
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
  opacity: 0;
  transition: opacity 0.2s;
}

.arrived {
  opacity: 1;
}
</style>
