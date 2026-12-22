<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import { ref } from 'vue'
import { ASPECT_PRESETS, type AspectPreset } from '../model/types'
import { canvas, currentLayoutId, dataSources, elements } from '../state/document'
import { currentLayout, goToStart, layouts, switchLayout } from '../state/layouts'
import CodePane from './CodePane.vue'
import StaticPreview from './StaticPreview.vue'

/** What a small screen gets: the picture and the code, without the editor. */
const aspect = ref<AspectPreset>(canvas.aspect)
</script>

<template>
  <div class="read">
    <div class="head">
      <button type="button" class="button small quiet" @click="goToStart"><ArrowLeft :size="16" />Start</button>
      <select class="field" aria-label="Layout" :value="currentLayoutId" @change="switchLayout(($event.target as HTMLSelectElement).value)">
        <option v-for="x in layouts" :key="x.id" :value="x.id">{{ x.name }}</option>
      </select>
    </div>
    <p class="note">You can look at layouts and take their code here. Dragging things around needs a wider screen, so open this page on a computer to edit.</p>
    <StaticPreview :data="{ elements, dataSources, canvas: { ...canvas, aspect } }" :label="`Preview of ${currentLayout?.name}`" />
    <label class="aspect">
      Screen
      <select v-model="aspect" class="field">
        <option v-for="x in ASPECT_PRESETS" :key="x">{{ x }}</option>
      </select>
    </label>
    <div class="output"><CodePane /></div>
  </div>
</template>

<style scoped>
.read {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  padding: 14px 16px 40px;
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.head .button {
  flex: none;
  padding-left: 4px;
}

.note {
  color: var(--muted);
  font-size: 14px;
}

.aspect {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--muted);
  font-size: 14px;
}

.aspect .field {
  width: auto;
}

.output {
  height: 560px;
  margin: 0 -16px;
  border-top: 1px solid var(--line);
}
</style>
