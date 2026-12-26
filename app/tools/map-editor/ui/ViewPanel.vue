<script setup lang="ts">
import { Bookmark, MapPinned, Plus } from '@lucide/vue'
import { onMounted, useTemplateRef } from 'vue'
import RangeField from './RangeField.vue'
import { FAR_ZONES, type View, type ViewId } from './views'

/** What the map shows, in one small panel below its button. */
defineProps<{ views: View[]; view: Partial<Record<ViewId, boolean>> & { zoneRange: number; fog: boolean }; graphics: { environmentVolumes: boolean }; /** Switches the dark in tunnels. */ darkKey?: string; /** Views that are kept, by their numbers, and the next free number. */ kept: Record<string, unknown>; free: number }>()
/** The map ends where the panels begin. */
const isFitted = defineModel<boolean>('isFitted', { required: true })
const hour = defineModel<number>('hour', { required: true })
const emit = defineEmits<{ close: []; keep: [number: number]; go: [number: number]; all: [] }>()
const root = useTemplateRef('root')
onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<template>
  <section id="view-panel" ref="root" class="view panel-body" tabindex="-1" aria-label="What the map shows" @keydown.esc.stop.prevent="emit('close')">
    <h3>Shown on the map</h3>
    <label v-for="x in views" :key="x.id" class="check" :title="x.key ? `${x.about} (${x.key})` : x.about"><input v-model="view[x.id]" type="checkbox" :disabled="x.isOff" /> {{ x.name }} <kbd v-if="x.key">{{ x.key }}</kbd></label>
    <label class="check" :title="`As dark as in the game, or bright to see everything${darkKey ? ` (${darkKey})` : ''}`"><input v-model="graphics.environmentVolumes" type="checkbox" /> Dark tunnels and rooms <kbd v-if="darkKey">{{ darkKey }}</kbd></label>
    <label class="check" title="As thick as in the game"><input v-model="view.fog" type="checkbox" /> Fog</label>
    <label class="check" title="The map ends where the panels begin, instead of going on below them. There is less to draw"><input v-model="isFitted" type="checkbox" /> Fit between the panels</label>
    <slot name="note" />
    <div class="fields">
      <RangeField v-if="view.zones" v-model="view.zoneRange" label="Volumes up to" :min="50" :max="FAR_ZONES" :step="50" unit="m" title="How far away they are drawn. All the way up shows all of them" />
      <RangeField v-model="hour" label="Time of day" :min="0" :max="24" :step="0.25" is-clock />
      <slot name="time" />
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
