<script setup lang="ts">
import { ArrowDown, ArrowUp, Check, Copy, Download, FileInput, Plus, Trash2, Undo2 } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { releaseDate } from '../../reference/changelog/dates'
import { downloadText } from '../lib/download'
import { emptyDraft, exportDraft, importReleases, insert, loadDraft, newChange, onSavedElsewhere, saveDraft, TYPES, type Draft, type DraftChange } from './draft'
import ReleasePreview from './ReleasePreview.vue'

const { draft: saved, unreadable } = loadDraft()
const draft = ref<Draft>(saved)
const saveProblem = ref(false)
const isCopied = ref(false)

/** The draft before the last thing that removed something. */
const before = ref<{ draft: string; what: string } | null>(null)
const remember = (what: string) => (before.value = { draft: JSON.stringify(draft.value), what })

function undo() {
  if (!before.value) return
  draft.value = JSON.parse(before.value.draft)
  before.value = null
}

let isFromElsewhere = false
watch(
  draft,
  () => {
    if (isFromElsewhere) return void (isFromElsewhere = false)
    try {
      saveDraft(draft.value)
      saveProblem.value = false
    } catch {
      saveProblem.value = true
    }
  },
  { deep: true, flush: 'sync' }
)

const stopListening = onSavedElsewhere((other) => {
  isFromElsewhere = true
  draft.value = other
})
onBeforeUnmount(stopListening)

/* ---------- Editing ---------- */

const root = ref<HTMLElement>()

const groups = computed(() => {
  const unknown = [...new Set(draft.value.changes.map((x) => x.type))].filter((type) => !TYPES.some((x) => x.id === type)).map((id) => ({ id, name: `Type ${id}, shown under Other` }))
  return [...TYPES, ...unknown].map((type) => ({ ...type, changes: draft.value.changes.filter((change) => change.type === type.id) }))
})

function focusChange(id: number, selector = 'textarea') {
  nextTick(() => root.value?.querySelector<HTMLElement>(`[data-change="${id}"] ${selector}`)?.focus())
}

function add(type: number) {
  const change = newChange(type)
  insert(draft.value.changes, change)
  focusChange(change.id)
}

function remove(change: DraftChange) {
  if (change.message.trim()) remember('Change removed.')
  draft.value.changes = draft.value.changes.filter((x) => x.id !== change.id)
}

function setType(change: DraftChange, type: number) {
  const changes = draft.value.changes.filter((x) => x.id !== change.id)
  insert(changes, { ...change, type })
  draft.value.changes = changes
  focusChange(change.id, 'select')
}

/** Trades places with the next one of the same type, since that is how the page lists them. */
function move(change: DraftChange, step: 1 | -1) {
  const changes = [...draft.value.changes]
  const same = changes.filter((x) => x.type === change.type)
  const other = same[same.findIndex((x) => x.id === change.id) + step]
  if (!other) return
  const [from, to] = [changes.findIndex((x) => x.id === change.id), changes.findIndex((x) => x.id === other.id)]
  ;[changes[from], changes[to]] = [changes[to], changes[from]]
  draft.value.changes = changes
  focusChange(change.id, step < 0 ? '.up' : '.down')
}

