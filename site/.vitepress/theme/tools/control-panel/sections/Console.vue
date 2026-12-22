<script setup lang="ts">
import { ArrowDown, Download, Eraser } from '@lucide/vue'
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { clock, number } from '../format'
import { usePanel } from '../panel'
import type { LogEntry } from '../session'
import { messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'

const HISTORY = 60
/** Carbon can cut longer commands off without a word. */
const SAFE_LENGTH = 256

const { entry, session, can } = usePanel()
const list = useTemplateRef('list')
const input = useTemplateRef('input')

const search = ref('')
const level = ref<'all' | 'warnings' | 'errors'>('all')
const command = ref('')

const isError = (line: LogEntry) => line.type === 'Error' || line.type === 'Exception' || line.type === 'Assert'
const matches = {
  all: () => true,
  warnings: (line: LogEntry) => line.type === 'Warning',
  errors: isError,
}
const counts = computed(() => ({ warnings: session.logs.value.filter(matches.warnings).length, errors: session.logs.value.filter(isError).length }))

const lines = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return session.logs.value.filter((line) => matches[level.value](line) && (!needle || line.message.toLowerCase().includes(needle)))
})
const isFiltered = computed(() => level.value !== 'all' || search.value.trim() !== '')

// ---------- Typing ----------

/** Where Up and Down are in the history. -1 is the line being written. */
let position = -1
let draft = ''

function browse(by: number) {
  const history = entry.saved.CommandHistory
  const next = Math.min(history.length - 1, Math.max(-1, position + by))
  if (next === position) return
  if (position === -1) draft = command.value
  position = next
  command.value = next === -1 ? draft : history[next]
}

function run() {
  const text = command.value.trim()
  if (!text) return
  try {
    session.run(text)
  } catch (error) {
    toast('bad', `The command wasn’t sent. ${messageOf(error)}`)
    return
  }
  entry.saved.CommandHistory = [text, ...entry.saved.CommandHistory.filter((x) => x !== text)].slice(0, HISTORY)
  command.value = ''
  position = -1
  list.value?.toEnd()
}

function save() {
  const text = lines.value.map((x) => `${new Date(x.time * 1000).toISOString()} ${x.isInput ? '>' : `[${x.type}]`} ${x.message}`).join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  link.download = 'console.txt'
  link.click()
  URL.revokeObjectURL(link.href)
}

onMounted(() => {
  if (matchMedia('(hover: hover)').matches) input.value?.focus({ preventScroll: true })
})
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <div class="segments" role="group" aria-label="Which lines to show">
        <button type="button" :aria-pressed="level === 'all'" @click="level = 'all'">All</button>
        <button type="button" :aria-pressed="level === 'warnings'" @click="level = 'warnings'">Warnings <span class="numbers">{{ number(counts.warnings) }}</span></button>
        <button type="button" :aria-pressed="level === 'errors'" @click="level = 'errors'">Errors <span class="numbers">{{ number(counts.errors) }}</span></button>
      </div>
      <input v-model="search" type="search" class="field" placeholder="Find in the console" aria-label="Find in the console" />
      <button type="button" class="button small quiet end" :disabled="lines.length === 0" @click="save"><Download :size="15" />Save</button>
      <button type="button" class="button small quiet" :disabled="session.logs.value.length === 0" title="Only empties this view, not the server’s log" @click="session.clearLogs()"><Eraser :size="15" />Clear</button>
    </div>

    <div class="output">
      <VirtualList v-if="lines.length" ref="list" :items="lines" :row-height="22" label="Console" follows-end>
        <template #default="{ item }">
          <div class="line" :class="{ warning: item.type === 'Warning', error: isError(item), input: item.isInput }">
            <time>{{ clock(item.time) }}</time>
            <span class="level">{{ item.isInput ? '>' : isError(item) ? 'E' : item.type === 'Warning' ? 'W' : '' }}</span>
            <span class="message">{{ item.message }}</span>
          </div>
        </template>
      </VirtualList>
      <Notice v-else-if="!can('console_view')" title="Your account can’t read the console" text="It can run commands, and their answers show up here." />
      <Notice v-else-if="isFiltered" title="No lines match"><button type="button" class="button" @click="(level = 'all'), (search = '')">Show all lines</button></Notice>
      <Notice v-else title="Nothing printed yet" text="New lines show up here as the server prints them." />
      <button v-if="lines.length && list && !list.isAtEnd" type="button" class="button small jump" @click="list.toEnd()"><ArrowDown :size="15" />Newest</button>
    </div>

    <form v-if="can('console_input')" class="entry" @submit.prevent="run">
      <label for="command" aria-label="Command">&gt;</label>
      <input
        id="command"
        ref="input"
        v-model="command"
        placeholder="Type a command, Up for earlier ones"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        @keydown.up.prevent="browse(1)"
        @keydown.down.prevent="browse(-1)"
      />
      <span v-if="command.length > SAFE_LENGTH" class="long" role="status">{{ command.length }} characters. Some Carbon versions cut off after {{ SAFE_LENGTH }}.</span>
      <button type="submit" class="button small" :disabled="!command.trim()">Run</button>
    </form>
    <p v-else class="entry small-text">Your account can’t run commands here.</p>
  </div>
</template>

<style scoped>
.output {
  position: relative;
  display: grid;
  min-height: 0;
  background: var(--bg-sunken);
}

.output :deep(.virtual) {
  padding: 8px 0;
}

.line {
  display: grid;
  grid-template-columns: 68px 14px minmax(0, 1fr);
  padding: 1px 20px;
  font: 13px/20px var(--mono);
}

.line:hover {
  background: var(--surface);
}

time {
  color: var(--faint);
}

.message {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.warning .level,
.warning .message {
  color: var(--warn);
}

.error .level,
.error .message {
  color: var(--bad);
}

.input .level,
.input .message {
  color: var(--ember);
}

.jump {
  position: absolute;
  right: 20px;
  bottom: 14px;
}

.entry {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  padding: 8px 12px 8px 20px;
  border-top: 1px solid var(--line);
}

.entry label {
  color: var(--ember);
  font-family: var(--mono);
}

.entry input {
  flex: 1;
  min-width: 0;
  height: 36px;
  border: 0;
  outline: 0;
  background: none;
  font: 14px var(--mono);
}

.entry:focus-within {
  border-top-color: var(--ember);
}

.entry input::placeholder {
  color: var(--faint);
}

.long {
  color: var(--warn);
  font-size: 13px;
}

@media (max-width: 700px) {
  .line {
    grid-template-columns: 62px 12px minmax(0, 1fr);
    padding-inline: 12px;
    font-size: 12px;
  }

  .entry {
    flex-wrap: wrap;
    padding-left: 14px;
  }

  .entry input {
    font-size: 16px;
  }
}
</style>
