<script setup lang="ts">
import { Check, Copy, Download } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { colorize } from '../../../content/pluginStarter'
import { downloadText } from '../../lib/download'
import { copyText } from '../model/clipboard'
import { generateCode, generateFullClass, generateJson, generateSelected, pluginClassName, pluginInfo } from '../model/codegen'
import type { PluginInfo, Provider } from '../model/types'
import { watchQuiet } from '../state/browser'
import { notify } from '../state/dialogs'
import { canvas, currentLayoutId, dataSources, elements, provider, selectedIds } from '../state/document'
import { setCanvas } from '../state/edit'
import { fileNameOf } from '../state/files'
import { currentLayout } from '../state/layouts'
import TextInput from './inspector/TextInput.vue'

type Form = 'plugin' | 'snippet' | 'selected' | 'json'
const FORMS: { value: Form; label: string; hint: string }[] = [
  { value: 'plugin', label: 'Plugin', hint: 'A whole plugin. Save it, load it and type /show in the chat.' },
  { value: 'snippet', label: 'Method', hint: 'Only the code that draws the interface, for a plugin you already have.' },
  { value: 'selected', label: 'Selected', hint: 'Only what is selected.' },
  { value: 'json', label: 'JSON', hint: 'What the game receives. Import reads it too.' },
]
const TARGETS: { value: Provider; label: string }[] = [
  { value: 'carbon', label: 'Carbon' },
  { value: 'vanilla', label: 'Carbon Vanilla' },
  { value: 'oxide', label: 'Oxide' },
  { value: 'both', label: 'Carbon and Oxide' },
]
const FIELDS: { key: keyof PluginInfo; label: string }[] = [
  { key: 'name', label: 'Plugin name' },
  { key: 'author', label: 'Author' },
  { key: 'version', label: 'Version' },
]

/** Coloring much more than this makes every edit slow. */
const COLORED_UP_TO = 40_000

const form = ref<Form>('plugin')
const hint = computed(() => FORMS.find((x) => x.value === form.value)!.hint)

function generate() {
  if (form.value === 'plugin') return generateFullClass(elements.value, provider.value, canvas.rootLayer, dataSources.value, canvas.rootName, { ...canvas.plugin, name: canvas.plugin?.name || currentLayout.value?.name })
  if (form.value === 'json') return generateJson(elements.value, canvas.rootLayer, dataSources.value, canvas.rootName)
  if (form.value === 'selected') return generateSelected(elements.value, selectedIds.value, provider.value, canvas.rootLayer, dataSources.value, canvas.rootName)
  return generateCode(elements.value, provider.value, canvas.rootLayer, dataSources.value, { rootName: canvas.rootName })
}

const code = ref(generate())
const refresh = () => (code.value = generate())
watch([form, provider, currentLayoutId, () => currentLayout.value?.name], refresh)
// A drag changes the elements with every frame, which is more often than the code has to follow.
onBeforeUnmount(watchQuiet([elements, dataSources, canvas, selectedIds], refresh, 60))

const tokens = computed(() => (code.value.length > COLORED_UP_TO ? [{ kind: 'plain', text: code.value }] : colorize(code.value)))

const isCopied = ref(false)
async function copy() {
  if (!(await copyText(generate()))) return notify('The browser didn’t allow copying. Select the code and copy it by hand.', true)
  isCopied.value = true
  setTimeout(() => (isCopied.value = false), 1600)
}

const fileName = computed(() => {
  const name = canvas.plugin?.name || currentLayout.value?.name || ''
  return form.value === 'json' ? `${fileNameOf(name)}.cui.json` : `${pluginClassName(pluginInfo({ name }).name)}.cs`
})
const save = () => downloadText(fileName.value, generate(), 'text/plain')

function setField(key: keyof PluginInfo, value: string) {
  if (key === 'version' && value.trim() && !/^\d+\.\d+\.\d+$/.test(value.trim())) notify('A version is three numbers, like 1.0.0. Until then the code says 1.0.0.', true)
  setCanvas({ plugin: { ...canvas.plugin, [key]: value.trim() } })
}
</script>

<template>
  <div class="code">
    <div class="bar">
      <div class="segments" role="group" aria-label="What to show">
        <button v-for="x in FORMS" :key="x.value" type="button" :aria-pressed="form === x.value" @click="form = x.value">{{ x.label }}</button>
      </div>
      <label v-if="form !== 'json'">For <select v-model="provider"><option v-for="x in TARGETS" :key="x.value" :value="x.value">{{ x.label }}</option></select></label>
      <div class="actions">
        <button v-if="form === 'plugin' || form === 'json'" type="button" class="button small" :title="`Save as ${fileName}`" @click="save"><Download :size="15" />Save</button>
        <button type="button" class="button small" @click="copy"><Check v-if="isCopied" :size="15" /><Copy v-else :size="15" />{{ isCopied ? 'Copied' : 'Copy' }}</button>
      </div>
    </div>
    <div v-if="form === 'plugin'" class="fields">
      <label v-for="x in FIELDS" :key="x.key" :class="x.key">{{ x.label }}<TextInput :value="canvas.plugin?.[x.key] ?? ''" :placeholder="x.key === 'name' ? currentLayout?.name : pluginInfo()[x.key]" @change="setField(x.key, $event)" /></label>
    </div>
    <pre tabindex="0" :aria-label="hint"><code><span v-for="(token, i) in tokens" :key="i" :class="token.kind">{{ token.text }}</span></code></pre>
    <p class="hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.code {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.bar,
.fields {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 8px 10px;
  color: var(--muted);
  font-size: 13.5px;
}

.segments button {
  padding: 3px 10px;
}

.actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.button.small {
  min-height: 30px;
  padding: 0 10px;
}

.fields {
  padding-top: 0;
}

.fields label {
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}

.fields .version {
  max-width: 130px;
}

select {
  height: 30px;
  margin-left: 4px;
  padding: 0 5px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--text);
}

pre {
  flex: 1;
  min-height: 0;
  padding: 12px 14px;
  overflow: auto;
  border-block: 1px solid var(--line);
  background: var(--bg-sunken);
  font-size: 12.5px;
  line-height: 1.6;
  tab-size: 4;
}

pre:focus-visible {
  outline-offset: -2px;
}

.comment {
  color: var(--faint);
}

.string {
  color: var(--good);
}

.keyword {
  color: var(--muted);
}

.call {
  color: var(--warn);
}

.hint {
  flex: none;
  padding: 5px 12px;
  overflow: hidden;
  color: var(--faint);
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
