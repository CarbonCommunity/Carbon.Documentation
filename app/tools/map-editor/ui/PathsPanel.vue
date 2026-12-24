<script setup lang="ts">
import { Check, Crosshair, Hammer, Pencil, Trash2, X } from '@lucide/vue'
import { computed, inject } from 'vue'
import { editorKey } from '../editor'
import { lengthOf, routeColor, routeKind, routeLabel, ROUTES } from '../model/routes'
import type { MapPathItem } from '../model/document'
import RangeField from './RangeField.vue'
import VectorField from './VectorField.vue'

const emit = defineEmits<{ fit: [path: MapPathItem] }>()
const editor = inject(editorKey)!
const { route } = editor

const paths = computed(() => {
  const document = editor.document.value
  void document?.revision.value
  return [...(document?.paths.values() ?? [])].map((path) => ({ path, kind: routeKind(path), length: lengthOf(path.nodes) }))
})
const chosen = computed(() => paths.value.find((x) => x.path.key === route.key) ?? null)
const node = computed(() => (editor.nodes.value.size === 1 ? chosen.value?.path.nodes[[...editor.nodes.value][0]] ?? null : null))
const kinds = Object.entries(ROUTES) as [keyof typeof ROUTES, (typeof ROUTES)[keyof typeof ROUTES]][]

function set(change: Partial<MapPathItem>, series = '') {
  const document = editor.document.value!
  document.edit('Change path', () => document.change('paths', [{ ...chosen.value!.path, ...change }]), series)
}

function remove() {
  const document = editor.document.value!
  document.edit('Delete path', () => document.change('paths', [], [route.key!]))
  route.key = null
}

const look = (path: MapPathItem) => {
  route.key = path.key
  editor.focus(path.nodes[path.nodes.length >> 1], 180)
}
</script>

<template>
  <div class="panel-body">
    <div class="swatches" role="group" aria-label="What to draw">
      <button v-for="[id, x] in kinds" :key="id" type="button" :aria-pressed="route.kind === id" @click="route.kind = id"><i :style="{ background: x.color }" />{{ x.label }}</button>
    </div>
    <p class="note">{{ ROUTES[route.kind].about }}</p>
    <div v-if="route.isDrawing" class="two">
      <button type="button" class="button small primary" :disabled="route.points < 2" @click="editor.finishDrawing()"><Check :size="15" /> Finish</button>
      <button type="button" class="button small quiet" @click="editor.cancelDrawing()"><X :size="15" /> Cancel</button>
    </div>
    <button v-else type="button" class="button small primary main" @click="(route.key = null), (route.isDrawing = true)"><Pencil :size="15" /> Draw a {{ ROUTES[route.kind].label.toLowerCase() }}</button>
    <p v-if="route.isDrawing" class="note">Click where it should go. Enter or a double click finishes, Backspace takes the last point back, and clicking the first point closes a loop.</p>

    <section v-if="chosen">
      <h3 class="chosen">{{ chosen.path.name }}</h3>
      <p class="note">{{ routeLabel(chosen.kind) }}, {{ Math.round(chosen.length).toLocaleString('en-US') }} m. {{ editor.nodes.value.size ? `${editor.nodes.value.size.toLocaleString('en-US')} of its points picked.` : 'Click a point to move it, or drag a box around several.' }}</p>
      <VectorField v-if="node" is-slow label="Point" :value="node" @change="(axis, value) => editor.setNode(axis, value)" />
      <RangeField v-model="route.reach" label="Pull along" title="Points next to the one you move come along, up to this far" :min="0" :max="300" :step="5" unit="m" />
      <RangeField :model-value="chosen.path.width" :label="chosen.kind === 'river' ? 'Width at start' : 'Width'" :title="chosen.kind === 'river' ? 'The game makes rivers wider on their way, up to 24 times where they end' : undefined" :min="1" :max="60" :step="0.5" unit="m" @update:model-value="(x) => set({ width: x }, 'path-width')" />
      <RangeField :model-value="chosen.path.outerFade" label="Blend over" :min="0" :max="100" :step="1" unit="m" @update:model-value="(x) => set({ outerFade: x }, 'path-fade')" />
      <div class="two">
        <button type="button" class="button small" :disabled="!route.shape && !route.ground && !route.topology" @click="emit('fit', chosen.path)"><Hammer :size="15" /> Fit the land</button>
        <button type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
      </div>
    </section>

    <section>
      <h3>Fit the land to it</h3>
      <label class="check" title="Happens when you draw one and when you move its points"><input v-model="route.shape" type="checkbox" /> Even it out</label>
      <label class="check" title="With the ground that belongs to it"><input v-model="route.ground" type="checkbox" /> Paint it</label>
      <label class="check" title="So the game knows what it is"><input v-model="route.topology" type="checkbox" /> Set topology</label>
    </section>

    <section v-if="paths.length">
      <h3>On this map</h3>
      <ul class="items">
        <li v-for="{ path, kind, length } in paths" :key="path.key">
          <button type="button" :aria-pressed="route.key === path.key" @click="route.key = path.key"><i :style="{ background: routeColor(kind) }" /><span>{{ path.name }}</span><small>{{ Math.round(length).toLocaleString('en-US') }} m</small></button>
          <button type="button" class="icon" :aria-label="`Look at ${path.name}`" title="Look at it" @click="look(path)"><Crosshair :size="14" /></button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.panel-body.panel-body h3.chosen {
  color: var(--text);
  font-size: 14.5px;
  font-weight: 680;
}
</style>
