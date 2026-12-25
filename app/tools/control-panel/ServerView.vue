<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, useTemplateRef, watch } from 'vue'
import { isSlow, nameOf, stateOf, useServers, type ServerEntry } from '../server/servers'
import ConnectionHelp from './ConnectionHelp.vue'
import ServerSettings from './ServerSettings.vue'
import SignIn from './SignIn.vue'
import SessionView from './SessionView.vue'
import { number } from './format'
import { useNow } from './now'
import { usePoll } from './panel'
import { isPhone } from './phone'
import { go, hashOf, place, slugOf } from './route'
import { SECTIONS, lastSection, rememberSection, type Section } from './sections'
import { factsOf } from './server-text'
import { sessionOf } from './session'
import { signOutHere } from './sign-out'
import Booting from './ui/Booting.vue'
import Notice from './ui/Notice.vue'
import PhoneBar from './ui/PhoneBar.vue'

const props = defineProps<{ entry: ServerEntry }>()
const { list, connect, disconnect, remove } = useServers()

const now = useNow()
const tabs = useTemplateRef('tabs')
const state = computed(() => stateOf(props.entry))
const session = computed(() => sessionOf(props.entry))
const isQuiet = computed(() => isSlow(props.entry))
const info = computed(() => session.value?.data.info)
const isBooting = computed(() => session.value?.isBooting ?? false)
/** Counts on by itself. */
const facts = computed(() => (now.value, factsOf(props.entry)))
const slug = computed(() => slugOf(props.entry, list))

/** Known data stays on screen while the connection comes back. */
const isShown = computed(() => (state.value.status === 'online' || state.value.status === 'reconnecting') && session.value !== null)
const account = computed(() => session.value?.link.account?.value ?? null)
const permissions = computed(() => session.value?.data.permissions ?? null)
const sections = computed(() => SECTIONS.filter((x) => (!x.needsBridge || props.entry.saved.Bridge) && (!x.needsOwner || session.value?.link.account?.value?.isOwner) && (x.needs.length === 0 || x.needs.some((name) => permissions.value?.[name]))))
const current = computed(() => sections.value.find((x) => x.id === place.section))
/** A new connection starts every section over, except the 3D map: that takes long to load and carries on by itself. */
const keyOf = (section: Section) => (section.id === 'map' ? section.id : `${section.id} ${session.value?.data.visit}`)
/** Changing or removing the server has to work without being let in. */
const isLetIn = computed(() => !!permissions.value && !session.value?.data.problem)
const isKnown = computed(() => SECTIONS.some((x) => x.id === place.section))
const secondsLeft = computed(() => (state.value.status === 'reconnecting' ? Math.max(0, Math.ceil((state.value.at - now.value) / 1000)) : 0))

watch(
  () => [place.section, permissions.value] as const,
  () => {
    if (!isKnown.value) go([slug.value, lastSection()], true)
    else if (permissions.value && !current.value) go([slug.value, 'overview'], true)
    else if (current.value) rememberSection(current.value)
    void nextTick(() => tabs.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }))
  },
  { immediate: true }
)

usePoll(
  () => (state.value.status === 'online' ? session.value?.refreshInfo().then(() => {}) : undefined),
  () => (isBooting.value ? 2000 : 5000)
)

/** Alt with the number of a section opens it. */
function onKey(event: KeyboardEvent) {
  if (!event.altKey || event.ctrlKey || event.metaKey || !event.code.startsWith('Digit')) return
  const index = (Number(event.code.slice(5)) + 9) % 10
  const section = sections.value[index]
  if (!section) return
  event.preventDefault()
  go([slug.value, section.id])
}

function leave() {
  if (!props.entry.isDemo) return disconnect(props.entry)
  go([])
  remove(props.entry)
}

onMounted(() => addEventListener('keydown', onKey))
onUnmounted(() => removeEventListener('keydown', onKey))
</script>

