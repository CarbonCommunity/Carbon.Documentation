<script setup lang="ts">
import { AudioLines, ImageOff, Store } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { loadFireworkPattern, type Content, type Star } from '../../server/calls'
import { usePanel } from '../panel'
import type { ContentFiles } from '../use-content'

/** What a player made, as a picture. Asks the server for it once it's on screen. */
const props = defineProps<{ content: Pick<Content, 'netId' | 'kind' | 'shortName' | 'text' | 'files'>; urlOf: ContentFiles; /** Which file, for signs with several pictures. */ index?: number }>()
const { session } = usePanel()

const box = useTemplateRef('box')
const isSeen = ref(false)
const url = ref('')
const stars = shallowRef<Star[]>([])
const isMissing = ref(false)
const file = computed(() => props.content.files[props.index ?? 0])
const isPicture = computed(() => props.content.kind === 'sign' || props.content.kind === 'photo' || props.content.kind === 'sculpture')
const isWaiting = computed(() => !isMissing.value && (isPicture.value ? !url.value : props.content.kind === 'firework' && stars.value.length === 0))
/** The pattern fills the picture whatever its size. */
const reach = computed(() => Math.max(0.01, ...stars.value.map((x) => Math.max(Math.abs(x.x), Math.abs(x.y)))) * 1.15)

const observer = new IntersectionObserver(
  ([entry]) => {
    if (!entry.isIntersecting) return
    isSeen.value = true
    observer.disconnect()
  },
  { rootMargin: '200px' }
)
onMounted(() => observer.observe(box.value!))
onUnmounted(() => observer.disconnect())

watch(
  () => [isSeen.value, props.content.netId, file.value] as const,
  async ([seen, netId, wanted]) => {
    if (!seen) return
    url.value = ''
    stars.value = []
    isMissing.value = false
    try {
      if (isPicture.value) {
        const found = await props.urlOf(props.content, wanted)
        if (netId !== props.content.netId || wanted !== file.value) return
        const picture = found && props.content.kind === 'sculpture' ? await drawSculpture(found) : found
        if (netId !== props.content.netId) return
        url.value = picture ?? ''
        isMissing.value = !picture
      } else if (props.content.kind === 'firework') {
        const found = await loadFireworkPattern(session.link, netId)
        if (netId !== props.content.netId) return
        stars.value = found
        isMissing.value = found.length === 0
      }
    } catch {
      isMissing.value = true
    }
  }
)

async function drawSculpture(address: string) {
  const [{ pictureOf }, file] = await Promise.all([import('../sculpture3d/sculpture-view'), fetch(address).then((x) => x.arrayBuffer())])
  return pictureOf(new Uint8Array(file), props.content.shortName)
}

const colorOf = (star: Star) => `rgb(${star.color.map((x) => Math.round(Math.min(1, x) * 255)).join(' ')})`
</script>

<template>
  <span ref="box" class="content-picture" :class="{ waiting: isWaiting }">
    <ImageOff v-if="isMissing" :size="26" :stroke-width="1.4" aria-label="It couldn’t be loaded" />
    <img v-else-if="url" :src="url" alt="" draggable="false" @error="isMissing = true" />
    <svg v-else-if="stars.length" :viewBox="`${-reach} ${-reach} ${reach * 2} ${reach * 2}`" aria-hidden="true">
      <circle v-for="(star, i) in stars" :key="i" :cx="star.x" :cy="-star.y" :r="reach / 28" :fill="colorOf(star)" />
    </svg>
    <span v-else-if="content.kind === 'shop'" class="shop"><Store :size="20" :stroke-width="1.5" aria-hidden="true" />{{ content.text }}</span>
    <AudioLines v-else-if="content.kind === 'recording'" :size="40" :stroke-width="1.3" aria-hidden="true" />
  </span>
</template>

<style scoped>
.content-picture {
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  overflow: hidden;
  background: #45413b;
  color: var(--muted);
}

.waiting {
  animation: waiting 0.9s ease-in-out infinite alternate;
}

@keyframes waiting {
  to {
    background: #37342f;
  }
}

img,
svg:not([class]) {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.shop {
  display: grid;
  justify-items: center;
  gap: 8px;
  max-height: 100%;
  padding: 12px;
  overflow: hidden;
  overflow-wrap: anywhere;
  color: var(--text);
  font-size: 15px;
  font-weight: 560;
  line-height: 1.35;
  text-align: center;
}

.shop svg {
  color: var(--muted);
}
</style>
