<script setup lang="ts">
import { onMounted, ref } from 'vue'
import MapEditor from '@/tools/map-editor/MapEditor.vue'
import type { Desktop } from '../src/preload'

const { desktop } = window as unknown as { desktop: Desktop }

/** The version that is downloaded and waits for a restart. */
const version = ref('')
onMounted(() => {
  desktop.onUpdate((next) => (version.value = next))
  addEventListener('online', () => desktop.checkForUpdate())
})
</script>

<template>
  <MapEditor />
  <div v-if="version" class="update" role="status">
    <span>Version {{ version }} is ready</span>
    <button type="button" class="now" @click="desktop.restart()">Restart now</button>
    <button type="button" title="It is installed when you close the app" @click="version = ''">Later</button>
  </div>
</template>

<style scoped>
.update {
  position: fixed;
  right: 16px;
  bottom: 40px;
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 10px 10px 16px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  color: var(--text);
  font-size: 13px;
}

.update button {
  padding: 6px 12px;
  border: 0;
  border-radius: var(--radius);
  background: none;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}

.update button:hover {
  color: var(--text);
}

.update .now {
  background: var(--ember-deep);
  color: #fff;
}
</style>
