<script setup lang="ts">
import { ArrowLeft, ChevronRight, CircleAlert, Copy, Download, FileDiff, FolderTree, LoaderCircle, Save, Search, Undo2, WrapText, X } from '@lucide/vue'
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { downloadText } from '../../lib/download'
import { copyText } from '../../layout-designer/model/clipboard'
import type { CompileError } from '../../server/calls'
import { ask } from '../ask'
import FileTree from '../files/FileTree.vue'
import { lookOf } from '../files/icons'
import { LANGUAGES } from '../files/languages'
import { folderOfPath, isInside, isWrapping, nameOfPath, storeOf, type LineEnd, type OpenFile } from '../files/store'
import { bytes, date, number, plural, withoutExtension } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'

const TextEditor = defineAsyncComponent(() => import('../files/TextEditor.vue'))
const CompareView = defineAsyncComponent(() => import('../files/CompareView.vue'))

const { entry, session, can, detail, pick } = usePanel()
const store = storeOf(entry, session)
const editor = useTemplateRef<InstanceType<typeof import('../files/TextEditor.vue').default>>('editor')
const tabs = useTemplateRef('tabs')

const file = computed(() => store.find(detail.value) ?? null)
const isOnline = computed(() => session.link.state.value.status === 'online')
const root = computed(() => store.folders.get(''))
/** On a small screen there is only room for the folders or the file. */
const showsTree = ref(!detail.value)

watch(() => store.mayEdit, () => void store.refreshEditing())

