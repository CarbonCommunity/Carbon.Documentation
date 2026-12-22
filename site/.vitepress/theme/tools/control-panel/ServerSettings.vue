<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { nameOf, useServers, type ServerEntry } from '../server/servers'
import ServerForm from './ServerForm.vue'
import { cleanAddress } from './address'
import { ask } from './ask'
import { go, slugOf } from './route'
import { toast } from './toasts'

const props = defineProps<{ entry: ServerEntry }>()
const { list, connect, disconnect, remove } = useServers()

const FIELDS = ['Address', 'Password', 'Secure', 'Bridge', 'Relay', 'AutoConnect'] as const
const read = () => {
  const { Address, Password, Secure, Bridge, Relay, AutoConnect } = props.entry.saved
  return { Address, Password, Secure, Bridge, Relay, AutoConnect }
}
const draft = reactive(read())
watch(read, (saved) => Object.assign(draft, saved))

const isChanged = computed(() => FIELDS.some((x) => draft[x] !== props.entry.saved[x]))

function save() {
  draft.Address = cleanAddress(draft.Address)
  const needsReconnect = FIELDS.some((x) => x !== 'AutoConnect' && draft[x] !== props.entry.saved[x])
  if (draft.Address !== props.entry.saved.Address) props.entry.saved.CachedHostname = ''
  Object.assign(props.entry.saved, draft)
  if (needsReconnect) {
    disconnect(props.entry)
    connect(props.entry)
    go([slugOf(props.entry, list), 'settings'], true)
  } else toast('good', 'Saved')
}

async function drop() {
  const answer = await ask({
    title: `Remove ${nameOf(props.entry)}?`,
    text: 'This takes the address and password out of this browser. Nothing on the server changes.',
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
      <h3>Remove this server</h3>
      <p class="muted">Takes it off your list in this browser.</p>
      <button type="button" class="button danger save" @click="drop">Remove server</button>
    </div>
  </div>
</template>

<style scoped>
.kind {
  margin-bottom: 14px;
}

.save {
  margin-top: 16px;
}
</style>
