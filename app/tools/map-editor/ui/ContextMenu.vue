<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import { readableName } from '../model/prefabs'
import type { MenuItem } from './menus'

/** What can be done with what the right button was clicked on. */
const emit = defineEmits<{ break: [] }>()
const editor = inject(editorKey)!
const { menu, selected, hidden, locked, pointed } = editor
const root = useTemplateRef('root')
const place = ref({ left: '0px', top: '0px' })

const items = computed<MenuItem[]>(() => {
  if (!menu.value) return []
  const { key, spot, x, y } = menu.value
  if (menu.value.under) return []
  if (key !== null && locked.value.has(key)) {
    return [
      { name: 'Unlock', run: () => (editor.unlock([key]), editor.select([key])) },
      { name: 'Unlock everything', isOff: locked.value.size < 2, run: () => editor.unlock(locked.value) },
    ]
  }
  const has = key !== null && selected.value.length > 0
  const isMany = selected.value.length > 1
  const here: MenuItem[] = spot
    ? [
        { name: 'Pick from all that’s here', key: 'Shift right click', run: () => editor.listUnder(x, y) },
        { name: 'Paste here', key: 'Ctrl V', isOff: !editor.canPaste.value, run: () => ((editor.tool.value = 'select'), editor.paste(spot)) },
        { name: 'Place a prefab here', key: 'Shift P', isOff: !editor.prefabs.isKnown.value, run: () => (editor.quick.value = { use: 'place', at: spot }) },
        { name: 'Measure from here', key: 'D', run: () => ((editor.tool.value = 'measure'), (editor.measured.value = [spot])) },
      ]
    : []
  const shows: MenuItem[] = [
    ...(hidden.value.size ? [{ name: `Show ${hidden.value.size.toLocaleString('en-US')} hidden`, key: 'Alt Shift H', run: () => editor.show(hidden.value) }] : []),
    ...(locked.value.size ? [{ name: `Unlock ${locked.value.size.toLocaleString('en-US')} locked`, key: 'Alt Shift L', run: () => editor.unlock(locked.value) }] : []),
  ]
  if (shows.length) shows[0].starts = true
  if (!has) return [...here, ...shows]
  if (here.length) here[0].starts = true
  return [
    { name: 'Look at it', key: 'F', run: () => editor.focusSelection() },
    { name: 'Copy', key: 'Ctrl C', run: () => editor.copy() },
    { name: 'Duplicate', key: 'Ctrl D', run: () => editor.duplicate() },
    { name: 'Delete', key: 'Del', run: () => editor.remove() },
    { name: 'Drop to the ground', key: 'End', starts: true, run: () => editor.drop() },
    { name: 'Replace with another prefab', isOff: !editor.prefabs.isKnown.value, run: () => (editor.quick.value = { use: 'replace', at: null }) },
    isMany && selected.value.some((x) => x.group === undefined) ? { name: 'Group', key: 'Ctrl G', run: () => editor.group() } : { name: 'Ungroup', key: 'Ctrl Shift G', isOff: !selected.value.some((x) => x.group !== undefined), run: () => editor.ungroup() },
    { name: 'Break apart', key: 'Ctrl B', isOff: !editor.client.value || selected.value.length > 50, run: () => emit('break') },
    { name: 'Select all like it', key: 'Shift A', starts: true, run: () => editor.selectSame() },
    { name: 'Hide', key: 'Alt H', run: () => editor.hide() },
    { name: 'Hide everything else', key: 'Alt I', run: () => editor.showOnly() },
    { name: 'Lock', key: 'Alt L', run: () => editor.lock() },
    ...here,
    ...shows,
  ]
})

/** What is under the pointer, by name. */
const under = computed(() =>
  (menu.value?.under ?? []).flatMap(({ key, far }) => {
    const object = editor.document.value?.objects.get(key)
    if (!object) return []
    const path = editor.prefabs.pathOf(object.prefab)
    return [{ key, name: path ? readableName(path) : object.category || 'Unknown prefab', far: far === null ? '' : `${far < 10 ? far.toFixed(1) : Math.round(far)} m`, isOn: editor.selection.value.has(key) }]
  })
)