void store.refreshFolders()
watch(
  detail,
  (path) => {
    if (!path) return
    store.open(path)
    void nextTick(() => tabs.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
  },
  { immediate: true }
)
// Coming back from another section.
if (!detail.value && store.files.length) pick(store.files.at(-1)!.path)

// Every change loads the file again, so a large one that keeps growing gets more time.
usePoll(() => (isOnline.value && file.value ? store.check(file.value) : undefined), () => (file.value && file.value.facts.size > 1024 * 1024 && !file.value.isCut ? 15_000 : 3000))
usePoll(() => store.refreshFolders(), 20_000)

function open(path: string) {
  showsTree.value = false
  pick(path)
}

/** Another file of the same plugin. */
function openAt(path: string, line: number, column: number) {
  store.open(path).target = { line, column }
  open(path)
}

/** The file on screen can be the one that moved, or be in a folder that did. */
function onMoved(from: string, to: string) {
  if (isInside(detail.value, from)) pick(to + detail.value.slice(from.length))
}
function onRemoved(path: string) {
  if (isInside(detail.value, path)) pick(store.files.at(-1)?.path ?? '')
}

async function close(target: OpenFile) {
  if (target.isDirty && (await ask({ title: `Close ${target.name}?`, text: 'What you changed isn’t saved and will be gone.', confirm: 'Close without saving', isDangerous: true })) === null) return
  const index = store.files.indexOf(target)
  const isActive = target === file.value
  store.close(target)
  if (isActive) pick((store.files[index] ?? store.files[index - 1])?.path ?? '')
  if (!store.files.length) showsTree.value = true
}

function onTabKey(event: KeyboardEvent, index: number) {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
  if (event.key === 'Delete') return void close(store.files[index])
  if (!step) return
  event.preventDefault()
  const next = store.files[(index + step + store.files.length) % store.files.length]
  pick(next.path)
  void nextTick(() => tabs.value?.querySelector<HTMLElement>('[aria-selected=true]')?.focus())
}

/** Two files with the same name need their folder next to it. */
const isTwin = (x: OpenFile) => store.files.some((y) => y !== x && y.name === x.name)

// ---------- Plugins ----------

const isPlugin = computed(() => !!file.value && /\.cs$/i.test(file.value.name) && folderOfPath(file.value.path) === store.placeOf('plugins'))
const plugin = computed(() => (isPlugin.value ? session.data.plugins?.loaded.find((x) => withoutExtension(x.file) === withoutExtension(file.value!.name)) : undefined))
const errors = computed(() => (isPlugin.value ? (session.data.plugins?.failed.find((x) => withoutExtension(x.file) === withoutExtension(file.value!.name))?.errors ?? []) : null))

/** The paths of the plugins that didn't compile. The server only says the names of their files. */
const failed = computed(() => {
  const found = new Map<string, CompileError[]>()
  const folder = store.placeOf('plugins')
  const failures = session.data.plugins?.failed ?? []
  if (folder === undefined || !failures.length) return found
  const nameOf = (file: string) => withoutExtension(file).toLowerCase()
  // The folders that were opened. Carbon can look for plugins in the ones inside too, but those can also hold old copies.
  const files = [...store.folders].filter(([path]) => isInside(path, folder)).flatMap(([, x]) => x.entries ?? []).filter((x) => x.kind === 'text' && /\.cs$/i.test(x.name))
  for (const { file, errors } of failures) {
    const same = files.filter((x) => nameOf(x.name) === nameOf(file))
    const direct = same.filter((x) => folderOfPath(x.path) === folder)
    // Before the folder was opened, where it usually is, so that the folder can be marked.
    const paths = (direct.length ? direct : same).map((x) => x.path)
    for (const path of paths.length ? paths : [`${folder}/${withoutExtension(file)}.cs`]) found.set(path, errors)
  }
  return found
})
// Older versions of Carbon don't announce failed ones.
usePoll(() => (isOnline.value && can('plugins_view') && !session.busyPlugins.size ? session.refreshPlugins() : undefined), 15_000)

const otherPlugins = computed(() => (session.data.plugins?.loaded ?? []).map((x) => withoutExtension(x.file)).filter((x) => x !== withoutExtension(file.value?.name ?? '')))
/** Those in the text right now, when the server looks at it while typing. */
const errorCount = computed(() => file.value?.found?.errors ?? errors.value?.length ?? 0)

/** Why the editor doesn't know the code. Nothing to say while it does. */
const HELP: Partial<Record<OpenFile['help'], { text: string; title: string }>> = {
  loading: { text: 'Loading code help', title: 'The server reads its assemblies the first time' },
  missing: { text: 'Code help needs a newer Carbon', title: 'Suggestions, errors while typing and Go to definition come from the server. Update Carbon on it to get them.' },
  failed: { text: 'Code help didn’t start', title: 'The console of the server says why' },
}

// ---------- Comparing ----------

const comparison = shallowRef<{ path: string; before: string; after: string; beforeLabel: string; afterLabel: string } | null>(null)
// After saving there is nothing left to compare.
watch([detail, () => file.value?.version], () => (comparison.value = null))

async function compare(withServer = false) {
  const target = file.value
  if (!target?.state) return
  if (comparison.value && !withServer) return void (comparison.value = null)
  try {
    const { savedText } = await import('../files/editor')
    const before = withServer ? await store.readServer(target) : target.state.field(savedText).toString()
    if (target !== file.value) return
    comparison.value = { path: target.path, before, after: target.state.doc.toString(), beforeLabel: withServer ? 'On the server now' : 'Saved', afterLabel: 'Yours' }
  } catch (error) {
    toast('bad', messageOf(error))
  }
}

async function takeTheirs(target: OpenFile) {
  if ((await ask({ title: 'Use the version from the server?', text: `Your changes to ${target.name} are replaced. Undo brings them back.`, confirm: 'Use theirs', isDangerous: true })) === null) return
  comparison.value = null
  await store.reload(target)
}

async function keepMine(target: OpenFile) {
  if ((await ask({ title: 'Replace what’s on the server?', text: `Someone or something changed ${target.name} there since you opened it. That change will be gone.`, confirm: 'Save mine', isDangerous: true })) === null) return
  comparison.value = null
  await store.save(target, true)
}

async function revert(target: OpenFile) {
  comparison.value = null
  await store.revert(target)
}

/** Ctrl + S also has to work while the text isn't focused, and must never save the page. */
function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
  event.preventDefault()
  if (file.value) void store.save(file.value)
}
addEventListener('keydown', onKey)
onUnmounted(() => removeEventListener('keydown', onKey))

