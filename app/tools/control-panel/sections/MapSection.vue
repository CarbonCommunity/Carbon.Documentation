<script setup lang="ts">
import { computed, ref } from 'vue'
import { lazy } from '../../../lib/lazy'
import ServerMap from '../ServerMap.vue'
import { usePanel } from '../panel'

const Map3D = lazy(() => import('../map3d/Map3D.vue'))

const { session, can } = usePanel()
const hasFlat = computed(() => can('map_view'))
const has3D = computed(() => can('map_terrain'))
/** The kind of map that was looked at last, on any server. */
const KEY = 'carbon-panel-map-3d'
const is3D = ref(!hasFlat.value || (has3D.value && localStorage.getItem(KEY) === '1'))

function show(isIn3D: boolean) {
  is3D.value = isIn3D
  try {
    localStorage.setItem(KEY, isIn3D ? '1' : '0')
  } catch {
    // Then it lasts until this page closes.
  }
}
</script>

<template>
  <div class="both">
    <div class="toolbar">
      <div class="segments" role="group" aria-label="Kind of map">
        <button v-if="hasFlat" type="button" :aria-pressed="!is3D" @click="show(false)">2D</button>
        <button type="button" :aria-pressed="is3D" :disabled="!has3D" :title="has3D ? undefined : 'Your account needs map_terrain for this'" @click="show(true)">3D</button>
      </div>
      <span class="small-text extra-words">{{ is3D ? 'The terrain to fly and walk through.' : 'Players and places, live.' }}</span>
    </div>
    <div class="view">
      <Map3D v-if="is3D" :connection="session.link" :permissions="session.data.permissions ?? undefined" />
      <ServerMap v-else :key="session.data.visit" />
    </div>
  </div>
</template>

<style scoped>
.both {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
}

.view {
  min-height: 0;
  overflow: auto;
}
</style>
