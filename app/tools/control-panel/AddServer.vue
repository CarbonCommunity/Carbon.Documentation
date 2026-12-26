<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { desktopApp } from '../map-editor/model/desktop'
import { openConnection, useServers } from '../server/servers'
import { openAccount, steamId } from '../server/steam'
import type { ServerLink } from '../server/types'
import { BridgeConnection } from '../server/bridge'
import ConnectionHelp from './ConnectionHelp.vue'
import ServerForm from './ServerForm.vue'
import SignIn from './SignIn.vue'
import { cleanAddress, usesRelay } from './address'
import { go, hashOf, slugOf } from './route'

const PORT = 28507
const isApp = !!desktopApp()

const { list, add } = useServers()
const target = ref({ Address: '', Password: '', Secure: false, Bridge: true, Relay: true, AutoConnect: false })
const commands = computed(() => [target.value.Relay ? 'c.webpanel.setrelay true' : `c.webpanel.setport ${PORT}`, 'c.webpanel.setenabled true'])
const connection = shallowRef<ServerLink | null>(null)
const failure = ref('')
/** Steam's part, while the server doesn't know this browser. */
const signIn = computed(() => {
  const state = connection.value?.state.value
  return state?.status === 'signin' ? state : null
})
const help = useTemplateRef('help')

function connect() {
  target.value.Address = cleanAddress(target.value.Address)
  connection.value?.close()
  failure.value = ''
  connection.value = openConnection(target.value)
}

function keep(link?: ServerLink) {
  connection.value = null
  if (link instanceof BridgeConnection && link.isPasswordObsolete) target.value.Password = ''
  // RCON's password stays behind when someone changes their mind.
  const entry = add({ ...target.value }, link)
  go([slugOf(entry, list), 'overview'])
}

function cancel() {
  connection.value?.close()
  connection.value = null
}

watch(
  () => connection.value?.state.value,
  (state) => {
    if (state?.status === 'online') keep(connection.value!)
    if (state?.status === 'signin') void nextTick(() => help.value?.scrollIntoView({ block: 'center' }))
    if (state?.status === 'failed') {
      failure.value = state.reason
      connection.value = null
      // It opens below the form, often past the bottom of the screen.
      void nextTick(() => help.value?.scrollIntoView({ block: 'center' }))
    }
  }
)
onUnmounted(cancel)
</script>

<template>
  <div class="page">
    <a class="back" :href="hashOf()" target="_self"><ChevronLeft :size="16" /> Servers</a>
    <h1>Add a server</h1>

    <fieldset class="kinds">
      <legend class="sr-only">Kind of connection</legend>
      <label :class="{ picked: target.Bridge }">
        <input v-model="target.Bridge" type="radio" name="kind" :value="true" />
        <span><b>Bridge</b>Everything: plugins, permissions, inventories, entities, the profiler and the map. Needs Carbon on the server.</span>
      </label>
      <label :class="{ picked: !target.Bridge }">
        <input v-model="target.Bridge" type="radio" name="kind" :value="false" />
        <span><b>WebRCON</b>Console, chat and the player list. Works on any Rust server that has it on.</span>
      </label>
    </fieldset>

    <section v-if="target.Bridge" aria-labelledby="setup">
      <h2 id="setup">Turn the panel on</h2>
      <div class="segments" role="group" aria-label="How to reach it">
        <button type="button" :aria-pressed="target.Relay" @click="target.Relay = true">Relay</button>
        <button type="button" :aria-pressed="!target.Relay" @click="target.Relay = false">Direct</button>
      </div>
      <p v-if="target.Relay">The server connects out to Carbon’s relay and so does this page. You don’t need an open port or a certificate. What they send each other is encrypted, and the relay can’t read it.</p>
      <p v-else>{{ isApp ? 'The app connects to a port on your server. The port has to be open.' : 'This page connects to a port on your server. The port has to be open, and a page on https can only do it when the server has a certificate.' }}</p>
      <p>Run these two in the server console.<template v-if="!target.Relay"> Any free port works.</template></p>
      <div v-for="command in commands" :key="command" class="command">
        <code>{{ command }}</code><CopyButton :text="command" />
      </div>
      <p v-if="target.Relay">The console then prints <code>Connected to the relay</code> and the ID of your server.</p>
      <p v-else>The console then prints <code>Started Carbon.Bridge on port {{ PORT }} (WebControlPanel)</code>.</p>
      <p>If the server is yours, also say who you are. Everyone else gets an account from you in the panel.</p>
      <div v-if="steamId" class="command">
        <code>c.webpanel.setowner {{ steamId }}</code><CopyButton :text="`c.webpanel.setowner ${steamId}`" />
      </div>
      <button v-else type="button" class="button owner" @click="openAccount()">Sign in with Steam to get the command</button>
    </section>

    <form @submit.prevent="connect">
      <h2>Connect to it</h2>
      <ServerForm v-model="target" is-reach-picked />
      <p class="small-text">This is saved in this {{ isApp ? 'app' : 'browser' }} only. <template v-if="!usesRelay(target)">{{ isApp ? 'It' : 'Your browser' }} talks to the server directly, nothing goes through carbonmod.gg.</template></p>
      <div class="actions">
        <button v-if="connection" type="button" class="button" @click="cancel">Cancel</button>
        <button v-else type="submit" class="button primary">Connect</button>
        <span v-if="connection && !signIn" role="status" class="muted">Connecting {{ target.Relay ? 'through the relay' : `to ${target.Address}` }}<template v-if="connection.isSlow.value">. Slow connectivity: no answer yet, still waiting. If this stays, check the {{ target.Relay && target.Bridge ? 'ID' : 'address and port' }}.</template></span>
      </div>
    </form>

    <div v-if="signIn" ref="help" class="help">
      <SignIn :state="signIn" @answer="(answer) => connection?.signIn?.(answer)">
        <button type="button" class="button quiet" @click="keep(connection!)">Save it for later</button>
      </SignIn>
    </div>
    <div v-else-if="failure" ref="help" class="help">
      <ConnectionHelp :saved="target" :reason="failure">
        <button type="button" class="button" @click="keep()">Save it anyway</button>
      </ConnectionHelp>
    </div>
  </div>
</template>

<style scoped>
.page {
  max-width: 660px;
  margin: 0 auto;
  padding: 18px 12px 40px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: 13px;
}

.back:hover {
  color: var(--text);
}

h1 {
  margin-top: 8px;
  font-size: 22px;
}

h2 {
  margin-bottom: 6px;
  font-size: 15px;
}

.kinds {
  display: grid;
  gap: 6px;
  margin: 12px 0 0;
  padding: 0;
  border: 0;
}

.kinds label {
  display: flex;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--muted);
  cursor: pointer;
}

.kinds .picked {
  border-color: var(--ember-line);
  background: var(--surface);
}

.kinds input {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 3px 0 0;
  accent-color: var(--ember);
}

.kinds b {
  display: block;
  color: var(--text);
  font-weight: 600;
}

section,
form {
  margin-top: 20px;
}

section p {
  margin-top: 7px;
  color: var(--muted);
}

section code {
  color: var(--text);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.command {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding: 4px 4px 4px 10px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.owner {
  margin-top: 7px;
}

.help {
  margin-top: 18px;
}

.help :deep(section) {
  margin: 0;
  padding: 0;
}

.small-text {
  margin-top: 10px;
}

.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
</style>