const download = (x: OpenFile) => x.state && downloadText(x.name, x.state.doc.toString().replaceAll('\n', x.lineEnd), 'text/plain')
async function copyPath(path: string) {
  if (await copyText(path)) toast('good', `Copied ${path}`)
}

function showFolder(path: string) {
  for (const folder of [...store.parentsOf(path), path]) if (folder) store.toggle(folder, true)
  showsTree.value = true
}
const crumbs = computed(() => (file.value ? store.parentsOf(file.value.path).map((path) => ({ name: store.isStart(path) ? path : nameOfPath(path), path })) : []))

// ---------- Where to start ----------

const PLACES = [
  { kind: 'plugins', what: 'The .cs files of your plugins' },
  { kind: 'configs', what: 'What your plugins are set to' },
  { kind: 'data', what: 'What your plugins remember' },
  { kind: 'logs', what: 'What Carbon wrote down' },
] as const
const places = computed(() => {
  if (!root.value?.entries) return []
  const carbon = PLACES.flatMap(({ kind, what }) => {
    const path = store.placeOf(kind)
    return path ? [{ path, what }] : []
  })
  return root.value.entries.some((x) => x.path === 'server' && x.kind === 'folder') ? [...carbon, { path: 'server', what: 'Map, save and server.cfg' }] : carbon
})

// ---------- Width of the folders ----------

const WIDTH_KEY = 'panel-files-width'
const clampWidth = (value: number) => Math.min(560, Math.max(180, value))
const width = ref(clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || 280))
watch(width, (value) => localStorage.setItem(WIDTH_KEY, String(Math.round(value))))

function startResize(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const start = event.clientX - width.value
  handle.setPointerCapture(event.pointerId)
  const move = (x: PointerEvent) => (width.value = clampWidth(x.clientX - start))
  handle.addEventListener('pointermove', move)
  handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true })
}
function resizeByKey(event: KeyboardEvent) {
  const step = { ArrowRight: 20, ArrowLeft: -20 }[event.key]
  if (!step) return
  event.preventDefault()
  width.value = clampWidth(width.value + step)
}
</script>

