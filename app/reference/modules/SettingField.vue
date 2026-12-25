<script setup lang="ts">
import { Plus, RotateCcw, X } from '@lucide/vue'
import { computed, ref, useId } from 'vue'
import InlineText from '../api/InlineText.vue'
import { complete, isSame } from './settings'
import type { Json, JsonObject, Setting } from './types'

const props = defineProps<{ setting: Setting; modelValue: Json; isNested?: boolean; isItem?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: Json] }>()

const id = useId()
const label = computed(() => props.setting.label ?? props.setting.key)
/** What is in a list has no default to go back to. */
const isChanged = computed(() => !props.isItem && !isSame(props.modelValue, props.setting.default))
const isInteger = computed(() => !['float', 'double', 'decimal'].includes(props.setting.type))
/** These sit next to their name. The others need the full width. */
const isInline = computed(() => ['flag', 'number', 'choice', 'numbers', 'text'].includes(props.setting.kind))

const set = (value: Json) => emit('update:modelValue', value)
const reset = () => set(structuredClone(props.setting.default))

function setNumber(event: Event, apply: (value: number) => void) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  if (Number.isFinite(value)) apply(value)
}

/** An empty box means "not set" for text that starts out that way. */
const setText = (text: string) => set(text === '' && props.setting.default === null ? null : text)

function setLines(text: string) {
  const lines = text.split('\n').map((x) => x.trim())
  while (lines.at(-1) === '') lines.pop()
  set(lines.length === 0 && props.setting.default === null && !props.isNested ? null : lines.filter(Boolean))
}

const setItem = (index: number, value: Json) => set((props.modelValue as Json[]).map((x, i) => (i === index ? value : x)))

// Maps
const entries = computed(() => Object.entries((props.modelValue ?? {}) as JsonObject))
const newName = ref('')
const isTaken = computed(() => newName.value.trim() in ((props.modelValue ?? {}) as JsonObject))

const setEntry = (key: string, value: Json) => set({ ...(props.modelValue as JsonObject), [key]: value })

function addEntry() {
  const name = newName.value.trim()
  if (!name || isTaken.value) return
  setEntry(name, props.setting.holds === 'number' ? 1 : '')
  newName.value = ''
}

function removeEntry(key: string) {
  const { [key]: _, ...rest } = props.modelValue as JsonObject
  set(rest)
}

// Lists
const items = computed(() => (props.modelValue ?? []) as JsonObject[])

/** A new item starts with empty lists. Carbon's own code trips over some that are null. */
function addItem() {
  const lists = props.setting.fields!.filter((x) => x.kind === 'lines').map((x) => [x.key, x.default ?? []])
  set([...items.value, complete(props.setting.fields!, Object.fromEntries(lists))])
}

const removeItem = (index: number) => set(items.value.filter((_, i) => i !== index))
const itemName = (item: JsonObject, index: number) => {
  const name = props.setting.fields?.find((x) => x.kind === 'text' && item[x.key])
  return name ? String(item[name.key]) : `Item ${index + 1}`
}

// Settings the form has no better control for
const jsonError = ref('')
function setJson(text: string) {
  try {
    set(JSON.parse(text))
    jsonError.value = ''
  } catch {
    jsonError.value = 'This isn’t valid JSON yet, so the file keeps the last value that was.'
  }
}
</script>

