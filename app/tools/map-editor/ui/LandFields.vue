<script setup lang="ts">
import { computed, inject } from 'vue'
import type { PrefabStamp } from '../../rust-files/world-rules'
import { editorKey } from '../editor'
import { type LandPart, partsIn } from '../terrain/monument-land'

const props = defineProps<{ stamp: PrefabStamp; /** It stands there already. */ isMoving?: boolean }>()
const { land } = inject(editorKey)!
const NAMES: Record<LandPart, [name: string, title: string]> = {
  height: ['Height', 'Raises and lowers the ground to fit it'],
  splat: ['Ground', 'Paints the ground around it, such as gravel and dirt'],
  biome: ['Biome', 'Brings its own biome'],
  topology: ['Topology', 'Tells the game where the monument is, so nobody builds there and no trees grow inside'],
  alpha: ['Holes', 'Cuts holes into the ground, for its cellars and tunnels'],
}
const parts = computed(() => partsIn(props.stamp))
</script>

<template>
  <label class="check" :title="isMoving ? 'You see its land while you move or turn it. Where it stood, the land from before comes back' : 'You see the land that comes with it before you place it, like when the game makes a map'"><input v-model="land.isOn" type="checkbox" /> {{ isMoving ? 'Bring its land along' : 'Shape the land to it' }}</label>
  <div v-if="land.isOn || isMoving" class="parts" role="group" aria-label="What comes with it">
    <button v-for="x in parts" :key="x" type="button" :title="NAMES[x][1]" :aria-pressed="land.parts[x]" @click="land.parts[x] = !land.parts[x]">{{ NAMES[x][0] }}</button>
  </div>
</template>

<style scoped>
.parts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding-bottom: 3px;
}

.parts button {
  flex: 1 1 auto;
  height: 22px;
  padding: 0 7px;
  background: var(--well);
  color: var(--muted);
  font-size: 11.5px;
}

.parts button:hover {
  color: var(--text);
}

.parts button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}
</style>