<template>
  <div class="files" :class="{ 'shows-tree': showsTree || !store.files.length }" :style="{ '--tree': `${width}px` }">
    <Notice v-if="root?.problem && !store.files.length" class="whole" title="The files didn’t load" :text="`${root.problem} Reading files needs a newer Carbon than some servers have.`">
      <button type="button" class="button" @click="store.refreshFolders()">Try again</button>
    </Notice>
    <template v-else>
      <FileTree class="folders" :store="store" :active="detail" :failed="failed" @open="open" @moved="onMoved" @removed="onRemoved" />
      <div class="handle" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the folders" :aria-valuenow="Math.round(width)" aria-valuemin="180" aria-valuemax="560" @pointerdown.prevent="startResize" @keydown="resizeByKey" @dblclick="width = 280" />

      <div v-if="!file" class="start">
        <div>
          <FolderTree :size="30" class="start-icon" />
          <h2>Files of the server</h2>
          <p>Pick a file on the left to read{{ store.mayEdit ? ' or change' : '' }} it. Text opens here: plugins, configs, logs and the like.{{ store.mayEdit ? ' Right-click anything to rename, move or delete it.' : '' }}</p>
          <ul v-if="places.length">
            <li v-for="place in places" :key="place.path">
              <button type="button" @click="showFolder(place.path)">
                <span class="mono" :title="place.path">{{ place.path }}</span><span class="small-text">{{ place.what }}</span><ChevronRight :size="16" />
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div v-else class="work">
        <div class="tabs">
          <button type="button" class="back icon-button" aria-label="Back to the folders" @click="showsTree = true"><ArrowLeft :size="18" /></button>
          <div ref="tabs" role="tablist" aria-label="Open files">
            <div v-for="(x, i) in store.files" :key="x.path" class="tab" :class="{ active: x === file, dirty: x.isDirty, failed: failed.has(x.path) }" :title="failed.has(x.path) ? `${x.path}\nDidn’t compile` : x.path" @mousedown.middle.prevent @auxclick.middle="close(x)">
              <button type="button" role="tab" :aria-selected="x === file" :tabindex="x === file ? 0 : -1" @click="pick(x.path)" @keydown="onTabKey($event, i)">
                <component :is="lookOf({ name: x.name, kind: 'text' }).icon" :size="15" :style="{ color: lookOf({ name: x.name, kind: 'text' }).color }" />
                <span class="tab-name">{{ x.name }}</span>
                <CircleAlert v-if="failed.has(x.path)" class="failure" :size="13" aria-label="Didn’t compile" />
                <span v-if="isTwin(x)" class="twin">{{ nameOfPath(folderOfPath(x.path)) }}</span>
              </button>
              <button type="button" class="close" :aria-label="x.isDirty ? `Close ${x.name}, which isn’t saved` : `Close ${x.name}`" @click="close(x)"><span class="dot" /><X :size="14" /></button>
            </div>
          </div>
        </div>

        <div class="bar">
          <nav aria-label="Folders of this file">
            <template v-for="crumb in crumbs" :key="crumb.path"><button type="button" @click="showFolder(crumb.path)">{{ crumb.name }}</button><ChevronRight :size="13" /></template>
            <button type="button" class="here" title="Copy the path" @click="copyPath(file.path)">{{ file.name }}<Copy :size="12" /></button>
          </nav>
          <button v-if="errorCount" type="button" class="tag bad" title="Go to the next one (F8)" @click="(comparison = null), editor?.nextError()">{{ plural(errorCount, 'error') }}</button>
          <span v-else-if="plugin" class="tag good">Loaded, v{{ plugin.version }}</span>
          <div v-if="file.status === 'ready'" class="actions">
            <button type="button" class="icon-button" title="Find and replace (Ctrl + F)" aria-label="Find and replace" :disabled="!!comparison" @click="editor?.find()"><Search :size="16" /></button>
            <button type="button" class="icon-button" title="Wrap long lines" aria-label="Wrap long lines" :aria-pressed="isWrapping" @click="isWrapping = !isWrapping"><WrapText :size="16" /></button>
            <button type="button" class="icon-button" title="Download" aria-label="Download" @click="download(file)"><Download :size="16" /></button>
            <template v-if="file.canSave && (store.mayEdit || file.isDirty)">
              <button type="button" class="icon-button" title="Show what you changed" aria-label="Show what you changed" :aria-pressed="!!comparison" :disabled="!file.isDirty && !comparison" @click="compare()"><FileDiff :size="16" /></button>
              <button type="button" class="icon-button" title="Take back all changes since the last save" aria-label="Take back all changes since the last save" :disabled="!file.isDirty || file.isSaving" @click="revert(file)"><Undo2 :size="16" /></button>
              <button type="button" class="button small primary save" :disabled="!file.isDirty || file.isSaving || !isOnline || !store.mayEdit" title="Ctrl + S" @click="store.save(file)"><LoaderCircle v-if="file.isSaving" class="spinning" :size="15" /><Save v-else :size="15" />Save</button>
            </template>
          </div>
        </div>

        <div v-if="file.isStale && store.mayEdit" class="message warn" role="alert">
          <span>This file changed on the server while you were working on it.</span>
          <button type="button" class="button small" @click="compare(true)">Compare</button>
          <button type="button" class="button small" @click="takeTheirs(file)">Use theirs</button>
          <button type="button" class="button small" @click="keepMine(file)">Save mine</button>
        </div>
        <p v-else-if="file.status === 'ready' && file.isCut" class="message">It has {{ bytes(file.facts.size) }}, so this is only the end of it and can’t be changed. New lines show up by themselves.</p>
        <p v-else-if="file.status === 'ready' && !file.canSave" class="message">Only to read: it isn’t in an encoding that could be saved without damage.</p>
        <p v-else-if="file.status === 'ready' && !store.mayEdit" class="message">Only to read: your account may not change files.{{ file.isDirty ? ' What you typed isn’t saved.' : '' }}</p>

        <div class="text">
          <Notice v-if="file.status === 'loading'" title="Opening" :text="file.name" is-loading />
          <Notice v-else-if="file.status === 'failed'" :title="`${file.name} didn’t open`" :text="file.problem">
            <button type="button" class="button" @click="store.load(file)">Try again</button>
            <button type="button" class="button quiet" @click="close(file)">Close</button>
          </Notice>
          <CompareView v-else-if="comparison && comparison.path === file.path" v-bind="comparison" :language="file.language" />
          <TextEditor v-else ref="editor" :key="file.path" :file="file" :errors="errors" :link="session.link" :plugins="otherPlugins" @open="openAt" />
        </div>

        <footer v-if="file.status === 'ready'">
          <button type="button" class="numbers" title="Go to a line (Ctrl + Alt + G)" :disabled="!!comparison" @click="editor?.goToLine()">Line {{ number(file.cursor.line) }}, column {{ number(file.cursor.column) }}</button>
          <span v-if="file.cursor.selected" class="numbers">{{ number(file.cursor.selected) }} selected</span>
          <span v-if="file.isDirty" class="unsaved">Not saved</span>
          <button v-if="file.found?.warnings" type="button" class="numbers" title="Go to the next one (F8)" :disabled="!!comparison" @click="editor?.nextError()">{{ plural(file.found.warnings, 'warning') }}</button>
          <span v-if="file.help && HELP[file.help]" :class="{ unsaved: file.help === 'missing' }" :title="HELP[file.help]!.title">{{ HELP[file.help]!.text }}</span>
          <span class="space" />
          <span class="numbers extra" :title="file.facts.modified ? `Changed ${date(file.facts.modified / 1000)}` : undefined">{{ plural(file.cursor.lines, 'line') }}, {{ bytes(file.facts.size) }}</span>
          <span class="extra">{{ file.encoding }}</span>
          <select :value="file.lineEnd" aria-label="Line ends" title="Line ends" class="extra" :disabled="!file.canSave || !store.mayEdit" @change="store.setLineEnd(file, ($event.target as HTMLSelectElement).value as LineEnd)">
            <option :value="'\n'">LF</option>
            <option :value="'\r\n'">CRLF</option>
          </select>
          <select v-model="file.language" aria-label="Language for the colors" title="Language for the colors">
            <option v-for="x in LANGUAGES" :key="x.id" :value="x.id">{{ x.label }}</option>
          </select>
        </footer>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tab.failed .tab-name,
