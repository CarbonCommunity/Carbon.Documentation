<script lang="ts">
import { CallError } from '../../server/link'

/** Servers that didn't answer, and when. Carbon can get updated in the meantime, so they get asked again later. */
const withoutHelp = new WeakMap<object, number>()
const canHelp = (link: object) => Date.now() - (withoutHelp.get(link) ?? 0) > 5 * 60_000
</script>

<script setup lang="ts">
import { redo, undo } from '@codemirror/commands'
import { nextDiagnostic, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { openSearchPanel, gotoLine } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { computed, markRaw, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CompileError } from '../../server/calls'
import { CodeHelp, type CodeUses } from '../../server/code'
import type { ServerLink } from '../../server/types'
import CodePane, { type Pane } from './code/CodePane.vue'
import { codeActions, select, type CodeActions } from './code/help'
import { menuOf } from './code/menu'
import { codePart, languagePart, wrapPart, wrapping } from './editor'
import { toast } from '../toasts'
import FileMenu, { type MenuItem } from './FileMenu.vue'
import { LANGUAGES } from './languages'
import { isWrapping, type OpenFile } from './store'

/** One open file. What was typed and where it was scrolled to stay with the file when this goes away. */
const props = defineProps<{ file: OpenFile; errors: CompileError[] | null; link: ServerLink; plugins: string[] }>()
const emit = defineEmits<{ open: [path: string, line: number, column: number] }>()
const box = useTemplateRef('box')
let view: EditorView

const setWrap = () => view.dispatch({ effects: wrapPart.reconfigure(wrapping(isWrapping.value)) })

// ---------- Help with C# ----------

const code = shallowRef<CodeActions | null>(null)
const pane = shallowRef<Pane | null>(null)
let attempts = 0

const isOnline = computed(() => props.link.state.value.status === 'online')
/** Not for the end of a large file, that isn't a whole plugin. */
const wantsHelp = computed(() => isOnline.value && props.link.kind !== 'demo' && props.file.language === 'csharp' && !props.file.isCut)

/** Older servers never answer, so everything stays as it is until the first answer is here. */
async function startHelp() {
  const attempt = ++attempts
  stopHelp()
  if (!wantsHelp.value) return
  if (!canHelp(props.link)) return void (props.file.help = 'missing')
  props.file.help = 'loading'
  const help = new CodeHelp(props.link, () => props.file.path)
  try {
    await help.isThere()
  } catch (error) {
    if (!(error instanceof CallError) || error.kind !== 'timeout') return
    withoutHelp.set(props.link, Date.now())
    if (attempt === attempts) props.file.help = 'missing'
    return
  }
  try {
    await help.problems(view.state.doc)
  } catch (error) {
    console.error('The server couldn’t look at the code', error)
    if (attempt === attempts) props.file.help = 'failed'
    return
  }
  if (attempt !== attempts) return
  props.file.help = 'ready'
  code.value = markRaw(
    codeActions(help, {
      plugins: () => props.plugins,
      code: ({ name, assembly, code: text }) => (pane.value = { kind: 'code', name, assembly, code: text }),
      uses: (uses) => (pane.value = { kind: 'uses', ...uses }),
      file: (path, line, column) => emit('open', path, line, column),
      problems: (count) => (props.file.found = count),
    })
  )
  view.dispatch({ effects: codePart.reconfigure(code.value.extension) })
}

function stopHelp() {
  if (code.value || codePart.get(view.state)) view.dispatch({ effects: codePart.reconfigure([]) })
  code.value = null
  pane.value = null
  props.file.found = null
  props.file.help = ''
}

function goToUse({ path, from, length, line, column }: CodeUses['items'][number]) {
  if (path) emit('open', path, line, column)
  else if (view.state.sliceDoc(from, from + length).replace('@', '') === pane.value?.name.replace('@', '')) select(view, from, from + length)
  else {
    pane.value = null
    toast('bad', 'The text changed since then. Look for it again.')
  }
}

function goToTarget() {
  const { target } = props.file
  if (!target) return
  props.file.target = null
  const line = view.state.doc.line(Math.min(view.state.doc.lines, target.line + 1))
  select(view, Math.min(line.to, line.from + target.column))
}

// ---------- Right-click ----------

const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

/** Shift brings up the one of the browser. Touch has its own for text. */
function openMenu(event: MouseEvent) {
  if (event.shiftKey || (event as PointerEvent).pointerType === 'touch' || !(event.target as Element).closest('.cm-content')) return
  event.preventDefault()
  const { main } = view.state.selection
  let { clientX: x, clientY: y } = event
  if (event.button === 2) {
    const at = view.posAtCoords({ x, y }, false)
    if (at < main.from || at > main.to || main.empty) view.dispatch({ selection: { anchor: at } })
  } else {
    // From the keyboard it opens at the cursor.
    const place = view.coordsAtPos(main.head)
    if (place) [x, y] = [place.left, place.bottom]
  }
  menu.value = { x, y, items: menuOf(view, code.value) }
}

// ---------- Errors from the last time it compiled ----------

function showErrors(errors: CompileError[]) {
  // What it finds while typing is newer.
  if (props.file.found) return
  const { doc } = view.state
  const diagnostics = errors.map(({ line, column, message, code }): Diagnostic => {
    const at = doc.line(Math.min(doc.lines, Math.max(1, line)))
    const from = Math.min(at.to, at.from + Math.max(0, column - 1))
    const word = /^[\p{L}\p{N}_]+/u.exec(doc.sliceString(from, at.to))?.[0].length ?? 1
    return { from, to: Math.min(at.to, from + word), severity: 'error', message, source: code }
  })
  view.dispatch(setDiagnostics(view.state, diagnostics.sort((a, b) => a.from - b.from)))
}

onMounted(() => {
  view = markRaw(new EditorView({ state: props.file.state!, parent: box.value!, scrollTo: props.file.scroll ?? undefined }))
  view.contentDOM.setAttribute('aria-label', props.file.path)
  props.file.view = view
  setWrap()
  props.file.found = null
  if (props.errors) showErrors(props.errors)
  if (matchMedia('(pointer: fine)').matches) view.focus()
  goToTarget()
  void startHelp()
})
onBeforeUnmount(() => {
  attempts++
  props.file.scroll = markRaw(view.scrollSnapshot())
  props.file.state = markRaw(view.state)
  props.file.view = null
  view.destroy()
})

watch(isWrapping, setWrap)
watch(wantsHelp, startHelp)
watch(() => props.file.target, goToTarget)
watch(() => JSON.stringify(props.errors), () => props.errors && showErrors(props.errors))
watch(
  () => props.file.language,
  async (id) => {
    const language = await LANGUAGES.find((x) => x.id === id)!.load()
    if (props.file.view === view && props.file.language === id) view.dispatch({ effects: languagePart.reconfigure(language ?? []) })
  }
)

const run = (command: (view: EditorView) => boolean) => () => {
  view.focus()
  command(view)
}
defineExpose({ find: run(openSearchPanel), goToLine: run(gotoLine), nextError: run(nextDiagnostic), undo: run(undo), redo: run(redo) })
</script>

<template>
  <div class="editor" :class="{ 'has-pane': pane }">
    <div ref="box" class="box" @contextmenu="openMenu" />
    <CodePane v-if="pane" :pane="pane" @close="(pane = null), file.view?.focus()" @go="goToUse" />
    <FileMenu v-if="menu" :key="`${menu.x}-${menu.y}`" v-bind="menu" label="Text" @close="menu = null" />
  </div>
</template>

<style scoped>
.editor {
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  height: 100%;
}

.has-pane {
  grid-template-rows: minmax(0, 3fr) minmax(0, 2fr);
}

.box {
  min-width: 0;
  min-height: 0;
}
</style>
