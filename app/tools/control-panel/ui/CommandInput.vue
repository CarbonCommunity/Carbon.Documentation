<script setup lang="ts">
import { ChevronDown, ChevronUp } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { commandSuggester, type Suggestion } from '../command-suggestions'
import { usePanel } from '../panel'

/** The console's command line: suggests commands, and goes back to earlier ones. */
const props = defineProps<{ id: string; history: string[] }>()
const text = defineModel<string>({ required: true })

const { session } = usePanel()
const suggest = commandSuggester(session)
const input = useTemplateRef('input')
/** On-screen keyboards have no arrow keys. */
const hasArrows = !matchMedia('(pointer: coarse)').matches

// ---------- Suggestions ----------

/** The best one first. It is shown last, right above the line. */
const found = ref<Suggestion[]>([])
const picked = ref(-1)
const isClosed = ref(true)
const isFocused = ref(false)
const isOpen = computed(() => isFocused.value && !isClosed.value && found.value.length > 0)
const shown = computed(() => found.value.map((suggestion, i) => ({ ...suggestion, i, parts: split(suggestion.name) })).reverse())

function split(name: string) {
  const needle = text.value.trimStart()
  const at = name.toLowerCase().indexOf(needle.toLowerCase())
  return at < 0 ? [name, '', ''] : [name.slice(0, at), name.slice(at, at + needle.length), name.slice(at + needle.length)]
}

let timer: ReturnType<typeof setTimeout> | undefined

function onInput() {
  position = -1
  isClosed.value = false
  clearTimeout(timer)
  // Only the command itself: what comes after the space is up to each command.
  const needle = text.value.trimStart()
  if (!needle || /\s/.test(needle)) {
    close()
    return
  }
  timer = setTimeout(async () => {
    const result = await suggest(needle)
    if (text.value.trimStart() !== needle) return
    // Nothing to add when the only match is already typed.
    found.value = result.length === 1 && result[0].name.toLowerCase() === needle.toLowerCase() && !result[0].help ? [] : result
    picked.value = -1
  }, 90)
}

function close() {
  clearTimeout(timer)
  isClosed.value = true
  found.value = []
  picked.value = -1
}

function take(suggestion: Suggestion) {
  text.value = `${suggestion.name} `
  close()
  input.value?.focus()
}

// ---------- Keys ----------

/** Where Up and Down are in the history. -1 is the line being written. */
let position = -1
let draft = ''

function browse(by: number) {
  const next = Math.min(props.history.length - 1, Math.max(-1, position + by))
  if (next === position) return
  if (position === -1) draft = text.value
  position = next
  text.value = next === -1 ? draft : props.history[next]
}

function onKey(event: KeyboardEvent) {
  if (event.isComposing) return
  const by = { ArrowUp: 1, ArrowDown: -1 }[event.key]
  if (by) {
    event.preventDefault()
    if (isOpen.value) {
      picked.value = Math.max(-1, Math.min(found.value.length - 1, picked.value + by))
      void nextTick(() => document.getElementById(`${props.id}-${picked.value}`)?.scrollIntoView({ block: 'nearest' }))
    } else browse(by)
  } else if (isOpen.value && event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault()
    take(found.value[Math.max(0, picked.value)])
  } else if (isOpen.value && event.key === 'Enter' && picked.value >= 0) {
    event.preventDefault()
    take(found.value[picked.value])
  } else if (isOpen.value && event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

// Emptied from outside once the command has run.
watch(text, (value) => {
  if (value) return
  position = -1
  close()
})

onMounted(() => {
  if (matchMedia('(hover: hover)').matches) input.value?.focus({ preventScroll: true })
})
</script>

<template>
  <div class="command">
    <ul v-if="isOpen" :id="`${id}-list`" role="listbox" aria-label="Commands">
      <li v-for="suggestion in shown" :id="`${id}-${suggestion.i}`" :key="suggestion.name" role="option" :aria-selected="suggestion.i === picked" @pointerdown.prevent @click="take(suggestion)">
        <span class="name">{{ suggestion.parts[0] }}<b>{{ suggestion.parts[1] }}</b>{{ suggestion.parts[2] }}</span>
        <span class="help">{{ suggestion.help }}</span>
        <kbd v-if="suggestion.i === Math.max(0, picked)">Tab</kbd>
      </li>
    </ul>
    <input
      :id="id"
      ref="input"
      v-model="text"
      :placeholder="hasArrows ? 'Type a command, Up for earlier ones' : 'Type a command'"
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      enterkeyhint="send"
      spellcheck="false"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="isOpen"
      :aria-controls="`${id}-list`"
      :aria-activedescendant="isOpen && picked >= 0 ? `${id}-${picked}` : undefined"
      @input="onInput"
      @keydown="onKey"
      @focus="isFocused = true"
      @blur="isFocused = false"
    />
    <!-- Without taking the focus, so the keyboard stays. -->
    <template v-if="!hasArrows && history.length">
      <button type="button" class="step" aria-label="Earlier command" @pointerdown.prevent @click="close(), browse(1)"><ChevronUp :size="20" /></button>
      <button type="button" class="step" aria-label="Later command" @pointerdown.prevent @click="close(), browse(-1)"><ChevronDown :size="20" /></button>
    </template>
  </div>
</template>

<style scoped>
.command {
  display: flex;
  flex: 1;
  min-width: 0;
}

input {
  flex: 1;
  min-width: 0;
  height: 40px;
  border: 0;
  outline: 0;
  background: none;
  font: 14px var(--mono);
}

.step {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 40px;
  color: var(--muted);
}

input::placeholder {
  color: var(--faint);
}

ul {
  position: absolute;
  right: 0;
  bottom: 100%;
  left: 0;
  z-index: 5;
  max-height: min(320px, 45vh);
  margin: 0;
  padding: 6px 0;
  overflow-y: auto;
  border-top: 1px solid var(--line-strong);
  background: var(--surface);
  box-shadow: 0 -14px 30px rgb(0 0 0 / 0.35);
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: minmax(200px, max-content) minmax(0, 1fr) auto;
  gap: 20px;
  align-items: center;
  min-height: 32px;
  padding: 4px 20px 4px 39px;
  cursor: pointer;
}

li:hover,
li[aria-selected='true'] {
  background: var(--raised);
}

.name {
  color: var(--muted);
  font: 13.5px var(--mono);
}

b {
  color: var(--text);
  font-weight: 600;
}

li[aria-selected='true'] .name {
  color: var(--text);
}

.help {
  overflow: hidden;
  color: var(--faint);
  font-size: 13.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 800px) {
  input {
    font-size: 16px;
  }

  li {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding: 9px 14px;
  }

  .name {
    overflow-wrap: anywhere;
  }

  kbd {
    display: none;
  }
}
</style>
