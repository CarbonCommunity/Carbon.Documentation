<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { chatInput, readLog } from '../server/calls'
import { isOnline, nameOf, useServers, type ServerEntry } from '../server/servers'
import { plural } from './format'
import { sessionOf } from './session'
import { messageOf } from './toasts'
import Modal from './ui/Modal.vue'

/** One command or chat message for several servers at once. */
const emit = defineEmits<{ close: [] }>()
const { list } = useServers()

/** How long to collect what a server prints after the command. */
const LISTEN = 2000
const MAX_LINES = 6

const isChat = ref(false)
const text = ref(list[0]?.saved.LastGlobalCommand ?? '')
const typed = ref('')
const picked = reactive(new Set<number>())
const results = reactive(new Map<number, { status: string; lines: string[] }>())
const isRunning = ref(false)

const targets = computed(() => list.filter((x) => isOnline(x) && sessionOf(x)!.can(isChat.value ? 'chat_input' : 'console_input')))
const chosen = computed(() => targets.value.filter((x) => picked.has(x.key)))
const isReady = computed(() => text.value.trim() !== '' && chosen.value.length > 0 && !isRunning.value && (chosen.value.length < 2 || typed.value.trim() === String(chosen.value.length)))

async function runOn(entry: ServerEntry) {
  const session = sessionOf(entry)!
  const result = reactive({ status: '', lines: [] as string[] })
  results.set(entry.key, result)
  let stop = () => {}
  try {
    if (isChat.value) {
      const { ChatUsername, ChatColor, ChatUserId } = entry.saved
      chatInput(session.link, { username: ChatUsername, color: ChatColor, userId: ChatUserId, message: text.value })
      result.status = 'Sent'
      return
    }
    entry.saved.LastGlobalCommand = text.value
    stop = session.link.on('ConsoleLog', (r) => {
      if (result.lines.length < MAX_LINES) result.lines.push(readLog(r).message)
    })
    session.run(text.value)
    result.status = 'Sent, reading the console'
    await new Promise((resolve) => setTimeout(resolve, LISTEN))
    result.status = result.lines.length ? 'Sent. The console then printed:' : 'Sent. It printed nothing.'
  } catch (error) {
    result.status = `Not sent. ${messageOf(error)}`
  } finally {
    stop()
  }
}

async function run() {
  isRunning.value = true
  results.clear()
  await Promise.all(chosen.value.map(runOn))
  typed.value = ''
  isRunning.value = false
}
</script>

<template>
  <Modal title="Run on several servers" @close="emit('close')">
    <form @submit.prevent="isReady && run()">
      <div class="segments" role="group" aria-label="What to send">
        <button type="button" :aria-pressed="!isChat" @click="isChat = false">Command</button>
        <button type="button" :aria-pressed="isChat" @click="isChat = true">Chat message</button>
      </div>
      <label class="labeled">
        {{ isChat ? 'Message to all players' : 'Console command' }}
        <input v-model="text" class="field" :class="{ mono: !isChat }" :placeholder="isChat ? 'Restarting in five minutes' : 'c.version'" autocomplete="off" :spellcheck="isChat" />
      </label>
      <fieldset>
        <legend>Servers</legend>
        <p v-if="targets.length === 0" class="small-text">None of the connected servers lets you do this.</p>
        <div v-for="entry in targets" :key="entry.key">
          <label class="check"><input type="checkbox" :checked="picked.has(entry.key)" @change="picked.has(entry.key) ? picked.delete(entry.key) : picked.add(entry.key)" />{{ nameOf(entry) }}</label>
          <div v-if="results.get(entry.key)" class="result" role="status">
            <p class="small-text">{{ results.get(entry.key)!.status }}</p>
            <pre v-if="results.get(entry.key)!.lines.length" class="mono">{{ results.get(entry.key)!.lines.join('\n') }}</pre>
          </div>
        </div>
      </fieldset>
      <label v-if="chosen.length > 1" class="labeled">
        <span
          >Type <b>{{ chosen.length }}</b> to run it on {{ plural(chosen.length, 'server') }}</span
        >
        <input v-model="typed" class="field short" inputmode="numeric" autocomplete="off" />
      </label>
      <button type="submit" class="button primary" :disabled="!isReady">{{ isRunning ? 'Running' : isChat ? 'Send' : 'Run' }}</button>
    </form>
  </Modal>
</template>

<style scoped>
form {
  display: grid;
  gap: 16px;
}

.segments {
  justify-self: start;
}

fieldset {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 6px;
  font-size: 13.5px;
  font-weight: 540;
}

.result {
  margin: 2px 0 6px 26px;
}

pre {
  max-height: 140px;
  margin-top: 4px;
  padding: 8px 10px;
  overflow: auto;
  border-radius: var(--radius);
  background: var(--bg-sunken);
  white-space: pre-wrap;
}

.short {
  width: 120px;
}

form > .button {
  justify-self: end;
}
</style>