.failure {
  color: var(--bad);
}

.files {
  display: grid;
  grid-template-columns: var(--tree) 0 minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
}

.whole {
  grid-column: 1 / -1;
}

.handle {
  position: relative;
  z-index: 1;
  width: 9px;
  margin-left: -5px;
  cursor: col-resize;
  touch-action: none;
}

.handle::after {
  content: '';
  position: absolute;
  inset: 0 4px;
  background: var(--line);
  transition: background 0.15s;
}

.handle:is(:hover, :active, :focus-visible)::after {
  background: var(--ember);
}

.handle:focus-visible {
  outline: none;
}

/* ---------- Nothing open ---------- */

.start {
  display: grid;
  place-items: center;
  padding: 16px;
  overflow-y: auto;
}

.start > div {
  width: min(480px, 100%);
}

.start-icon {
  margin-bottom: 8px;
  color: var(--ember);
}

.start h2 {
  font-size: 16px;
}

.start p {
  margin-top: 4px;
  color: var(--muted);
}

.start ul {
  margin-top: 12px;
  padding: 0;
  border-top: 1px solid var(--line);
  list-style: none;
}

.start li button {
  display: grid;
  grid-template-columns: minmax(130px, auto) minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 6px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.start li .mono {
  max-width: 260px;
  overflow-wrap: anywhere;
}

.start li button:hover {
  background: var(--surface);
}

.start li svg {
  color: var(--faint);
  transition: translate 0.15s var(--ease);
}

.start li button:hover svg {
  color: var(--ember);
  translate: 3px;
}

/* ---------- A file ---------- */

.work {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.tabs {
  display: flex;
  flex: none;
  height: 38px;
  background: var(--bg-sunken);
}

[role='tablist'] {
  display: flex;
  flex: 1;
  min-width: 0;
  overflow: auto hidden;
  scrollbar-width: none;
  box-shadow: inset 0 -1px var(--line);
}

.tab {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  border-right: 1px solid var(--line);
  color: var(--muted);
  font-size: 12.5px;
}

.tab > [role='tab'] {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 100%;
  padding: 0 4px 0 8px;
  white-space: nowrap;
}

.tab > [role='tab']:focus-visible {
  outline-offset: -2px;
}

.tab:hover {
  color: var(--text);
}

.tab.active {
  background: var(--bg);
  color: var(--text);
}

.tab.active::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 2px;
  background: var(--ember);
}

.twin {
  color: var(--faint);
  font-size: 12px;
}

.close {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-right: 4px;
  border-radius: var(--radius);
  color: var(--faint);
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}

.close > * {
  grid-area: 1 / 1;
}

.close svg {
  opacity: 0;
}

.tab:is(:hover, .active) .close svg,
.close:focus-visible svg {
  opacity: 1;
}

.dot {
  display: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ember);
}

