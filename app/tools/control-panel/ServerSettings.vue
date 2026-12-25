<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { nameOf, useServers, type ServerEntry } from '../server/servers'
import ServerForm from './ServerForm.vue'
import { cleanAddress } from './address'
import { ask } from './ask'
import { go, place, slugOf } from './route'
import { toast } from './toasts'

const props = defineProps<{ entry: ServerEntry }>()
const { list, connect, disconnect, duplicate, remove } = useServers()

const FIELDS = ['Address', 'Password', 'Secure', 'Bridge', 'Relay', 'AutoConnect'] as const
const read = () => {
  const { Address, Password, Secure, Bridge, Relay, AutoConnect } = props.entry.saved
  return { Address, Password, Secure, Bridge, Relay, AutoConnect }
}
const draft = ref(read())
watch(read, (saved) => Object.assign(draft.value, saved))

const isChanged = computed(() => FIELDS.some((x) => draft.value[x] !== props.entry.saved[x]))

function save() {
  draft.value.Address = cleanAddress(draft.value.Address)
  const needsReconnect = FIELDS.some((x) => x !== 'AutoConnect' && draft.value[x] !== props.entry.saved[x])
  if (draft.value.Address !== props.entry.saved.Address) Object.assign(props.entry.saved, { CachedHostname: '', LastSeen: null })
  Object.assign(props.entry.saved, draft.value)
  if (needsReconnect) {
    // The address of this page has the server's address in it.
    go([slugOf(props.entry, list), place.section], true)
    if (props.entry.connection) {
      disconnect(props.entry)
      connect(props.entry)
      return
    }
  }
  toast('good', 'Saved')
}

function copy() {
  go([slugOf(duplicate(props.entry), list), 'settings'])
  toast('good', 'Duplicated. This is the copy')
}

async function drop() {
  const answer = await ask({
    title: `Remove ${nameOf(props.entry)}?`,
    text: 'This takes it out of this browser. Nothing on the server changes.',
    confirm: 'Remove',
    isDangerous: true,
  })
  if (answer === null) return
  remove(props.entry)
  go([])
}
</script>

<template>
  <div>
    <form v-if="!entry.isDemo" class="block" @submit.prevent="save">
      <h3>Connection</h3>
      <div class="segments kind" role="group" aria-label="Kind of connection">
        <button type="button" :aria-pressed="draft.Bridge" @click="draft.Bridge = true">Bridge</button>
        <button type="button" :aria-pressed="!draft.Bridge" @click="draft.Bridge = false">WebRCON</button>
      </div>
      <ServerForm v-model="draft" />
      <button type="submit" class="button save" :disabled="!isChanged">Save</button>
    </form>
    <div v-if="!entry.isDemo" class="block">
      <h3>Duplicate this server</h3>
      <p class="muted">Adds a copy with the same settings to your list, for you to change.</p>
      <button type="button" class="button save" @click="copy">Duplicate server</button>
    </div>
    <div v-if="!entry.isDemo" class="block">
      <h3>Remove this server</h3>
      <p class="muted">Takes it off your list in this browser.</p>
      <button type="button" class="button danger save" @click="drop">Remove server</button>
    </div>
  </div>
</template>

<style scoped>
.kind {
  margin-bottom: 10px;
}

.save {
  margin-top: 12px;
}
</style>
