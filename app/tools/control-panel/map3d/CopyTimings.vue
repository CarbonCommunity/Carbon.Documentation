<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { onScopeDispose, ref } from 'vue'
import type { FrameStats } from './render/map-scene'
import type { MapSettings } from './settings'

/** What drawing takes, and a copy of it for bug reports. */
const props = defineProps<{ settings: MapSettings; stats: FrameStats; history: FrameStats[] }>()

const hasCopied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

/** What someone needs to see to find out why the map is slow for somebody else. */
async function copyTimings() {
  const report = { userAgent: navigator.userAgent, settings: props.settings, windows: props.history }
  await navigator.clipboard.writeText(JSON.stringify(report, (_, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value), 1))
  hasCopied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (hasCopied.value = false), 2000)
}

onScopeDispose(() => clearTimeout(timer))

const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024).toLocaleString('en')
</script>

<template>
  <div class="timings panel-body">
    <p class="note">Slowest frame {{ stats.worstFrame }} ms, {{ stats.calls.toLocaleString('en') }} draw calls, {{ (stats.triangles / 1e6).toFixed(2) }} million triangles, models and textures {{ megabytes(stats.memory.used) }} of {{ megabytes(stats.memory.budget) }} MB{{ stats.memory.reach < 1 ? '. Memory is short, so objects appear from closer up' : '' }}</p>
    <button type="button" class="button small" title="The last 20 seconds, for a bug report" @click="copyTimings"><component :is="hasCopied ? Check : Copy" :size="13" /> {{ hasCopied ? 'Copied' : 'Copy frame timings' }}</button>
  </div>
</template>

<style scoped>
.timings {
  font-variant-numeric: tabular-nums;
}
</style>
