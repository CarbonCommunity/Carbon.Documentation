<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { nextTick, onUnmounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { openConnection, useServers } from '../server/servers'
import type { ServerLink } from '../server/types'
import ConnectionHelp from './ConnectionHelp.vue'
import ServerForm from './ServerForm.vue'
import { cleanAddress } from './address'
import { go, hashOf, slugOf } from './route'

const PORT = 28507
const COMMANDS = [`c.webpanel.setport ${PORT}`, 'c.webpanel.setenabled true']

const { list, add } = useServers()
const target = reactive({ Address: '', Password: '', Secure: false, Bridge: true, AutoConnect: false })
const connection = shallowRef<ServerLink | null>(null)
const failure = ref('')
const help = useTemplateRef('help')

function connect() {
  target.Address = cleanAddress(target.Address)
  connection.value?.close()
  failure.value = ''
  connection.value = openConnection(target)
}

function keep(link?: ServerLink) {
  connection.value = null
  const entry = add({ ...target }, link)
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
        <span><b>Carbon’s panel</b>Everything: plugins, permissions, inventories, entities, the profiler and the map. Needs Carbon on the server.</span>
      </label>
      <label :class="{ picked: !target.Bridge }">
        <input v-model="target.Bridge" type="radio" name="kind" :value="false" />
        <span><b>RCON</b>Console, chat and the player list. Works on any Rust server with web RCON.</span>
      </label>
    </fieldset>

    <section v-if="target.Bridge" aria-labelledby="setup">
      <h2 id="setup">Turn the panel on</h2>
      <p>Run these two in the server console. Any free port works.</p>
      <div v-for="command in COMMANDS" :key="command" class="command">
        <code>{{ command }}</code><CopyButton :text="command" />
      </div>
      <p>The console then prints <code>Started Carbon.Bridge on port {{ PORT }} (WebControlPanel)</code>.</p>
      <p>Your password is in <code>carbon/config.webpanel.json</code>, under <code>WebAccounts</code>, next to <code>Password</code>. Carbon makes a random one the first time it starts.</p>
    </section>

    <form @submit.prevent="connect">
      <h2>Connect to it</h2>
      <ServerForm v-model="target" />
      <p class="small-text">Both are saved in this browser only. Your browser talks to the server directly, nothing goes through carbonmod.gg.</p>
      <div class="actions">
        <button v-if="connection" type="button" class="button" @click="cancel">Cancel</button>
        <button v-else type="submit" class="button primary">Connect</button>
        <span v-if="connection" role="status" class="muted">Connecting to {{ target.Address }}</span>
      </div>
    </form>

    <div v-if="failure" ref="help" class="help">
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
  padding: 28px 20px 64px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: 14px;
}

.back:hover {
  color: var(--text);
}

h1 {
  margin-top: 12px;
  font-size: 28px;
}

h2 {
  margin-bottom: 8px;
  font-size: 18px;
}

.kinds {
  display: grid;
  gap: 8px;
  margin: 20px 0 0;
  padding: 0;
  border: 0;
}

.kinds label {
  display: flex;
  gap: 12px;
  padding: 12px 14px;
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
  margin-top: 32px;
}

section p {
  margin-top: 10px;
  color: var(--muted);
}

section code {
  color: var(--text);
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

.command {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  padding: 4px 6px 4px 14px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.help :deep(section) {
  margin: 0;
  padding: 0;
}

.small-text {
  margin-top: 14px;
}

.actions {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 18px;
}
</style>