<template>
  <div class="server">
    <header>
      <a class="back" :href="hashOf()" target="_self" aria-label="Servers"><ChevronLeft :size="isPhone ? 24 : 16" /><template v-if="!isPhone"> Servers</template></a>
      <div class="who">
        <h1 class="ellipsis" :title="nameOf(entry)">{{ nameOf(entry) }}</h1>
        <span v-if="entry.isDemo" class="tag ember">Demo</span>
        <span v-else-if="isQuiet" class="tag warn" title="The server takes long to answer. The connection is still open.">Slow connectivity</span>
        <span v-else-if="state.status === 'online' && isBooting" class="tag warn">Starting</span>
        <span v-else-if="state.status === 'online'" class="tag good">Online</span>
        <span v-else-if="state.status === 'signin'" class="tag warn">Not signed in</span>
        <span v-else-if="state.status === 'reconnecting'" class="tag warn">Reconnecting</span>
        <span v-if="!entry.saved.Bridge" class="tag" title="Only the console, chat and players">WebRCON</span>
      </div>
      <p v-if="isShown && info && !isBooting" class="live numbers">
        <span
          ><b>{{ number(info.players) }}</b> / {{ number(info.maxPlayers) }} players</span
        >
        <span
          ><b>{{ Math.round(info.framerate) }}</b> FPS</span
        >
      </p>
      <div v-if="isShown && !isPhone" class="session">
        <template v-if="account && !entry.isDemo">
          <span class="account ellipsis" :title="account.steamId">{{ account.name }}</span>
          <button type="button" class="button small quiet" :disabled="state.status !== 'online'" title="This browser has to sign in with Steam again" @click="signOutHere(entry)">Sign out</button>
        </template>
        <button type="button" class="button small quiet" :title="account && !entry.isDemo ? 'You stay signed in for next time' : undefined" @click="leave">{{ entry.isDemo ? 'Leave demo' : 'Disconnect' }}</button>
      </div>
    </header>

    <p v-if="state.status === 'reconnecting'" class="banner" role="status">
      <span>
        <template v-if="isQuiet">Slow connectivity: still waiting for the server to answer. It may be starting.</template>
        <template v-else-if="secondsLeft">The connection was lost. Next try in {{ secondsLeft }}s.</template>
        <template v-else>The connection was lost. Trying again.</template>
        What you see is from before.
        <template v-if="state.attempt > 3">If it’s running, its address may have changed.</template>
      </span>
      <button type="button" class="button small" @click="connect(entry)">Try now</button>
      <button type="button" class="button small quiet" @click="disconnect(entry)">Stop</button>
    </p>
    <p v-else-if="isQuiet && isShown" class="banner" role="status">Slow connectivity: the server isn’t answering right now{{ isBooting ? ', it’s still starting' : '' }}. The connection stays open, and this goes on once it does.</p>
    <p v-else-if="isBooting && isShown" class="banner" role="status">The server is still starting. What’s blurred opens by itself once it’s ready.</p>

    <template v-if="isShown && session">
      <nav v-if="!isPhone" ref="tabs" aria-label="Server">
        <a v-for="(section, i) in sections" :key="section.id" :href="hashOf(slug, section.id)" target="_self" :class="{ closed: isBooting && section.needsServer }" :aria-current="place.section === section.id ? 'page' : undefined" :title="isBooting && section.needsServer ? 'Opens once the server has started' : [section.short && section.label, i < 10 && `Alt + ${(i + 1) % 10}`].filter(Boolean).join(', ') || undefined">
          <component :is="section.icon" :size="17" />{{ section.short ?? section.label }}
        </a>
      </nav>
      <main :class="{ waiting: !isLetIn }">
        <Notice v-if="session.data.problem" title="The server didn’t say what you may do" :text="session.data.problem">
          <button type="button" class="button" @click="session.start()">Try again</button>
        </Notice>
        <Notice v-else-if="!permissions" title="Signing in" is-loading />
        <Booting v-else-if="isBooting && current?.needsServer" :key="current.id" :section="current.id" />
        <SessionView v-else-if="current" :key="keyOf(current)" :entry="entry" :session="session" :section="current" />
        <ServerSettings v-if="!isLetIn && place.section === 'settings'" class="connection" :entry="entry" />
      </main>
      <PhoneBar v-if="isPhone" class="sections" :sections="sections" :slug="slug" :is-booting="isBooting">
        <span v-if="account && !entry.isDemo" class="account ellipsis">{{ account.name }}</span>
        <button v-if="account && !entry.isDemo" type="button" class="button" :disabled="state.status !== 'online'" @click="signOutHere(entry)">Sign out</button>
        <button type="button" class="button" @click="leave">{{ entry.isDemo ? 'Leave demo' : 'Disconnect' }}</button>
      </PhoneBar>
    </template>

    <div v-else class="offline">
      <Notice v-if="state.status === 'connecting'" :title="isQuiet ? 'Slow connectivity' : 'Connecting'" :text="isQuiet ? 'No answer yet, still waiting. The server may be starting. If this stays, check its address.' : facts" is-loading>
        <button type="button" class="button" @click="disconnect(entry)">Cancel</button>
      </Notice>
      <SignIn v-else-if="state.status === 'signin'" :state="state" @answer="(answer) => entry.connection?.signIn?.(answer)">
        <button type="button" class="button quiet" @click="disconnect(entry)">Cancel</button>
      </SignIn>
      <ConnectionHelp v-else-if="state.status === 'failed'" :saved="entry.saved" :reason="state.reason">
        <button type="button" class="button primary" @click="connect(entry)">Try again</button>
      </ConnectionHelp>
      <Notice v-else title="Not connected" :text="facts">
        <button type="button" class="button primary" @click="connect(entry)">Connect</button>
      </Notice>
      <ServerSettings v-if="!entry.isDemo && (state.status !== 'connecting' || place.section === 'settings')" class="connection" :entry="entry" />
    </div>
  </div>
