<script setup lang="ts">
import { Check, CornerDownLeft, Search } from '@lucide/vue'
import { computed, inject, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { editorKey } from '../editor'
import type { Command } from './commands'
import { Finder, type Found, foundOf, prefabAgain } from './findable'
import PrefabThumb from './PrefabThumb.vue'

/** Everything the editor can do and everything there is on the map, by typing a few letters of it. */
const props = defineProps<{ commands: Command[]; thumbnails: Thumbnails | null }>()
const emit = defineEmits<{ close: [] }>()
const editor = inject(editorKey)!

const KEY = 'map-editor-used'
/** The IDs that were picked, the last one first. */
const used = ref<string[]>([])
try {
  used.value = JSON.parse(localStorage.getItem(KEY) ?? '[]')
} catch {
  // Nothing was kept, then.
}
const liking = (id: string) => {
  const at = used.value.indexOf(id)
  return at < 0 ? 0 : 16 - at * 0.6
}

const query = ref('')
const at = ref(0)
const input = useTemplateRef('input')
const list = useTemplateRef('list')
const finder = new Finder(editor)
const found = shallowRef<Found[]>([])

const START = ['lesson-first', 'check', 'menu View Walk around', 'menu View Whole map from above', 'menu View Only the map', 'menu Help Keys and shortcuts']
/** Before anything is typed: what was used last, then where to begin. */
const starters = computed(() => {
  const byId = new Map(props.commands.map((x) => [x.id, x]))
  const again = used.value.flatMap((id) => (byId.has(id) ? [foundOf(byId.get(id)!)] : prefabAgain(editor, id))).slice(0, 6)
  const known = new Set(again.map((x) => x.id))
  return { again, others: START.flatMap((id) => (byId.has(id) && !known.has(id) ? [foundOf(byId.get(id)!)] : [])) }
})

watch(query, () => {
  at.value = 0
  found.value = query.value.trim() ? finder.find(query.value, props.commands, liking) : [...starters.value.again, ...starters.value.others]
  void nextTick(() => list.value?.scrollTo(0, 0))
})
const heading = (index: number) => {
  if (query.value.trim()) return ''
  const { again } = starters.value
  return index === 0 && again.length ? 'Used last' : index === again.length ? 'To start with' : ''
}

const before = document.activeElement as HTMLElement | null
onMounted(() => {
  finder.prepare()
  found.value = [...starters.value.again, ...starters.value.others]
  input.value?.focus()
})

function close(isPicked = false) {
  emit('close')
  // Back to where somebody was. What was picked is about the map, so then the keys are for that.
  if (!isPicked && before?.isConnected && before !== document.body) before.focus({ preventScroll: true })
}

function pick(x: Found | undefined) {
  if (!x || x.isOff) return
  if (!/^(at|all|spot|set) /.test(x.id)) {
    used.value = [x.id, ...used.value.filter((id) => id !== x.id)].slice(0, 20)
    try {
      localStorage.setItem(KEY, JSON.stringify(used.value))
    } catch {
      // Private windows may not keep anything.
    }
  }
  close(true)
  if (x.href) window.open(x.href, '_blank', 'noopener')
  else x.run?.()
}

function step(by: number) {
  const { length } = found.value
  if (!length) return
  at.value = Math.abs(by) === 1 ? (at.value + by + length) % length : Math.min(length - 1, Math.max(0, at.value + by))
  void nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
}

function press(event: KeyboardEvent) {
  const isAgain = event.code === 'KeyK' && (event.ctrlKey || event.metaKey)
  if (event.key === 'Escape' && query.value) query.value = ''
  else if (event.key === 'Escape' || event.key === 'F1' || isAgain) close()
  else if (event.key === 'ArrowDown') step(1)
  else if (event.key === 'ArrowUp') step(-1)
  else if (event.key === 'PageDown') step(8)
  else if (event.key === 'PageUp') step(-8)
  else if (event.key === 'Enter') pick(found.value[at.value])
  else if (event.key !== 'Tab') return event.stopPropagation()
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div class="behind" @pointerdown.self="close()" @keydown="press">
    <div class="palette" role="dialog" aria-label="Search the editor">
      <label class="line"><Search :size="15" /><input ref="input" v-model="query" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" :aria-activedescendant="found.length ? `palette-${at}` : undefined" spellcheck="false" autocomplete="off" placeholder="Search tools, settings, prefabs and places" aria-label="Search the editor" /><kbd>Esc</kbd></label>
      <ul id="palette-list" ref="list" role="listbox" aria-label="Found">
        <template v-for="(x, i) in found" :key="x.id">
          <li v-if="heading(i)" class="heading" role="presentation">{{ heading(i) }}</li>
          <li :id="`palette-${i}`" role="option" :aria-selected="i === at" :aria-disabled="x.isOff" @pointermove="at = i" @click="pick(x)">
            <span class="picture"><i v-if="x.color" :style="{ background: x.color }" /><PrefabThumb v-else-if="x.path" :path="x.path" :thumbnails="thumbnails" :icon="x.icon" /><Check v-else-if="x.isOn" :size="14" /><component :is="x.icon" v-else-if="x.icon" :size="14" /></span>
            <span class="name">{{ x.name }}</span>
            <small v-if="x.note" class="note">{{ x.note }}</small>
            <small class="kind">{{ x.kind }}</small>
            <kbd v-if="x.key">{{ x.key }}</kbd>
            <CornerDownLeft v-if="i === at && !x.isOff" class="enter" :size="13" />
          </li>
        </template>
        <li v-if="!found.length" class="none">Nothing is called that. {{ editor.prefabs.isKnown.value ? 'Try fewer letters.' : 'Prefabs and monuments can be found once Rust’s folder is open.' }}</li>
      </ul>
      <p class="help"><span><kbd>place</kbd> tower</span><span><kbd>go to</kbd> launch site</span><span><kbd>H12</kbd></span><span><kbd>size 80</kbd></span><span><kbd>time 9</kbd></span></p>
    </div>
  </div>
</template>

<style scoped>
.behind {
  position: absolute;
  inset: 0;
  z-index: 90;
}

.palette {
  display: flex;
  flex-direction: column;
  width: min(620px, calc(100% - 20px));
  max-height: min(470px, calc(100% - 60px));
  margin: 40px auto 0;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  background: var(--panel);
  box-shadow: 0 22px 70px rgb(0 0 0 / 0.6);
  animation: drop 0.1s ease-out;
}

@keyframes drop {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
}

.line {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
}

.line svg {
  flex: none;
  color: var(--faint);
}

input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  color: var(--text);
  font-size: 15px;
}

ul {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

li[role='option'] {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 29px;
  padding: 0 9px 0 6px;
  border-radius: 3px;
  white-space: nowrap;
  cursor: pointer;
}

li[aria-selected='true'] {
  background: var(--picked);
  color: #fff;
}

li[aria-disabled='true'] {
  opacity: 0.45;
}

.picture {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 25px;
  color: var(--faint);
}

.picture img {
  width: 26px;
  height: 25px;
  object-fit: contain;
}

.picture i {
  width: 14px;
  height: 4px;
  border-radius: 2px;
}

li[aria-selected='true'] .picture {
  color: var(--listed);
}

.name {
  flex: none;
  overflow: hidden;
  max-width: 62%;
  text-overflow: ellipsis;
}

small {
  color: var(--faint);
  font-size: 11.5px;
}

.note {
  flex: 1;
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
}

.kind {
  flex: none;
  margin-left: auto;
}

li[aria-selected='true'] small {
  color: #d3dcc4;
}

.enter {
  flex: none;
  color: #d3dcc4;
}

.heading {
  padding: 7px 9px 3px;
  color: var(--faint);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.none {
  padding: 16px 12px;
  color: var(--muted);
}

kbd {
  flex: none;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--raised);
  color: var(--muted);
  font: inherit;
  font-size: 11.5px;
}

li[aria-selected='true'] kbd {
  background: rgb(0 0 0 / 0.25);
  color: #fff;
}

.help {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 14px;
  height: 29px;
  margin: 0;
  padding: 5px 12px;
  overflow: hidden;
  border-top: 1px solid var(--line);
  color: var(--faint);
  font-size: 11.5px;
}

@media (prefers-reduced-motion: reduce) {
  .palette {
    animation: none;
  }
}
</style>
