<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { openSteam, steamId, steamName } from '../server/steam'
import type { ConnectionState } from '../server/types'

/** Shown when a server doesn't know this browser yet. */
const props = defineProps<{ state: Extract<ConnectionState, { status: 'signin' }> }>()
const emit = defineEmits<{ answer: [answer: string] }>()

const isWaiting = ref(false)
const isBlocked = ref(false)
let stop: (() => void) | null = null

function open() {
  stop?.()
  stop = openSteam(props.state.request, (answer) => emit('answer', answer))
  isWaiting.value = stop !== null
  isBlocked.value = stop === null
}

onUnmounted(() => stop?.())
</script>

<template>
  <section aria-labelledby="sign-in">
    <h2 id="sign-in">{{ steamId ? 'Confirm it’s you' : 'Sign in with Steam' }}</h2>
    <p v-if="state.reason" class="reason" role="alert">{{ state.reason }}</p>
    <div v-if="state.command" class="command">
      <code>{{ state.command }}</code><CopyButton :text="state.command" />
    </div>
    <p v-if="steamId">You’re signed in on this site, but a server can’t just take its word for that. It needs its own answer from Steam, once for each server and browser. After that, it remembers this browser until you haven’t used it for 30 days.</p>
    <p v-else>Steam tells the server your Steam ID and nothing else. A window opens that says what happens with it, and goes on to Steam. After that, the server remembers this browser until you haven’t used it for 30 days.</p>
    <p v-if="state.newServer">
      This browser hasn’t been on this server before. Its ID is <code>{{ state.newServer }}</code>. If you don’t trust the network you’re on, check that the server console shows the same one when the panel starts.
    </p>
    <p v-if="isBlocked" class="reason" role="alert">The browser blocked the window. Allow pop-ups for this site and try again.</p>
    <div class="actions">
      <button type="button" class="button primary" @click="open">{{ isWaiting ? 'Open Steam again' : steamId ? `Confirm with Steam as ${steamName || steamId}` : 'Sign in with Steam' }}</button>
      <slot />
      <span v-if="isWaiting" role="status" class="muted">Waiting for the Steam window</span>
    </div>
  </section>
</template>

<style scoped>
section {
  max-width: 620px;
  margin: 0 auto;
  padding: 40px 20px;
}

h2 {
  font-size: 21px;
}

p {
  margin-top: 8px;
  color: var(--muted);
}

.reason {
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  color: var(--text);
}

.command {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  padding: 4px 6px 4px 14px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

code {
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 20px;
}
</style>