<template>
  <fieldset v-if="setting.kind === 'group'" class="group" :class="{ nested: isNested }">
    <legend>{{ label }}</legend>
    <p v-if="setting.summary" class="summary"><InlineText :text="setting.summary" /></p>
    <SettingField v-for="field in setting.fields" :key="field.key" :setting="field" :model-value="(modelValue as JsonObject)[field.key]" is-nested :is-item="isItem" @update:model-value="(value) => set({ ...(modelValue as JsonObject), [field.key]: value })" />
  </fieldset>

  <div v-else class="setting" :class="{ inline: isInline, changed: isChanged }">
    <div class="about">
      <label v-if="isInline && setting.kind !== 'numbers'" :for="id">{{ label }}</label>
      <span v-else :id="`${id}-label`" class="label">{{ label }}</span>
      <button v-if="isChanged" type="button" class="reset" :aria-label="`Reset ${label}`" title="Back to the default" @click="reset"><RotateCcw :size="14" /></button>
      <p v-if="setting.summary" class="summary"><InlineText :text="setting.summary" /></p>
    </div>

    <input v-if="setting.kind === 'flag'" :id="id" class="switch" type="checkbox" role="switch" :checked="modelValue === true" @change="set(($event.target as HTMLInputElement).checked)" />

    <input v-else-if="setting.kind === 'number'" :id="id" class="field number" type="number" :step="isInteger ? 1 : 'any'" :value="modelValue" @input="setNumber($event, set)" />

    <select v-else-if="setting.kind === 'choice'" :id="id" class="field" :value="modelValue" @change="set(Number(($event.target as HTMLSelectElement).value))">
      <option v-for="option in setting.options" :key="option.value" :value="option.value">{{ option.value }} · {{ option.name }}</option>
    </select>

    <input v-else-if="setting.kind === 'text'" :id="id" class="field" type="text" :value="modelValue ?? ''" :placeholder="setting.default === null ? 'Not set' : undefined" autocomplete="off" spellcheck="false" @input="setText(($event.target as HTMLInputElement).value)" />

    <div v-else-if="setting.kind === 'numbers'" class="numbers" role="group" :aria-labelledby="`${id}-label`">
      <input v-for="(item, index) in modelValue as number[]" :key="index" class="field number" type="number" step="any" :aria-label="`${label}, value ${index + 1}`" :value="item" @input="setNumber($event, (value) => setItem(index, value))" />
    </div>

    <div v-else-if="setting.kind === 'lines'">
      <textarea class="field" :rows="Math.min(Math.max(((modelValue ?? []) as string[]).length + 1, 2), 10)" :aria-labelledby="`${id}-label`" :value="((modelValue ?? []) as string[]).join('\n')" placeholder="One per line" spellcheck="false" @change="setLines(($event.target as HTMLTextAreaElement).value)"></textarea>
    </div>

    <div v-else-if="setting.kind === 'map'" class="map" role="group" :aria-labelledby="`${id}-label`">
      <div v-for="[key, value] in entries" :key="key" class="entry">
        <label :for="`${id}-${key}`">{{ key }}</label>
        <input v-if="setting.holds === 'number'" :id="`${id}-${key}`" class="field number" type="number" step="any" :value="value" @input="setNumber($event, (number) => setEntry(key, number))" />
        <input v-else :id="`${id}-${key}`" class="field" type="text" :value="value" spellcheck="false" @input="setEntry(key, ($event.target as HTMLInputElement).value)" />
        <button v-if="setting.isOpen && !setting.fixed!.includes(key)" type="button" class="remove" :aria-label="`Remove ${key}`" @click="removeEntry(key)"><X :size="16" /></button>
      </div>
      <form v-if="setting.isOpen" class="entry add" @submit.prevent="addEntry">
        <input v-model="newName" class="field" type="text" :aria-label="`Name to add to ${label}`" placeholder="Add a name" autocomplete="off" spellcheck="false" />
        <button type="submit" class="button small" :disabled="!newName.trim() || isTaken"><Plus :size="15" /> Add</button>
      </form>
    </div>

    <div v-else-if="setting.kind === 'list'" class="list">
      <details v-for="(item, index) in items" :key="index" :open="items.length === 1">
        <summary>{{ itemName(item, index) }}</summary>
        <SettingField v-for="field in setting.fields" :key="field.key" :setting="field" :model-value="item[field.key]" is-nested is-item @update:model-value="(value) => setItem(index, { ...item, [field.key]: value })" />
        <button type="button" class="button small danger" @click="removeItem(index)">Remove {{ itemName(item, index) }}</button>
      </details>
      <button type="button" class="button small" :aria-label="`Add an item to ${label}`" @click="addItem"><Plus :size="15" /> Add one</button>
    </div>

    <div v-else>
      <textarea class="field" rows="4" :aria-labelledby="`${id}-label`" :aria-invalid="jsonError !== ''" :value="JSON.stringify(modelValue, null, 2)" spellcheck="false" @change="setJson(($event.target as HTMLTextAreaElement).value)"></textarea>
      <p v-if="jsonError" class="error" role="alert">{{ jsonError }}</p>
    </div>
  </div>
