<script setup lang="ts">
import { lineNumbers, EditorView } from '@codemirror/view'
import { EditorState, type Extension } from '@codemirror/state'
import { MergeView, unifiedMergeView } from '@codemirror/merge'
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { look, wrapping } from './editor'
import { LANGUAGES } from './languages'
import { isWrapping } from './store'

/** Two versions of a file. Beside each other when there is room, in one text otherwise. */
const props = defineProps<{ before: string; after: string; beforeLabel: string; afterLabel: string; language: string }>()
const box = useTemplateRef('box')
const wide = matchMedia('(min-width: 1100px)')
let view: { destroy(): void } | null = null
let isGone = false

async function build() {
  const language = await LANGUAGES.find((x) => x.id === props.language)!.load()
  if (isGone) return
  view?.destroy()
  const extensions: Extension[] = [look, lineNumbers(), language ?? [], wrapping(isWrapping.value), EditorState.readOnly.of(true), EditorView.editable.of(false)]
  const collapseUnchanged = { margin: 3, minSize: 6 }
  if (wide.matches) view = new MergeView({ a: { doc: props.before, extensions }, b: { doc: props.after, extensions }, parent: box.value!, collapseUnchanged })
  else view = new EditorView({ doc: props.after, extensions: [extensions, unifiedMergeView({ original: props.before.replace(/\r\n?/g, '\n'), mergeControls: false, collapseUnchanged })], parent: box.value! })
}

onMounted(() => {
  void build()
  wide.addEventListener('change', build)
})
onBeforeUnmount(() => {
  isGone = true
  wide.removeEventListener('change', build)
  view?.destroy()
})
watch([() => props.before, () => props.after, isWrapping], build)
</script>

<template>
  <div class="compare">
    <div class="labels"><span class="before">{{ beforeLabel }}</span><span class="after">{{ afterLabel }}</span></div>
    <div ref="box" class="views" />
  </div>
</template>

<style scoped>
.compare {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-sunken);
}

.labels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex: none;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}

.labels span {
  padding: 6px 14px;
}

.before {
  color: var(--bad);
}

.after {
  color: var(--good);
}

.views {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.views :deep(.cm-mergeView .cm-editor) {
  height: auto;
}

.views :deep(.cm-mergeViewEditor + .cm-mergeViewEditor) {
  border-left: 1px solid var(--line);
}
</style>
