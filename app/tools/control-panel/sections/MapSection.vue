<script setup lang="ts">
import { computed, ref } from 'vue'
import { lazy } from '../../../lib/lazy'
import ServerMap from '../ServerMap.vue'
import { usePanel } from '../panel'

const Map3D = lazy(() => import('../map3d/Map3D.vue'))

const { session, can } = usePanel()
const hasFlat = computed(() => can('map_view'))
const has3D = computed(() => can('map_terrain'))
const is3D = ref(!hasFlat.value)
</script>

<template>
  <div class="both">
    <div class="toolbar">
      <div class="segments" role="group" aria-label="Kind of map">
        <button v-if="hasFlat" type="button" :aria-pressed="!is3D" @click="is3D = false">Flat map</button>
        <button type="button" :aria-pressed="is3D" :disabled="!has3D" :title="has3D ? undefined : 'Your account needs map_terrain for this'" @click="is3D = true">3D</button>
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
