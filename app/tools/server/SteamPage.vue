<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { replaceAddress } from '../../lib/page'
import { useQuery } from '../../reference/lists/query'
import { deliverAnswer, type Purpose, requestIn, requestOf, steamAddress, steamIdIn, type SteamRequest } from './steam'

/**
 * Every tool that needs a Steam ID opens this. It says what the ID is for before Steam asks, and Steam sends its window
 * back here. Opened by itself, it lists all the tools that use one.
 */
const USES: Record<Purpose, { name: string; link: string; what: string; where: string; end: string }> = {
  'control-panel': {
    name: 'Control Panel',
    link: '/tools/control-panel/',
    what: 'To check that you have an account on a Rust server, and what you may do there.',
    where: 'To the one server you sign in to, together with the names of your browser and system. Its owner sees them. The server asks Steam whether it’s really you.',
    end: 'The server remembers this browser until you haven’t used it for 30 days, or until you press Sign out.',
  },
  'map-editor': {
    name: 'Map Editor',
    link: '/tools/map-editor/',
    what: 'To show your player with the face the game gives you when you edit a map with others.',
    where: 'It’s kept in this browser, and sent to the people in the maps you share or join. No server gets it.',
    end: 'Empty the Steam ID field under Share, and it’s gone from this browser.',
  },
}

const state = ref<'start' | 'working' | 'done' | 'cancelled' | 'lost'>('start')
const request = ref<SteamRequest | null>(null)
const steamId = ref('')
const shown = computed(() => (request.value ? [USES[request.value.purpose]] : Object.values(USES)))
const tool = computed(() => (request.value ? USES[request.value.purpose] : null))

let timer: ReturnType<typeof setTimeout> | undefined

// The address of a prerendered page has no query while the page starts, so the answer can come after mounting.
useQuery((params) => {
  if (params.has('openid.mode')) return take(params)
  // Taking the answer out of the address gets here too.
  if (state.value === 'start' || location.hash) {
    request.value = requestIn(location.hash)
    state.value = 'start'
  }
})

function take(params: URLSearchParams) {
  const answer = location.search.slice(1)
  request.value = requestOf(location.pathname, params)
  steamId.value = steamIdIn(answer)
  state.value = steamId.value ? 'working' : 'cancelled'
  // It only works once and only for this browser, but there's no reason to keep it in the history.
  replaceAddress(location.pathname)
  if (!steamId.value) return
  clearTimeout(timer)
  timer = setTimeout(() => (state.value = 'lost'), 3000)
  deliverAnswer(answer, () => {
    clearTimeout(timer)
    state.value = 'done'
    window.close()
  })
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="steam">
    <p v-if="state === 'working'" role="status">Handing your Steam ID to the {{ tool?.name ?? 'tool that asked' }}</p>
    <template v-else-if="state === 'done'">
      <h1>Steam knows you</h1>
      <p>Go on in the window with the {{ tool?.name }}. You can close this one.</p>
    </template>
    <template v-else-if="state === 'lost'">
      <template v-if="request?.purpose === 'map-editor'">
        <h1>This is your Steam ID</h1>
        <p>The Map Editor isn’t open in this browser. If you use the Windows app, copy the number and paste it under <b>Share</b> there.</p>
        <p class="id"><code>{{ steamId }}</code><CopyButton :text="steamId" /></p>
      </template>
      <template v-else>
        <h1>The Control Panel isn’t open anymore</h1>
        <p>The window that asked Steam is gone, so sign in again from there.</p>
      </template>
      <a v-if="tool" class="button" :href="tool.link">Open the {{ tool.name }}</a>
    </template>
    <template v-else>
      <h1>{{ tool ? `Sign in to the ${tool.name}` : 'Where your Steam ID is used' }}</h1>
      <p v-if="state === 'cancelled'" class="problem" role="alert">Steam didn’t say who you are. Nothing was sent.</p>
      <p v-else-if="tool">Steam tells the {{ tool.name }} your Steam ID. This is what happens with it.</p>
      <p v-else>Two tools on this site can ask Steam who you are. Each one only does when you press its button, and brings you to this page first.</p>
      <section v-for="use in shown" :key="use.name" :aria-label="use.name">
        <h2 v-if="!tool"><a :href="use.link">{{ use.name }}</a></h2>
        <dl>
          <dt>What it’s for</dt>
          <dd>{{ use.what }}</dd>
          <template v-if="request?.server">
            <dt>Server</dt>
            <dd><code>{{ request.server }}</code></dd>
          </template>
          <dt>Where it goes</dt>
          <dd>{{ use.where }}</dd>
          <dt>How to end it</dt>
          <dd>{{ use.end }}</dd>
        </dl>
      </section>
      <p class="note">Your Steam ID is the public number of your profile. You sign in on steamcommunity.com, so this site never sees your password, and Steam gives out nothing but the ID. carbonmod.gg has no accounts and doesn’t save it.</p>
      <a v-if="request" class="button primary" :href="steamAddress(request)" target="_self">{{ state === 'cancelled' ? 'Try again' : 'Continue to Steam' }}</a>
    </template>
  </div>
</template>

<style scoped>
.steam {
  max-width: 640px;
  margin: 0 auto;
  padding: 40px 20px;
}

h1 {
  font-size: 24px;
}

h2 {
  margin-bottom: 8px;
  font-size: 17px;
}

p {
  margin-top: 8px;
  color: var(--muted);
}

section {
  margin-top: 20px;
  padding: 16px 18px;
  border: 1px solid var(--line);
  background: var(--surface);
}

dl {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 10px 16px;
  margin: 0;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
}

code {
  overflow-wrap: anywhere;
}

.id {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px 4px 14px;
  background: var(--bg-sunken);
  color: var(--text);
}

.problem {
  padding-left: 14px;
  border-left: 2px solid var(--warn);
  color: var(--text);
}

.note {
  margin-top: 16px;
  font-size: 14px;
}

.button {
  margin-top: 20px;
}

@media (max-width: 520px) {
  dl {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }

  dd + dt {
    margin-top: 8px;
  }
}
</style>
