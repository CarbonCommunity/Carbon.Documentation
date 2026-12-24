<script setup lang="ts">
import { Box, Star } from '@lucide/vue'
import { onBeforeUnmount, ref, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { readableName } from '../model/prefabs'

const props = defineProps<{ path: string; thumbnails: Thumbnails | null; isChosen: boolean; isMarked: boolean }>()
defineEmits<{ choose: []; mark: []; grab: [event: PointerEvent] }>()
const url = ref<string | null>(null)
let cancel = () => {}

watch(() => [props.path, props.thumbnails] as const, async ([path, thumbnails]) => {
  cancel()
  url.value = thumbnails?.known('prefab', path) ?? null
  if (url.value || !thumbnails) return
  const asked = thumbnails.ask('prefab', path)
  cancel = asked.cancel
  const found = await asked.url
  if (props.path === path) url.value = found
}, { immediate: true })
onBeforeUnmount(() => cancel())
</script>

<template>
  <div class="cell">
    <button type="button" class="card" :aria-pressed="isChosen" :title="`${path}\nDrag it onto the map`" @click="$emit('choose')" @pointerdown="$emit('grab', $event)">
      <img v-if="url" :src="url" alt="" /><span v-else class="none"><Box :size="20" /></span>
      <span class="name">{{ readableName(path) }}</span>
    </button>
    <button type="button" class="star" :aria-pressed="isMarked" :aria-label="`${isMarked ? 'Take' : 'Keep'} ${readableName(path)} ${isMarked ? 'out of' : 'with'} the favourites`" :title="isMarked ? 'Take it out of the favourites' : 'Keep it with the favourites'" @click="$emit('mark')"><Star :size="12" /></button>
  </div>
</template>

<style scoped>
.cell {
  position: relative;
  display: grid;
  min-width: 0;
}

.star {
  position: absolute;
  top: 1px;
  right: 1px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 2px;
  color: var(--muted);
  opacity: 0;
}

.star:hover {
  color: var(--text);
}

.star[aria-pressed='true'] {
  color: #ffd54a;
}

.star[aria-pressed='true'] svg {
  fill: currentcolor;
}

.star[aria-pressed='true'],
.star:focus-visible,
.cell:hover .star {
  opacity: 1;
}

.card {
  display: grid;
  grid-template-rows: 62px 1fr;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 2px;
  background: var(--well);
  cursor: grab;
  transition: background 0.08s;
  text-align: left;
  user-select: none;
}

img {
  -webkit-user-drag: none;
}

.card:hover {
  background: var(--raised);
}

.card img {
  transition: transform 0.16s var(--ease);
}

.card:hover img {
  transform: scale(1.09);
}

.card[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--picked);
}

img,
.none {
  display: grid;
  place-items: center;
  width: 100%;
  height: 62px;
  object-fit: contain;
  color: var(--line-strong);
}

.name {
  display: -webkit-box;
  overflow: hidden;
  padding: 2px 5px 3px;
  font-size: 11px;
  line-height: 1.25;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
</style>
