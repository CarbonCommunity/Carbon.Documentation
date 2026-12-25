<script setup lang="ts">
import { Check, Copy, LoaderCircle, Play, Square } from '@lucide/vue'
import { type Component, computed, inject } from 'vue'
import { folderOf, nameOf } from './kinds'
import { playerKey } from './player'
import { useCopy } from './use-copy'

const props = defineProps<{ path: string; icon: Component; isSound: boolean; isSelected: boolean }>()
defineEmits<{ pick: [] }>()

const player = inject(playerKey)!
const { isCopied, copy } = useCopy()
const isCurrent = computed(() => props.isSound && player.state.path === props.path)
const problem = computed(() => (props.isSound ? player.problemOf(props.path) : ''))
</script>

<template>
  <div class="row" :class="{ selected: isSelected, current: isCurrent }">
    <button v-if="isSound" type="button" class="play" :aria-label="isCurrent ? `Stop ${nameOf(path)}` : `Play ${nameOf(path)}`" @click="player.toggle(path)">
      <LoaderCircle v-if="isCurrent && player.state.isLoading" :size="16" class="turning" />
      <Square v-else-if="isCurrent && player.state.isPlaying" :size="13" fill="currentColor" />
      <Play v-else :size="15" fill="currentColor" />
    </button>
    <span v-else class="play"><component :is="icon" :size="16" /></span>
    <button type="button" class="open" :data-path="path" :aria-pressed="isSelected" :title="path" @click="$emit('pick')">
      <strong>{{ nameOf(path) }}</strong>
      <span :class="{ problem }">{{ problem || folderOf(path) }}</span>
    </button>
    <button type="button" class="copy" :class="{ done: isCopied }" :aria-label="`Copy the path of ${nameOf(path)}`" :title="isCopied ? 'Copied' : 'Copy path'" @click="copy(path)">
      <Check v-if="isCopied" :size="15" /><Copy v-else :size="15" />
    </button>
  </div>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
  height: 100%;
  border-radius: var(--radius);
}

.row:hover {
  background: var(--surface);
}

.row.selected {
  background: var(--raised);
}

.play {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  margin-left: 5px;
  border-radius: var(--radius);
  color: var(--faint);
}

button.play {
  background: var(--raised);
  color: var(--text);
}

button.play:hover,
.current button.play {
  background: var(--ember-deep);
  color: #fff;
}

.turning {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}

.open {
  display: grid;
  align-content: center;
  height: 100%;
  padding: 0 8px;
  line-height: 1.4;
  text-align: left;
}

strong,
.open span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

strong {
  font-size: 14px;
  font-weight: 540;
}

.open span {
  color: var(--faint);
  font-size: 12.5px;
}

.open .problem {
  color: var(--warn);
}

.copy {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius);
  color: var(--faint);
}

.copy:hover {
  color: var(--text);
}

.copy.done {
  color: var(--good);
}
</style>
