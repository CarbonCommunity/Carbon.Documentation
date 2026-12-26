<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { replaceAddress } from '../../lib/address'
import { useQuery } from '../../reference/lists/query'
import { hasKeys } from './keys'
import { askedFor, deliverAnswer, forgetAsked, isPanelReturn, noteAsked, type Purpose, requestFor, requestIn, setSteamId, signOutOfSteam, steamAddress, steamId, steamIdIn, steamName, type SteamRequest } from './steam'

/**
 * Where people sign in and out with Steam. Tools that need a Steam ID open this in a window of its own. It says what the ID
 * is for before Steam asks, and Steam sends the window back here.
 */
const USES: Record<Exclude<Purpose, 'account'>, { name: string; link: string; what: string; where: string; end: string }> = {
  'control-panel': {
    name: 'Control Panel',
    link: '/tools/control-panel/',
    what: 'To check that you have an account on a Rust server, and what you may do there.',
    where: 'To the servers you sign in to, together with the names of your browser and system. Their owners see them. Each server asks Steam whether it’s really you.',
    end: 'A server remembers this browser until you haven’t used it for 30 days, or until you sign out there or here.',
  },
  'map-editor': {
    name: 'Map Editor',
    link: '/tools/map-editor/',
    what: 'To show your Steam name, and your player with the face the game gives you, when you edit a map with others.',
    where: 'To the people in the maps you share or join. No server gets it.',
    end: 'Sign out here.',
  },
}

const state = ref<'account' | 'asked' | 'working' | 'done' | 'lost'>('account')
const problem = ref('')
const request = ref<SteamRequest | null>(null)
const tool = computed(() => (request.value && request.value.purpose !== 'account' ? USES[request.value.purpose] : null))
const shown = computed(() => (tool.value ? [tool.value] : Object.values(USES)))
/** From before this page kept the ID, or after signing in to a server with another one. */
const isKnownToServers = ref(false)
void hasKeys().then((x) => (isKnownToServers.value = x))

let timer: ReturnType<typeof setTimeout> | undefined

// The address of a prerendered page has no query while the page starts, so the answer can come after mounting.
useQuery((params) => {
  if (params.has('openid.mode')) return take(params)
  const found = requestIn(location.hash)
  if (!found) return
  request.value = found
  problem.value = ''
  state.value = 'asked'
})

function take(params: URLSearchParams) {
  const answer = location.search.slice(1)
  const id = steamIdIn(answer)
  const asked = askedFor(params.get('state'))
  // It only works once and only for this browser, but there's no reason to keep it in the history.
  replaceAddress(location.pathname)
  request.value = asked
  problem.value = ''
  if (!id) {
    state.value = asked && asked.purpose !== 'account' ? 'asked' : 'account'
    problem.value = 'Steam didn’t say who you are, so nothing changed.'
    return
  }
  if (asked) {
    setSteamId(id)
    forgetAsked(asked.state)
  }
  // The server checks it, and only takes it for a key of this browser.
  if (isPanelReturn(location.pathname)) return handOver(answer)
  state.value = 'account'
  if (!asked) problem.value = 'This browser didn’t ask Steam for that, or it took too long. Sign in again from here.'
  else if (asked.purpose === 'map-editor') window.close()
  request.value = null
}

function handOver(answer: string) {
  state.value = 'working'
  clearTimeout(timer)
  timer = setTimeout(() => (state.value = 'lost'), 3000)
  deliverAnswer(answer, () => {
    clearTimeout(timer)
    state.value = 'done'
    window.close()
  })
}

function goToSteam(to: SteamRequest) {
  noteAsked(to)
  location.href = steamAddress(to)
}

async function signOut() {
  problem.value = ''
  await signOutOfSteam()
  isKnownToServers.value = false
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="steam">
    <p v-if="state === 'working'" role="status">Handing Steam’s answer to the Control Panel</p>
    <template v-else-if="state === 'done'">
      <h1>Steam knows you</h1>
      <p>Go on in the window with the Control Panel. You can close this one.</p>
    </template>
    <template v-else-if="state === 'lost'">
      <h1>The Control Panel isn’t open anymore</h1>
      <p>The window that asked Steam is gone, so sign in again from there.</p>
      <a class="button" href="/tools/control-panel/">Open the Control Panel</a>
    </template>
    <template v-else>
      <h1>{{ state === 'asked' && tool ? `Sign in to the ${tool.name}` : 'Your Steam account' }}</h1>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <section class="who" aria-label="Who is signed in">
        <template v-if="steamId">
          <p>Signed in on this browser as<b v-if="steamName">{{ steamName }}</b></p>
          <p class="id"><code>{{ steamId }}</code><CopyButton :text="steamId" label="Copy your Steam ID" /></p>
          <p v-if="request?.purpose === 'control-panel'">A server has to hear it from Steam itself, so Steam asks once for each one.</p>
        </template>
        <template v-else>
          <p>You’re not signed in on this site.</p>
          <p v-if="isKnownToServers && state !== 'asked'">Servers in the Control Panel may still know this browser.</p>
        </template>
        <div class="actions">
          <button v-if="state === 'asked' && request" type="button" class="button primary" @click="goToSteam(request)">Continue to Steam</button>
          <button v-else-if="!steamId" type="button" class="button primary" @click="goToSteam(requestFor('account'))">Sign in with Steam</button>
          <a v-if="steamId" class="button" :href="`https://steamcommunity.com/profiles/${steamId}`" target="_blank" rel="noopener">Steam profile</a>
          <button v-if="steamId || (isKnownToServers && state !== 'asked')" type="button" class="button" @click="signOut">{{ steamId ? 'Sign out' : 'Sign out of the servers' }}</button>
        </div>
        <p v-if="steamId && state !== 'asked'" class="note">Signing out also signs this browser out of all servers in the Control Panel.</p>
      </section>

      <h2 class="uses">{{ tool ? 'What happens with your Steam ID' : 'Where your Steam ID is used' }}</h2>
      <section v-for="use in shown" :key="use.name" :aria-label="use.name">
        <h3 v-if="!tool"><a :href="use.link">{{ use.name }}</a></h3>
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
      <p class="note">Your Steam ID is the public number of your profile. You sign in on steamcommunity.com, so this site never sees your password, and Steam gives out nothing but the ID. It’s kept in this browser. carbonmod.gg has no accounts and doesn’t save it. Carbon’s relay looks up the name on your public profile, to show it here, and doesn’t save it either.</p>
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
  font-size: 19px;
}

h3 {
  margin-bottom: 8px;
  font-size: 16px;
}

p {
  margin-top: 8px;
  color: var(--muted);
}

section {
  margin-top: 14px;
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
  gap: 8px;
}

.id code {
  color: var(--text);
  font-size: 19px;
}

.who p:first-child {
  margin-top: 0;
}

.who b {
  display: block;
  color: var(--text);
  font-size: 21px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}

.uses {
  margin-top: 32px;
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

.steam > .button {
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
