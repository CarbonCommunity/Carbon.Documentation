<script setup lang="ts">
import { onMounted, ref } from 'vue'
import MapEditor from '@/tools/map-editor/MapEditor.vue'
import { DOWNLOAD } from '@/tools/map-editor/model/desktop'
import type { Desktop } from '../src/preload'

const { desktop } = window as unknown as { desktop: Desktop }

/** The version that is downloaded and waits for a restart. */
const version = ref('')
/** Not when the app may not write into its own folder, as in Program Files. */
const isReady = ref(true)
onMounted(() => {
  desktop.onUpdate((next, ready) => {
    version.value = next
    isReady.value = ready
  })
  addEventListener('online', () => desktop.checkForUpdate())
})
</script>

<template>
  <MapEditor />
  <div v-if="version" class="update" role="status">
    <template v-if="isReady">
      <span>Version {{ version }} is ready</span>
      <button type="button" class="now" @click="desktop.restart()">Restart now</button>
      <button type="button" title="It is put in place when you close the app" @click="version = ''">Later</button>
    </template>
    <template v-else>
      <span>Version {{ version }} is out. The app can’t update itself in this folder.</span>
      <a class="now" :href="DOWNLOAD" target="_blank" @click="version = ''">Download</a>
      <button type="button" @click="version = ''">Later</button>
    </template>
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

.update button,
.update a {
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
  text-decoration: none;
}
</style>
