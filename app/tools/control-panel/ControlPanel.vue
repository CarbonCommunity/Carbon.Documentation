<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { isOnline, useServers } from '../server/servers'
import AddServer from './AddServer.vue'
import ServerList from './ServerList.vue'
import ServerView from './ServerView.vue'
import './panel.css'
import { usePoll } from './panel'
import { useKeyboard } from './phone'
import { followAddress, go, place, slugOf } from './route'
import { sessionOf } from './session'
import Confirm from './ui/Confirm.vue'
import Notice from './ui/Notice.vue'
import Toasts from './ui/Toasts.vue'

const { list, select, addDemo } = useServers()
const isReady = ref(false)
const keyboard = useKeyboard()

followAddress()
onMounted(() => (isReady.value = true))

const entry = computed(() => (place.server && place.server !== 'add' ? (list.find((x) => slugOf(x, list) === place.server) ?? null) : null))

watch(entry, (next) => next && select(next))
watch(
  () => place.server,
  (server) => {
    if (server === 'demo') void addDemo()
  }
)

// Every connection gets its session right away, so nothing the server sends is missed.
watch(() => list.map((x) => x.connection), () => list.forEach(sessionOf), { immediate: true })

// The open server asks for its own numbers more often.
usePoll(() => {
  for (const other of list) if (isOnline(other) && other !== entry.value) void sessionOf(other)!.refreshInfo().catch(() => {})
}, 30_000)
</script>

<template>
  <div v-if="isReady" class="panel" :class="{ typing: keyboard.isOpen }" :style="keyboard.isOpen ? { top: `${keyboard.top}px`, height: `${keyboard.height}px` } : undefined">
    <ServerView v-if="entry" :key="entry.key" :entry="entry" />
    <Notice v-else-if="place.server === 'demo'" title="Starting the demo server" is-loading />
    <AddServer v-else-if="place.server === 'add'" />
    <Notice v-else-if="place.server" title="This server isn’t in your list" :text="`${place.server} isn’t saved in this browser. Add it there first, then the link works.`">
      <button type="button" class="button primary" @click="go([])">All servers</button>
    </Notice>
    <ServerList v-else />
    <Confirm />
    <Toasts />
  </div>
</template>

<style scoped>
.panel {
  height: calc(100dvh - var(--bar));
  overflow-y: auto;
}

/* Fills what the keyboard leaves free. */
.typing {
  position: fixed;
  right: 0;
  left: 0;
}

.typing :deep(.phone-bar) {
  display: none;
}
</style>