/* Not saved shows until the mouse is over it. */
.tab.dirty .close:not(:hover, :focus-visible) svg {
  display: none;
}

.tab.dirty .close:not(:hover, :focus-visible) .dot {
  display: block;
}

.bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 4px 7px 4px 10px;
  border-bottom: 1px solid var(--line);
}

.bar nav {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow: auto hidden;
  scrollbar-width: none;
  color: var(--faint);
  font-size: 12.5px;
}

.bar nav > * {
  flex: none;
}

.bar nav button {
  padding: 2px 4px;
  border-radius: var(--radius);
}

.bar nav button:hover {
  background: var(--raised);
  color: var(--text);
}

.bar nav .here {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text);
}

.here svg {
  opacity: 0;
}

.here:is(:hover, :focus-visible) svg {
  opacity: 0.7;
}

.bar .tag {
  flex: none;
}

button.tag.bad {
  color: var(--bad);
}

.actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
}

.icon-button {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: var(--radius);
  color: var(--muted);
}

.icon-button:hover:not(:disabled) {
  background: var(--raised);
  color: var(--text);
}

.icon-button[aria-pressed='true'] {
  background: var(--ember-tint);
  color: var(--ember-hover);
}

.icon-button:disabled {
  opacity: 0.35;
}

.save {
  margin-left: 6px;
}

.spinning {
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

.message {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  color: var(--muted);
  font-size: 13px;
}

.message.warn {
  color: var(--warn);
}

.message > span {
  flex: 1 1 240px;
}

.text {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

footer {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  min-height: 24px;
  padding: 0 10px;
  border-top: 1px solid var(--line);
  color: var(--faint);
  font-size: 12px;
  white-space: nowrap;
}

footer button:hover:not(:disabled),
footer select:hover:not(:disabled) {
  color: var(--text);
}

footer select {
  border: 0;
  background: var(--bg);
  color: inherit;
  font-size: inherit;
}

.unsaved {
  color: var(--ember-hover);
}

.space {
  flex: 1;
}

.back {
  display: none;
}

@media (max-width: 800px) {
  .files {
    grid-template-columns: minmax(0, 1fr);
  }

  .handle,
  .start,
  .files:not(.shows-tree) .folders,
  .files.shows-tree .work {
    display: none;
  }

  .back {
    display: grid;
    height: 38px;
  }

  .bar {
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .bar nav {
    flex-basis: 60%;
  }

  .actions {
    margin-left: auto;
  }

  .extra {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinning {
    animation: none;
  }
}
</style>
