<script setup lang="ts">
import { EditorState } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { X } from '@lucide/vue'
import { nextTick, onBeforeUnmount, useTemplateRef, watch } from 'vue'
import type { CodeUses } from '../../../server/code'
import { plural } from '../../format'
import { csharp } from '../csharp'
import { look } from '../editor'
import { nameOfPath } from '../store'

export type Pane = { kind: 'code'; name: string; assembly: string; code: string } | ({ kind: 'uses' } & CodeUses)

/** Below the text: where something is used, or code from the game to look at. */
const props = defineProps<{ pane: Pane }>()
const emit = defineEmits<{ close: []; go: [item: CodeUses['items'][number]] }>()
const root = useTemplateRef('root')
const box = useTemplateRef('box')
let view: EditorView | null = null

watch(
  () => props.pane,
  async (pane) => {
    await nextTick()
    view?.destroy()
    view = null
    if (pane.kind === 'code' && box.value) {
      const extensions = [look, csharp(), lineNumbers(), EditorState.readOnly.of(true), EditorView.contentAttributes.of({ 'aria-label': pane.name })]
      view = new EditorView({ parent: box.value, doc: pane.code, extensions })
      view.focus()
    } else root.value?.querySelector<HTMLElement>('li button')?.focus()
  },
  { immediate: true }
)
onBeforeUnmount(() => view?.destroy())

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented) return emit('close')
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (!step || props.pane.kind !== 'uses') return
  event.preventDefault()
  const buttons = [...root.value!.querySelectorAll<HTMLElement>('li button')]
  buttons[Math.min(buttons.length - 1, Math.max(0, buttons.indexOf(document.activeElement as HTMLElement) + step))]?.focus()
}

/** The line without the space before it, and the name in it apart. */
function parts({ text, column, length }: CodeUses['items'][number]) {
  const cut = text.length - text.trimStart().length
  return [text.slice(cut, column), text.slice(column, column + length), text.slice(column + length)]
}
</script>

<template>
  <section ref="root" class="pane" :aria-label="pane.name" @keydown="onKey">
    <header>
      <h3 v-if="pane.kind === 'uses'"><span class="mono">{{ pane.name }}</span> is in {{ plural(pane.items.length, 'place') }}</h3>
      <h3 v-else><span class="mono">{{ pane.name }}</span> <small>From {{ pane.assembly }}. Only to read, and names inside methods can differ from the original.</small></h3>
      <button type="button" class="close" title="Close (Escape)" aria-label="Close" @click="emit('close')"><X :size="16" /></button>
    </header>
    <ul v-if="pane.kind === 'uses'">
      <li v-for="item in pane.items" :key="`${item.path}:${item.from}`">
        <button type="button" @click="emit('go', item)">
          <span class="line">{{ item.path ? `${nameOfPath(item.path)}:` : '' }}{{ item.line + 1 }}</span>
          <code>{{ parts(item)[0] }}<mark>{{ parts(item)[1] }}</mark>{{ parts(item)[2] }}</code>
        </button>
      </li>
    </ul>
    <div v-else ref="box" class="code" />
  </section>
</template>

<style scoped>
.pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-top: 1px solid var(--line-strong);
  background: var(--bg);
}

header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 8px 4px 14px;
  border-bottom: 1px solid var(--line);
}

h3 {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 500;
}

small {
  margin-left: 8px;
  color: var(--faint);
  font-size: 12.5px;
}

.close {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius);
  color: var(--muted);
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}

.code {
  flex: 1;
  min-height: 0;
}

.code :deep(.cm-content) {
  padding-bottom: 12px;
}

ul {
  flex: 1;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
}

li button {
  display: flex;
  gap: 12px;
  width: 100%;
  padding: 3px 10px;
  border-radius: var(--radius);
  font-size: 13px;
  text-align: left;
}

li button:is(:hover, :focus-visible) {
  outline: none;
  background: var(--raised);
}

.line {
  flex: none;
  min-width: 34px;
  color: var(--faint);
  font-family: var(--mono);
  text-align: right;
}

code {
  overflow: hidden;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  font-family: var(--mono);
  text-overflow: ellipsis;
  white-space: pre;
}

code mark {
  border-radius: var(--radius);
  background: rgb(255 91 56 / 0.24);
  color: var(--text);
}
</style>
