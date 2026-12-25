<script setup lang="ts">
import { computed } from 'vue'
import type { Spot } from '../../control-panel/map3d/render/map-tools'
import { gridSquare } from '../../control-panel/map3d/world/places'

/** Along the bottom: what the mouse and the keys do at the left, where the pointer is at the right. */
const props = defineProps<{ hints: [string, string][]; /** A total of 0 is not known yet. */ loading: { text: string; done: number; total: number }; /** From side to side, below a drawer. */ isAcross: boolean; /** What the pointer is on. */ spot: Spot | null; /** Of the map, in metres. */ size: number }>()
const percent = computed(() => (props.loading.total ? Math.floor((props.loading.done / props.loading.total) * 100) : null))
</script>

<template>
  <footer class="line" :class="{ across: isAcross }">
    <p class="hints"><span v-for="[key, what] in hints" :key="key"><kbd>{{ key }}</kbd>{{ what }}</span></p>
    <p v-if="loading.text || spot || $slots.default" class="facts">
      <span v-if="loading.text" class="loading" :title="percent === null ? undefined : 'Objects load in groups, the nearest first. The total grows as you move to new places.'">
        <span>{{ loading.text }}</span>
        <span class="bar" :class="{ unknown: percent === null }" role="progressbar" :aria-label="loading.text" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent ?? undefined"><i :style="percent === null ? undefined : { width: `${percent}%` }" /></span>
        <template v-if="percent !== null"><b class="percent">{{ percent }}%</b><span>{{ loading.done.toLocaleString('en') }} of {{ loading.total.toLocaleString('en') }} groups</span></template>
      </span>
      <template v-if="spot"><b>{{ gridSquare(spot.position, size) }}</b><slot name="place" :position="spot.position"><span>{{ spot.position[0].toFixed(1) }}, {{ spot.position[2].toFixed(1) }}</span><span>{{ spot.position[1].toFixed(1) }} m high</span></slot><span>{{ Math.round(spot.slope) }}° slope</span></template>
      <slot />
    </p>
  </footer>
</template>