function setNow() {
  draft.value.date = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC+0`
}

function clear() {
  remember('Draft cleared.')
  draft.value = emptyDraft()
}

/* ---------- Checks ---------- */

const link = computed(() => /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(commit|compare)\/[0-9a-f]{7,40}(\.{3}[0-9a-f]{7,40})?$/.exec(draft.value.commitUrl.trim())?.[0] ?? null)

const hints = computed(() => {
  const { version, date, commitUrl, changes } = draft.value
  const empty = changes.filter((change) => !change.message.trim()).length
  return [
    !version.trim() && 'The version is missing.',
    !date.trim() ? 'The date is missing.' : !releaseDate(date, version) && 'The date can’t be read. Start it with the year, like 2026-12-03.',
    commitUrl.trim() !== '' && !link.value && 'The commit link isn’t a full link to one commit or comparison on GitHub, so the page won’t show it.',
    empty > 0 && `${empty === 1 ? 'One change has' : `${empty} changes have`} no text and won’t be in the file.`,
  ].filter((hint): hint is string => !!hint)
})

/* ---------- Out and in ---------- */

const json = computed(() => exportDraft(draft.value))

async function copy() {
  await navigator.clipboard.writeText(json.value)
  isCopied.value = true
  setTimeout(() => (isCopied.value = false), 1600)
}

const download = () => downloadText(`changelog-${draft.value.version.trim().replace(/[^\w.-]+/g, '-') || 'draft'}.json`, json.value + '\n', 'application/json')

const importer = ref<HTMLDialogElement>()
const importText = ref('')
const importPick = ref(0)

const incoming = computed<{ releases: Draft[]; problem: string }>(() => {
  if (!importText.value.trim()) return { releases: [], problem: '' }
  try {
    return { releases: importReleases(importText.value), problem: '' }
  } catch (error) {
    return { releases: [], problem: error instanceof Error ? error.message : 'This can’t be read.' }
  }
})
watch(importText, () => (importPick.value = 0))

async function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) importText.value = await file.text()
  input.value = ''
}

function useImport(mode: 'replace' | 'add') {
  const release = incoming.value.releases[importPick.value]
  if (!release) return
  remember(mode === 'replace' ? 'Draft replaced.' : 'Changes added.')
  if (mode === 'replace') draft.value = release
  else for (const change of release.changes) insert(draft.value.changes, change)
  importer.value?.close()
  importText.value = ''
}

onMounted(() => {
  if (unreadable) importText.value = unreadable
})
</script>

<template>
  <div ref="root" class="generator">
    <div class="bar">
      <button type="button" class="button primary" @click="download"><Download :size="16" /> Download</button>
      <button type="button" class="button" @click="copy"><Check v-if="isCopied" :size="16" /><Copy v-else :size="16" /> {{ isCopied ? 'Copied' : 'Copy JSON' }}</button>
      <button type="button" class="button" @click="importer?.showModal()"><FileInput :size="16" /> Import</button>
      <button type="button" class="button quiet" @click="clear"><Trash2 :size="16" /> Clear</button>
      <p v-if="before" class="undo" role="status">{{ before.what }} <button type="button" class="button small" @click="undo"><Undo2 :size="15" /> Undo</button></p>
    </div>
    <p v-if="saveProblem" class="problem" role="alert">The browser doesn’t let this page save. Download the file before you close it.</p>
    <p v-if="unreadable" class="problem" role="alert">The saved draft couldn’t be read. Its text is under Import and stays in this browser.</p>

    <div class="columns">
      <form @submit.prevent>
        <div class="facts">
          <label>Version<input v-model="draft.version" class="field" type="text" placeholder="3.0.0" autocomplete="off" spellcheck="false" /></label>
          <label class="date">
            Date
            <span><input v-model="draft.date" class="field" type="text" placeholder="2027-01-07 19:00 UTC+0" autocomplete="off" spellcheck="false" /><button type="button" class="button" @click="setNow">Now</button></span>
          </label>
          <label class="wide">Commit or comparison on GitHub<input v-model="draft.commitUrl" class="field" type="url" placeholder="https://github.com/CarbonCommunity/Carbon/commit/…" autocomplete="off" spellcheck="false" /></label>
        </div>

        <section v-for="group in groups" :key="group.id">
          <header>
            <h2>{{ group.name }}</h2>
            <button type="button" class="button small" :aria-label="`Add a change to ${group.name}`" @click="add(group.id)"><Plus :size="15" /> Add</button>
          </header>
          <ol v-if="group.changes.length">
            <li v-for="(change, index) in group.changes" :key="change.id" :data-change="change.id">
              <textarea v-model="change.message" class="field" rows="2" :aria-label="`${group.name}, change ${index + 1}`" placeholder="What changed, for people who run or write plugins" />
              <div class="tools">
                <input v-model="change.authors" class="field" type="text" aria-label="Authors, separated by commas" placeholder="Authors, with commas" autocomplete="off" spellcheck="false" />
                <select class="field" aria-label="Kind of change" :value="change.type" @change="setType(change, Number(($event.target as HTMLSelectElement).value))">
                  <option v-for="type in TYPES" :key="type.id" :value="type.id">{{ type.name }}</option>
                  <option v-if="!TYPES.some((x) => x.id === change.type)" :value="change.type">Type {{ change.type }}</option>
                </select>
                <button type="button" class="icon up" aria-label="Move up" title="Move up" :aria-disabled="index === 0" @click="move(change, -1)"><ArrowUp :size="16" /></button>
                <button type="button" class="icon down" aria-label="Move down" title="Move down" :aria-disabled="index === group.changes.length - 1" @click="move(change, 1)"><ArrowDown :size="16" /></button>
                <button type="button" class="icon" aria-label="Remove" title="Remove" @click="remove(change)"><Trash2 :size="16" /></button>
              </div>
            </li>
          </ol>
        </section>
      </form>

      <div class="result">
        <h2 class="label">On the release notes page</h2>
        <ReleasePreview class="preview" :draft="draft" :link="link" />
        <ul v-if="hints.length" class="hints">
          <li v-for="hint in hints" :key="hint">{{ hint }}</li>
        </ul>
        <details>
          <summary>JSON</summary>
          <pre tabindex="0">{{ json }}</pre>
        </details>
      </div>
    </div>

    <dialog ref="importer" aria-labelledby="import-title" @click.self="importer?.close()">
      <div class="inner">
        <h2 id="import-title">Import a release</h2>
        <p>Paste one release or a whole <code>changelogs.json</code>, or pick the file.</p>
        <textarea v-model="importText" class="field" rows="9" aria-label="JSON to import" spellcheck="false" />
        <input type="file" accept=".json,application/json" aria-label="File to import" @change="pickFile" />
        <p v-if="incoming.problem" class="problem" role="alert">{{ incoming.problem }}</p>
        <label v-if="incoming.releases.length > 1">
          Release
          <select v-model="importPick" class="field">
            <option v-for="(release, index) in incoming.releases" :key="index" :value="index">{{ release.version || 'No version' }} ({{ release.changes.length }} changes)</option>
          </select>
        </label>
        <div class="bar">
          <button type="button" class="button primary" :disabled="!incoming.releases.length" @click="useImport('replace')">Replace the draft</button>
          <button type="button" class="button" :disabled="!incoming.releases.length" @click="useImport('add')">Add its changes</button>
          <button type="button" class="button quiet" @click="importer?.close()">Cancel</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.generator {
  margin-top: 28px;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

.undo {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0;
  color: var(--muted);
  font-size: 14.5px;
}

.problem {
  margin: 16px 0 0;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--bad);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--surface);
  overflow-wrap: anywhere;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 56px;
  margin-top: 32px;
}

.facts {
  display: grid;
  grid-template-columns: 1fr 1.7fr;
  gap: 14px;
}

.facts label,
dialog label {
  color: var(--muted);
  font-size: 13.5px;
}

.facts .field,
dialog label .field {
  margin-top: 4px;
  color: var(--text);
}

.date span {
  display: flex;
  gap: 8px;
}

.date .button {
  margin-top: 4px;
}

.wide {
  grid-column: 1 / -1;
}

section {
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

section header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

section h2 {
  margin: 0;
  font-size: 17px;
}

ol {
  padding: 0;
  margin: 12px 0 0;
  list-style: none;
}

ol li + li {
  margin-top: 16px;
}

textarea {
  display: block;
  min-height: 64px;
  line-height: 1.5;
  resize: vertical;
  field-sizing: content;
}

.tools {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-top: 6px;
}

.tools .field {
  min-height: 34px;
  padding-block: 4px;
  font-size: 14px;
}

.tools select {
  width: 104px;
  flex: none;
}

.icon {
  display: grid;
  flex: none;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: var(--radius);
  color: var(--muted);
}

.icon:hover {
  background: var(--raised);
  color: var(--text);
}

.icon[aria-disabled='true'] {
  opacity: 0.35;
}

.result {
  position: sticky;
  top: calc(var(--bar) + 24px);
  align-self: start;
  max-height: calc(100dvh - var(--bar) - 48px);
  overflow-y: auto;
  scrollbar-width: thin;
}

.label {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  letter-spacing: 0;
}

.preview {
  margin-top: 14px;
  padding-top: 20px;
  border-top: 1px solid var(--line);
}

.hints {
  margin-top: 28px;
  padding: 14px 0 0 18px;
  border-top: 1px solid var(--line);
  color: var(--warn);
  font-size: 14.5px;
}

details {
  margin-top: 28px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 14.5px;
}

summary {
  cursor: pointer;
}

pre {
  margin-top: 10px;
  padding: 14px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

dialog {
  width: min(640px, calc(100vw - 32px));
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
}

dialog::backdrop {
  background: rgb(15 14 14 / 0.75);
}

.inner {
  display: grid;
  gap: 14px;
  padding: 24px;
}

.inner > :is(h2, p) {
  margin: 0;
}

.inner h2 {
  font-size: 21px;
}

.inner p {
  color: var(--muted);
  font-size: 15px;
}

.inner textarea {
  max-height: 40dvh;
  font: 13px/1.5 var(--mono);
}

@media (max-width: 900px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }

  .result {
    position: static;
    max-height: none;
  }
}

@media (max-width: 520px) {
  .facts {
    grid-template-columns: minmax(0, 1fr);
  }

  .tools {
    flex-wrap: wrap;
  }

  .tools input {
    flex: 1 1 100%;
  }
}
</style>
