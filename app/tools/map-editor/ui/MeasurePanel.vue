<script setup lang="ts">
import { Trash2, Undo2 } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import { between } from '../render/tape'

const editor = inject(editorKey)!
const { measured } = editor
const legs = computed(() => measured.value.slice(1).map((x, i) => between(measured.value[i], x)))
const meters = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} m`

const rows = computed<[string, string][]>(() => {
  const { value: points } = measured
  if (points.length < 2) return []
  const all = between(points[0], points.at(-1)!)
  const out: [string, string][] = [
    [legs.value.length > 1 ? 'All of it' : 'Distance', meters(legs.value.reduce((sum, x) => sum + x.length, 0))],
    ['On the level', meters(legs.value.reduce((sum, x) => sum + x.flat, 0))],
    ['Higher by', meters(all.rise)],
    ['Steepness', `${all.steep.toFixed(1)}°`],
  ]
  if (points.length > 2) {
    out.push(['Straight across', meters(all.length)])
    const [a, b, c] = points.slice(-3)
    const [x0, z0, x1, z1] = [a[0] - b[0], a[2] - b[2], c[0] - b[0], c[2] - b[2]]
    const angle = (Math.acos(Math.min(1, Math.max(-1, (x0 * x1 + z0 * z1) / (Math.hypot(x0, z0) * Math.hypot(x1, z1) || 1)))) * 180) / Math.PI
    out.push(['Last corner', `${angle.toFixed(1)}°`])
  }
  return out
})
</script>

<template>
  <div class="panel-body">
    <p v-if="measured.length < 2" class="note">Click where to start, and then where to measure to. More clicks go on from there. It also works on top of buildings and rocks.</p>
    <dl v-else><div v-for="[what, value] in rows" :key="what"><dt>{{ what }}</dt><dd>{{ value }}</dd></div></dl>
    <div v-if="measured.length" class="row">
      <button type="button" class="button small" title="Take back the last point (Backspace)" @click="measured = measured.slice(0, -1)"><Undo2 :size="13" /> One back</button>
      <button type="button" class="button small" title="Take the line away (Esc)" @click="measured = []"><Trash2 :size="13" /> Clear</button>
    </div>
  </div>
</template>

<style scoped>
dl {
  display: grid;
  gap: 3px;
  margin: 0;
}

dl div {
  display: flex;
  justify-content: space-between;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}

dl div:first-child dd {
  font-weight: 640;
}
</style>