/** With Shift or Ctrl the list stays, for more than one. */
function pickUnder(key: number, event: MouseEvent) {
  const isMore = event.shiftKey || event.ctrlKey || event.metaKey
  editor.select([key], event.shiftKey ? 'add' : isMore ? 'toggle' : 'set')
  if (!isMore) menu.value = null
}

function pick(item: MenuItem) {
  menu.value = null
  item.run?.()
}

watch(menu, async (value) => {
  pointed.value = null
  if (!value) return
  place.value = { left: `${value.x}px`, top: `${value.y}px` }
  await nextTick()
  const box = root.value?.getBoundingClientRect()
  if (!box) return
  // Near an edge it opens to the other side.
  place.value = { left: `${value.x + box.width > innerWidth - 6 ? Math.max(6, value.x - box.width) : value.x}px`, top: `${Math.max(6, Math.min(value.y, innerHeight - box.height - 6))}px` }
  root.value?.focus({ preventScroll: true })
})

function step(by: number) {
  const all = [...root.value!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
  const at = all.indexOf(document.activeElement as HTMLElement)
  all.at(at < 0 ? (by > 0 ? 0 : -1) : (at + by) % all.length)?.focus()
}

const away = (event: Event) => menu.value && !root.value?.contains(event.target as Node) && (menu.value = null)
const close = () => (menu.value = null)
onMounted(() => {
  addEventListener('pointerdown', away, true)
  addEventListener('wheel', away, { capture: true, passive: true })
  addEventListener('blur', close)
})
onBeforeUnmount(() => {
  removeEventListener('pointerdown', away, true)
  removeEventListener('wheel', away, true)
  removeEventListener('blur', close)
})
</script>

<template>
  <div v-if="menu?.under" ref="root" class="context under" role="menu" tabindex="-1" aria-label="What is under the pointer" :style="place" @contextmenu.prevent @pointerleave="pointed = null" @keydown.esc.stop="close" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)">
    <p>{{ under.length ? 'Under the pointer, from front to back' : 'Nothing here to select' }}</p>
    <button v-for="x in under" :key="x.key" type="button" role="menuitem" :class="{ on: x.isOn }" @pointerenter="pointed = x.key" @focus="pointed = x.key" @click="pickUnder(x.key, $event)"><span>{{ x.name }}</span><i>{{ x.far }}</i></button>
  </div>
  <div v-else-if="menu && items.length" ref="root" class="context" role="menu" tabindex="-1" aria-label="What to do here" :style="place" @contextmenu.prevent @keydown.esc.stop="close" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)">
    <template v-for="item in items" :key="item.name">
      <hr v-if="item.starts" />
      <button type="button" role="menuitem" :disabled="item.isOff" @click="pick(item)"><span>{{ item.name }}</span><kbd v-if="item.key">{{ item.key }}</kbd></button>
    </template>
  </div>
</template>

<style scoped>
.context {
  position: fixed;
  z-index: 80;
  display: grid;
  min-width: 216px;
  padding: 4px;
  border: 1px solid var(--line-strong);
  outline: none;
  background: var(--panel);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.55);
}

.under {
  max-width: 340px;
  max-height: min(420px, calc(100vh - 12px));
  overflow-y: auto;
  scrollbar-width: thin;
}

.under p {
  padding: 2px 8px 5px;
  color: var(--faint);
  font-size: 12px;
}

.under button {
  min-height: 23px;
}

.under i {
  color: var(--faint);
  font-size: 11.5px;
  font-style: normal;
}

.under button:is(:hover, :focus-visible) i {
  color: inherit;
}

.under .on {
  box-shadow: inset 2px 0 var(--ember);
}

.under span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

hr {
  height: 1px;
  margin: 4px 3px;
  border: 0;
  background: var(--line);
}

button {
  display: flex;
  align-items: center;
  gap: 18px;
  height: 23px;
  padding: 0 8px;
  text-align: left;
}

button:hover:not(:disabled),
button:focus-visible {
  outline: none;
  background: var(--ember-deep);
  color: #fff;
}

button:disabled {
  color: var(--faint);
  opacity: 0.6;
}

span {
  flex: 1;
}

kbd {
  color: var(--faint);
  font: inherit;
  font-size: 11.5px;
}

button:hover:not(:disabled) kbd {
  color: inherit;
}
</style>
