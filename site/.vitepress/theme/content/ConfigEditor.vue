<script setup lang="ts">
import { Check, ClipboardPaste, Copy, RotateCcw } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { prefs } from '../lib/prefs'
import SettingField from '../reference/modules/SettingField.vue'
import { complete, isSame, jsonLines } from '../reference/modules/settings'
import type { Json, JsonObject, Setting, SettingsFile } from '../reference/modules/types'
import CopyButton from './CopyButton.vue'

/**
 * A form for one of Carbon's JSON files, with the file it makes.
 * `source` is "config" (carbon/config.json), "webpanel" or the slug of a module. Its settings load when the page is open.
 * Pages that already have the settings pass them as `file`, so they are in the HTML too.
 */
const props = defineProps<{ source?: 'config' | 'webpanel' | (string & {}); file?: SettingsFile }>()

const file = shallowRef(props.file)
const values = shallowRef<JsonObject>(props.file?.default ?? {})
const hasFailed = ref(false)

onMounted(async () => {
  if (file.value || !props.source) return
  try {
    const { data } = await import('../reference/modules/settings.data')
    file.value = data[props.source]
    values.value = file.value.default
  } catch {
    hasFailed.value = true
  }
})

const ENABLED: Setting = { key: 'Enabled', kind: 'flag', type: 'bool', summary: 'Whether the module is on.', default: false }

const isVanilla = computed(() => prefs.edition === 'vanilla')
const withoutOxide = (value: JsonObject) => {
  if (!isVanilla.value) return value
  const hidden = file.value!.settings.filter((x) => x.oxideOnly).map((x) => x.key)
  return Object.fromEntries(Object.entries(value).filter(([key]) => !hidden.includes(key)))
}

const inside = computed(() => (file.value?.root ? (values.value[file.value.root] as JsonObject) : values.value))

function set(key: string, value: Json) {
  const next = { ...inside.value, [key]: value }
  values.value = file.value!.root ? { ...values.value, [file.value!.root]: next } : next
}

const changes = computed(() => {
  if (!file.value) return 0
  const start = file.value.root ? (file.value.default[file.value.root] as JsonObject) : file.value.default
  const count = (settings: Setting[], now: JsonObject, before: JsonObject): number =>
    settings.reduce((sum, x) => (isVanilla.value && x.oxideOnly ? sum : x.kind === 'group' ? sum + count(x.fields!, now[x.key] as JsonObject, before[x.key] as JsonObject) : sum + (isSame(now[x.key], before[x.key]) ? 0 : 1)), 0)
  return count(file.value.settings, inside.value, start) + (values.value.Enabled !== file.value.default.Enabled ? 1 : 0)
})

const lines = computed(() => (file.value ? jsonLines(withoutOxide(values.value), withoutOxide(file.value.default)) : []))
const text = computed(() => lines.value.map((x) => x.text).join('\n'))

/** Carbon makes up a password only when there is no file yet. */
const lacksPassword = computed(() => props.source === 'webpanel' && ((values.value.WebAccounts ?? []) as JsonObject[]).some((x) => !x.Password))

/** Pasting this over a module that is on would switch it off. */
const turnsOff = computed(() => file.value?.isSwitchable === true && values.value.Enabled === false)

const isCopied = ref(false)
async function copy() {
  await navigator.clipboard.writeText(text.value)
  isCopied.value = true
  setTimeout(() => (isCopied.value = false), 1600)
}

// The reader's own file
const isPasting = ref(false)
const pasted = ref('')
const pasteError = ref('')

function readPasted() {
  try {
    const input: unknown = JSON.parse(pasted.value.replace(/^\uFEFF/, ''))
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('The file should start with {')
    const { root, settings, default: start } = file.value!
    const own = input as JsonObject
    if (root) {
      const config = own[root]
      if (typeof config !== 'object' || config === null || Array.isArray(config)) throw new Error(`There is no "${root}" in it. Is it the file ${file.value!.path}?`)
      values.value = { ...start, ...own, [root]: complete(settings, config) }
    } else {
      values.value = complete(settings, own)
    }
    isPasting.value = false
    pasted.value = ''
    pasteError.value = ''
  } catch (error) {
    pasteError.value = `That didn’t work. ${(error as Error).message}`
  }
}
</script>