</template>

<style scoped>
.server {
  display: grid;
  grid-template: auto auto minmax(0, 1fr) / 158px minmax(0, 1fr);
  height: 100%;
}

header,
.banner,
.offline {
  grid-column: 1 / -1;
}

header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 38px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--line);
}

.back {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: 13px;
}

.back:hover {
  color: var(--text);
}

.who {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.session {
  display: flex;
  align-items: center;
  min-width: 0;
}

.account {
  max-width: 180px;
  margin-right: 4px;
  padding-left: 12px;
  border-left: 1px solid var(--line);
  font-size: 13px;
}

h1 {
  font-size: 14.5px;
}

.live {
  display: flex;
  gap: 14px;
  color: var(--muted);
  font-size: 13px;
  white-space: nowrap;
}

.live b {
  color: var(--text);
  font-weight: 620;
}

.banner {
  grid-row: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  color: var(--warn);
  font-size: 13px;
}

.banner span {
  flex: 1 1 260px;
}

nav {
  grid-row: 3;
  padding: 8px 6px;
  overflow-y: auto;
  border-right: 1px solid var(--line);
}

nav a {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding: 4px 8px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13px;
  font-weight: 520;
  line-height: 1.3;
}

nav svg {
  flex: none;
}

nav a:hover {
  color: var(--text);
}

nav a.closed {
  filter: blur(1.4px);
  opacity: 0.55;
}

nav a.closed:is(:hover, :focus-visible, [aria-current]) {
  filter: none;
  opacity: 0.8;
}

nav a[aria-current] {
  background: var(--raised);
  color: var(--text);
}

nav a[aria-current] svg {
  color: var(--ember);
}

main {
  grid-row: 3;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

main.waiting {
  overflow-y: auto;
}

.offline {
  grid-row: 3;
  overflow-y: auto;
}

.connection {
  max-width: 620px;
  margin: 0 auto;
}

@media (max-width: 800px) {
  .server {
    grid-template: auto auto minmax(0, 1fr) auto / minmax(0, 1fr);
  }

  header {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    gap: 0;
    padding: 6px 12px 6px 0;
  }

  .back {
    grid-row: 1 / 3;
    justify-content: center;
    align-self: stretch;
  }

  .who,
  .live {
    grid-column: 2;
  }

  .live {
    gap: 14px;
    font-size: 13px;
    line-height: 1.4;
  }

  .banner {
    padding: 8px 12px;
    font-size: 14px;
  }

  .sections {
    grid-row: 4;
  }

  .account {
    flex: 1;
    max-width: none;
    padding-left: 4px;
    border: 0;
  }

  .sections .button {
    flex: 1;
    min-height: 44px;
  }

  .offline {
    grid-row: 3 / -1;
  }
}
</style>

<!-- With a server open, a small screen is all the panel's. The site's bar is back on the list of servers. -->
<style>
@media (max-width: 800px), (max-height: 500px) and (pointer: coarse) {
  :root:has(.panel > .server) {
    --bar: 0px;
    /* Pulling down would load the page again and drop the connection. */
    overscroll-behavior-y: none;
  }

  :root:has(.panel > .server) .scenes > .bar {
    display: none;
  }
}
</style>
