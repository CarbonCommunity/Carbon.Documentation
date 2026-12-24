<script setup lang="ts">
import { Box, Star } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { readableName } from '../model/prefabs'

const props = defineProps<{ path: string; thumbnails: Thumbnails | null; isChosen: boolean; isMarked: boolean; /** Others in the list have the same name. */ isDouble: boolean }>()
defineEmits<{ choose: []; mark: []; grab: [event: PointerEvent] }>()
/** With what its folder and file say beyond that, when others have the same name. */
const name = computed(() => {
  const name = readableName(props.path)
  if (!props.isDouble) return name
  const known = `${name.toLowerCase()} deployed prefab`
  const more = new Set(props.path.split('/').slice(-2).join(' ').split(/[^a-z0-9]+/i).filter((x) => !known.includes(x.toLowerCase())))
  return more.size ? `${name}, ${[...more].slice(0, 3).join(' ')}` : name
})
/** Undefined while it is being made, null when there is nothing to see. */
const url = ref<string | null | undefined>()
let cancel = () => {}

watch(() => [props.path, props.thumbnails] as const, async ([path, thumbnails]) => {
  cancel()
  url.value = thumbnails?.known('prefab', path)
  if (url.value !== undefined || !thumbnails) return
  const asked = thumbnails.ask('prefab', path)
  cancel = asked.cancel
  const found = await asked.url
  if (props.path === path && props.thumbnails === thumbnails) url.value = found
}, { immediate: true })
onBeforeUnmount(() => cancel())
</script>

<template>
  <div class="cell">
    <button type="button" class="card" :aria-pressed="isChosen" :title="`${path}\n${url === null ? 'Nothing of it can be seen in a picture\n' : ''}Drag it onto the map`" @click="$emit('choose')" @pointerdown="$emit('grab', $event)">
      <img v-if="url" :src="url" alt="" /><span v-else-if="url === null" class="none">No preview</span><span v-else class="none" :class="{ waiting: thumbnails }"><Box :size="20" /></span>
      <span class="name">{{ name }}</span>
    </button>
    <button type="button" class="star" :aria-pressed="isMarked" :aria-label="`${isMarked ? 'Take' : 'Keep'} ${readableName(path)} ${isMarked ? 'out of' : 'with'} the favourites`" :title="isMarked ? 'Take it out of the favourites' : 'Keep it with the favourites'" @click="$emit('mark')"><Star :size="13" /></button>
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
  top: 2px;
  right: 2px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  color: var(--muted);
  opacity: 0;
}

.star:hover {
  color: var(--text);
}

.star[aria-pressed='true'] {
  color: var(--folder);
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
  grid-template-rows: 68px 1fr;
  overflow: hidden;
  background: var(--well);
  cursor: grab;
  text-align: left;
  user-select: none;
}

img {
  -webkit-user-drag: none;
}

.card:hover {
  background: var(--well-hover);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

.card[aria-pressed='true'] {
  background: #2c3a1c;
  box-shadow: inset 0 0 0 2px var(--ember);
}

img,
.none {
  display: grid;
  place-items: center;
  width: 100%;
  height: 68px;
  padding: 6px 8px 2px;
  object-fit: contain;
  color: var(--line-strong);
}

span.none {
  font-size: 11px;
}

.waiting {
  animation: wait 1.2s ease-in-out infinite alternate;
}

@keyframes wait {
  to {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .waiting {
    animation: none;
  }
}

.name {
  display: -webkit-box;
  overflow: hidden;
  margin: 3px 7px 0;
  max-height: 28px;
  font-size: 12px;
  line-height: 14px;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
</style>
