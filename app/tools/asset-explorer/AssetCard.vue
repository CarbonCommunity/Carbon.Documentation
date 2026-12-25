<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'
import { type SectionInfo, titleOf } from './kinds'
import type { Thumbnails } from './thumbnails'
import { useCopy } from './use-copy'

const props = defineProps<{ path: string; section: SectionInfo; thumbnails: Thumbnails; pictureHeight: number; isSelected: boolean }>()
defineEmits<{ pick: [] }>()

const url = ref(props.thumbnails.known(props.section.id, props.path))
const { isCopied, copy } = useCopy()

if (url.value === undefined) {
  const asked = props.thumbnails.ask(props.section.id, props.path)
  void asked.url.then((x) => (url.value = x))
  onBeforeUnmount(asked.cancel)
}
</script>

<template>
  <div class="card" :class="{ selected: isSelected }">
    <button type="button" class="open" :data-path="path" :aria-pressed="isSelected" :aria-label="titleOf(path)" :title="path" @click="$emit('pick')">
      <span class="picture" :class="section.id" :style="{ height: `${pictureHeight}px` }">
        <img v-if="url" :src="url" alt="" draggable="false" />
        <component :is="section.icon" v-else class="stand-in" :class="{ waiting: url === undefined }" :size="24" :stroke-width="1.5" />
      </span>
      <span class="name">{{ titleOf(path) }}</span>
    </button>
    <button type="button" class="copy" :class="{ done: isCopied }" :aria-label="`Copy the path of ${titleOf(path)}`" :title="isCopied ? 'Copied' : 'Copy path'" @click="copy(path)">
      <Check v-if="isCopied" :size="15" /><Copy v-else :size="15" />
    </button>
  </div>
</template>

<style scoped>
.card {
  position: relative;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  transition: border-color 0.12s;
}

.card:hover {
  border-color: var(--line-strong);
}

.card.selected {
  border-color: var(--ember);
}

.open {
  display: block;
  width: 100%;
  height: 100%;
  text-align: left;
}

.open:focus-visible {
  outline-offset: -3px;
}

.picture {
  display: grid;
  place-items: center;
  overflow: hidden;
  background: #2a2826;
}

.picture.prefab,
.picture.model,
.picture.material {
  background: radial-gradient(circle at 50% 42%, #4b4742, #262422 80%);
}

/* Most sprites are white and meant to be tinted, so they need something dark behind them. */
img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.cui img,
.sprite img,
.skin img {
  padding: 13%;
}

.texture img {
  object-fit: cover;
}

.picture.font {
  background: #1f1d1b;
}

.stand-in {
  color: rgb(255 255 255 / 0.2);
}

.stand-in.waiting {
  animation: wait 1.2s ease-in-out infinite alternate;
}

@keyframes wait {
  to {
    opacity: 0.35;
  }
}

.name {
  display: block;
  padding: 0 10px;
  overflow: hidden;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 34px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card:hover .name,
.selected .name {
  color: var(--text);
}

.copy {
  position: absolute;
  top: 6px;
  right: 6px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.78);
  color: var(--text);
  opacity: 0;
}

.card:hover .copy,
.copy:focus-visible,
.copy.done {
  opacity: 1;
}

.copy:hover {
  background: var(--bg-sunken);
}

.copy.done {
  color: var(--good);
}

@media (hover: none) {
  .copy {
    opacity: 1;
  }
}
</style>