<template>
  <div class="editor">
    <p v-if="hasFailed" class="state">The settings couldn’t load. Reload the page to try again.</p>
    <p v-else-if="!file" class="state">Loading the settings…</p>

    <div v-else class="columns">
      <div class="form">
        <div class="tools">
          <p>Your own file stays in this browser tab. Nothing is sent anywhere.</p>
          <button type="button" class="button small" :aria-expanded="isPasting" @click="isPasting = !isPasting"><ClipboardPaste :size="15" /> Start from my file</button>
        </div>
        <form v-if="isPasting" class="paste" @submit.prevent="readPasted">
          <label
            >Paste what is in <code>{{ file.path }}</code>
            <textarea v-model="pasted" class="field" rows="7" spellcheck="false" autocomplete="off"></textarea>
          </label>
          <p v-if="pasteError" class="error" role="alert">{{ pasteError }}</p>
          <button type="submit" class="button small primary" :disabled="!pasted.trim()">Fill in the form</button>
        </form>

        <SettingField v-if="file.isSwitchable" :setting="{ ...ENABLED, default: file.default.Enabled }" :model-value="values.Enabled" @update:model-value="(value) => (values = { ...values, Enabled: value })" />
        <SettingField
          v-for="setting in file.settings"
          :key="setting.key"
          :class="{ 'for-carbon for-minimal': setting.oxideOnly }"
          :setting="setting"
          :model-value="inside[setting.key]"
          @update:model-value="(value) => set(setting.key, value)"
        />
      </div>

      <div class="result">
        <div class="bar">
          <strong aria-live="polite">{{ changes === 0 ? 'All defaults' : changes === 1 ? '1 change' : `${changes} changes` }}</strong>
          <button type="button" class="button small quiet" :disabled="changes === 0" @click="values = file.default"><RotateCcw :size="14" /> Reset</button>
          <button type="button" class="button small primary" @click="copy"><Check v-if="isCopied" :size="15" /><Copy v-else :size="15" /> {{ isCopied ? 'Copied' : 'Copy file' }}</button>
        </div>
        <pre tabindex="0" :aria-label="`The finished ${file.path}`"><code><span v-for="(line, index) in lines" :key="index" class="line" :class="{ changed: line.isChanged }">{{ line.text }}</span></code></pre>
        <p v-if="lacksPassword" class="next warning">An account without a password can’t connect. Fill one in, or start from your own file.</p>
        <p v-if="turnsOff" class="next warning">With this file the module is off. To use the module, switch on <code>Enabled</code>.</p>
        <p class="next">
          Save it as <code>{{ file.path }}</code
          >, then run <code>{{ file.reload }}</code> <CopyButton :text="file.reload" /> or restart the server.
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.editor {
  margin-top: 24px;
  container: editor / inline-size;
}

.state {
  min-height: 60vh;
  color: var(--muted);
}

.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 20px;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 14px;
}

.tools p {
  margin: 0;
  color: var(--faint);
  font-size: 14px;
}

.paste {
  display: grid;
  gap: 10px;
  justify-items: start;
  padding-bottom: 20px;
}

.paste label {
  display: grid;
  gap: 8px;
  width: 100%;
  font-size: 15px;
}

.paste .field {
  font-family: var(--mono);
  font-size: 13px;
}

.error {
  margin: 0;
  color: var(--bad);
  font-size: 14.5px;
}

.result {
  margin-top: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.bar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px 10px 10px 16px;
  border-bottom: 1px solid var(--line);
}

.bar strong {
  margin-right: auto;
  font-size: 14.5px;
  font-weight: 600;
}

pre {
  max-height: 26rem;
  padding: 14px 0;
  overflow: auto;
}

pre code {
  display: block;
  width: fit-content;
  min-width: 100%;
  font-size: 13px;
  line-height: 1.65;
}

.line {
  display: block;
  padding: 0 16px;
  color: var(--muted);
}

.line.changed {
  background: var(--ember-tint);
  box-shadow: inset 2px 0 var(--ember);
  color: var(--text);
}

.next {
  margin: 0;
  padding: 10px 16px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 14.5px;
}

.next.warning {
  color: var(--warn);
}

.next .copy-button {
  margin: -8px 0;
  vertical-align: middle;
}

@container editor (min-width: 940px) {
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 25rem);
    gap: 44px;
    align-items: start;
  }

  .result {
    position: sticky;
    top: calc(var(--bar) + 24px);
    margin-top: 0;
  }

  .result pre {
    max-height: calc(100dvh - var(--bar) - 190px);
  }
}
</style>
