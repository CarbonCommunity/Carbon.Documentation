<script setup lang="ts">
import { Bookmark, MapPinned, Plus } from '@lucide/vue'
import { inject, onMounted, useTemplateRef } from 'vue'
import { editorKey, FAR_ZONES } from '../editor'
import RangeField from './RangeField.vue'
import { VIEWS } from './tools'

/** What the map shows, in one small panel below its button. */
defineProps<{ /** Views that are kept, by their numbers, and the next free number. */ kept: Record<string, unknown>; free: number }>()
/** The map ends where the panels begin. */
const isFitted = defineModel<boolean>('isFitted', { required: true })
const emit = defineEmits<{ close: []; keep: [number: number]; go: [number: number]; all: [] }>()
const { view, graphics } = inject(editorKey)!
const root = useTemplateRef('root')
onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<template>
  <section id="view-panel" ref="root" class="view panel-body" tabindex="-1" aria-label="What the map shows" @keydown.esc.stop.prevent="emit('close')">
    <h3>Shown on the map</h3>
    <label v-for="x in VIEWS" :key="x.id" class="check" :title="`${x.about} (Shift ${x.key})`"><input v-model="view[x.id]" type="checkbox" /> {{ x.name }} <kbd>Shift {{ x.key }}</kbd></label>
    <label class="check" title="As dark as in the game, or bright to work in (Shift D)"><input v-model="graphics.environmentVolumes" type="checkbox" /> Dark tunnels and rooms <kbd>Shift D</kbd></label>
    <label class="check" title="The map ends where the panels begin, instead of going on below them. There is less to draw"><input v-model="isFitted" type="checkbox" /> Fit between the panels</label>
    <div class="fields">
      <RangeField v-if="view.zones" v-model="view.zoneRange" label="Volumes up to" :min="50" :max="FAR_ZONES" :step="50" unit="m" title="How far away they are drawn. All the way up shows all of them" />
      <RangeField v-model="view.hour" label="Time of day" :min="0" :max="24" :step="0.25" is-clock />
      <RangeField v-model="view.fog" label="Fog" :min="0" :max="2" :step="0.05" :scale="100" unit="%" />
    </div>
    <h3>Kept views</h3>
    <div class="two">
      <button v-for="(_, number) in kept" :key="number" type="button" class="button" :title="`Go back to it (Shift ${number})`" @click="emit('go', Number(number))"><Bookmark :size="14" /> View {{ number }}</button>
      <button type="button" class="button" :title="`Keeps where you look from (Ctrl Shift ${free})`" @click="emit('keep', free)"><Plus :size="14" /> Keep this</button>
      <button type="button" class="button" title="The whole map from above (Home)" @click="emit('all')"><MapPinned :size="14" /> Whole map</button>
    </div>
  </section>
</template>

<style scoped>
.map-editor .view.panel-body.panel-body {
  position: absolute;
  z-index: 30;
  width: 262px;
  max-width: 100%;
  overflow-y: auto;
  padding: 8px 11px 11px;
  border: solid var(--edge);
  border-width: 0 1px 1px;
  outline: none;
  background: var(--glass);
  backdrop-filter: var(--frost);
  scrollbar-width: thin;
}

.map-editor .view.panel-body.panel-body .check {
  min-height: 22px;
}

.fields {
  margin: 5px 0 7px;
}
</style>
