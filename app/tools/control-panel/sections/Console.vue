<script setup lang="ts">
import { ArrowDown, Download, Eraser } from '@lucide/vue'
import { computed, ref, useTemplateRef } from 'vue'
import { clock, number } from '../format'
import { usePanel } from '../panel'
import type { LogEntry } from '../session'
import { messageOf, toast } from '../toasts'
import CommandInput from '../ui/CommandInput.vue'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'

const HISTORY = 60
/** Carbon can cut longer commands off without a word. */
const SAFE_LENGTH = 256

const { entry, session, can } = usePanel()
const list = useTemplateRef('list')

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
  const found = session.logs.value.filter((line) => line.isRestart || (matches[level.value](line) && (!needle || line.message.toLowerCase().includes(needle))))
  // A restart only separates something when there are lines before it.
  return found.filter((line, i) => !line.isRestart || (i > 0 && !found[i - 1].isRestart))
})
/** Lines with a lower ID are from before the last restart. */
const currentRun = computed(() => session.logs.value.findLast((x) => x.isRestart)?.id ?? -1)
const isFiltered = computed(() => level.value !== 'all' || search.value.trim() !== '')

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

</script>

<template>
  <div class="section">
    <div class="toolbar">
      <div class="segments" role="group" aria-label="Which lines to show">
        <button type="button" :aria-pressed="level === 'all'" @click="level = 'all'">All</button>
        <button type="button" :aria-pressed="level === 'warnings'" @click="level = 'warnings'">Warnings <span class="numbers">{{ number(counts.warnings) }}</span></button>
        <button type="button" :aria-pressed="level === 'errors'" @click="level = 'errors'">Errors <span class="numbers">{{ number(counts.errors) }}</span></button>
      </div>
      <input v-model="search" type="search" class="field own-row" placeholder="Find in the console" aria-label="Find in the console" />
      <button type="button" class="button small quiet end" aria-label="Save" :disabled="lines.length === 0" @click="save"><Download :size="15" /><span class="extra-words">Save</span></button>
      <button type="button" class="button small quiet" :disabled="session.logs.value.length === 0" aria-label="Clear" title="Only empties this view, not the server’s log" @click="session.clearLogs()"><Eraser :size="15" /><span class="extra-words">Clear</span></button>
    </div>

    <div class="output">
      <VirtualList v-if="lines.length" ref="list" :items="lines" :row-height="20" label="Console" follows-end>
        <template #default="{ item }">
          <div v-if="item.isRestart" class="restart" :class="{ old: item.id < currentRun }"><span>{{ item.message }} <time>{{ clock(item.time) }}</time></span></div>
          <div v-else class="line" :class="{ old: item.id < currentRun, warning: item.type === 'Warning', error: isError(item), input: item.isInput }">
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
      <CommandInput id="command" v-model="command" :history="entry.saved.CommandHistory" />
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
  padding: 6px 0;
}

.line {
  display: grid;
  grid-template-columns: 68px 14px minmax(0, 1fr);
  padding: 1px 12px;
  font: 12.5px/18px var(--mono);
}

.line:hover {
  background: var(--surface);
}

/* Everything before the last restart. */
.old {
  opacity: 0.5;
}

.old:hover {
  opacity: 1;
}

.restart {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  color: var(--muted);
  font: 12.5px/18px var(--mono);
}

.restart::before,
.restart::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--line-strong);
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
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 8px 6px 12px;
  border-top: 1px solid var(--line);
}

.entry label {
  color: var(--ember);
  font-family: var(--mono);
}

.entry:focus-within {
  border-top-color: var(--ember);
}

.long {
  color: var(--warn);
  font-size: 12.5px;
}

@media (max-width: 800px) {
  .toolbar {
    gap: 8px 0;
  }

  .toolbar .button {
    width: 40px;
    padding: 0;
  }

  .segments > button {
    padding-inline: 9px;
  }

  /* The message goes on below its time, over the whole width. */
  .line {
    display: block;
    padding: 3px 12px;
    font-size: 12px;
    line-height: 18px;
  }

  .line time,
  .level:not(:empty) {
    margin-right: 8px;
  }

  .entry {
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px 8px 6px 14px;
  }
}
</style>
