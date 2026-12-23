<script setup lang="ts">
import { redo, undo } from '@codemirror/commands'
import { nextDiagnostic, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { openSearchPanel, gotoLine } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { markRaw, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import type { CompileError } from '../../server/calls'
import { languagePart, wrapPart, wrapping } from './editor'
import { LANGUAGES } from './languages'
import { isWrapping, type OpenFile } from './store'

/** One open file. What was typed and where it was scrolled to stay with the file when this goes away. */
const props = defineProps<{ file: OpenFile; errors: CompileError[] | null }>()
const box = useTemplateRef('box')
let view: EditorView

const setWrap = () => view.dispatch({ effects: wrapPart.reconfigure(wrapping(isWrapping.value)) })

function showErrors(errors: CompileError[]) {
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
  if (props.errors) showErrors(props.errors)
  if (matchMedia('(pointer: fine)').matches) view.focus()
})
onBeforeUnmount(() => {
  props.file.scroll = markRaw(view.scrollSnapshot())
  props.file.state = markRaw(view.state)
  props.file.view = null
  view.destroy()
})

watch(isWrapping, setWrap)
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
  <div ref="box" class="editor" />
</template>

<style scoped>
.editor {
  min-width: 0;
  min-height: 0;
  height: 100%;
}
</style>