</template>

<style scoped>
.setting {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}

.inline {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 15rem);
  gap: 8px 28px;
  align-items: start;
}

.about {
  position: relative;
  min-width: 0;
}

.about label,
.label {
  font-family: var(--mono);
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.changed > .about::before {
  position: absolute;
  top: 7px;
  left: -14px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ember);
  content: '';
}

.reset {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  margin: -4px 0 -4px 4px;
  border-radius: var(--radius);
  color: var(--faint);
  vertical-align: middle;
}

.reset:hover,
.remove:hover {
  background: var(--raised);
  color: var(--text);
}

.about .summary,
.group > .summary {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
}

.setting:not(.inline) .about {
  margin-bottom: 10px;
}

.field {
  min-height: 36px;
  padding: 6px 10px;
  font-family: var(--mono);
  font-size: 13.5px;
}

select.field {
  color-scheme: dark;
}

textarea.field {
  display: block;
  line-height: 1.6;
  resize: vertical;
}

.switch {
  position: relative;
  justify-self: end;
  width: 40px;
  height: 22px;
  margin: 2px 0 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  appearance: none;
  cursor: pointer;
  transition: background 0.15s;
}

.switch::before {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: var(--radius);
  background: var(--faint);
  transition: transform 0.15s var(--ease);
  content: '';
}

.switch:checked {
  border-color: var(--ember-deep);
  background: var(--ember-deep);
}

.switch:checked::before {
  background: #fff;
  transform: translateX(18px);
}

.numbers {
  display: flex;
  gap: 8px;
}

.map {
  display: grid;
  gap: 6px;
}

.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 12rem) 32px;
  gap: 8px;
  align-items: center;
}

.entry label {
  color: var(--muted);
  font-family: var(--mono);
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

.entry.add {
  margin-top: 4px;
}

.entry.add .button {
  justify-self: start;
  min-height: 36px;
}

.remove {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius);
  color: var(--faint);
}

.group {
  min-width: 0;
  margin: 0;
  padding: 20px 0 14px;
  border: 0;
  border-top: 1px solid var(--line-strong);
}

.group > legend {
  float: left;
  width: 100%;
  padding: 0;
  font-size: 16px;
  font-stretch: 110%;
  font-weight: 640;
}

.group > legend + * {
  clear: both;
}

.group.nested {
  padding: 14px 0 4px 16px;
  border-top-color: var(--line);
}

.group > .summary {
  margin-bottom: 12px;
}

.group > legend + .setting {
  border-top: 0;
}

.list details {
  margin-bottom: 10px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.list summary {
  margin: 0 -16px;
  padding: 10px 16px;
  font-weight: 600;
  cursor: pointer;
}

.list .danger {
  margin: 6px 0 16px;
}

.error {
  margin-top: 6px;
  color: var(--warn);
  font-size: 14px;
}

@container editor (max-width: 560px) {
  .inline:not(:has(> .switch)) {
    grid-template-columns: minmax(0, 1fr);
  }

  .inline:has(> .switch) {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .entry {
    grid-template-columns: minmax(0, 1fr) minmax(0, 7.5rem) 32px;
  }
}
</style>
