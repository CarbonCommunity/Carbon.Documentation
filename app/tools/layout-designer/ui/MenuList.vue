<script setup lang="ts">
import { Check, ChevronRight } from '@lucide/vue'
import { nextTick, onMounted, ref } from 'vue'
import type { MenuItem } from './menu'

const props = defineProps<{ items: MenuItem[]; label: string; isSub?: boolean; isFocused?: boolean }>()
/** `isBack` closes only this list and not the menu it came from. */
const emit = defineEmits<{ close: [isBack: boolean] }>()

const list = ref<HTMLElement | null>(null)
const open = ref<number | null>(null)
const place = ref({ left: '0px', top: '0px' })
const isFromKeyboard = ref(false)
const EDGE = 8

const buttons = () => [...(list.value?.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)') ?? [])]

/** Fixed, so no pane cuts it off. Turns to the other side when there is no room. */
async function openSub(index: number, e: Event, byKeyboard = false) {
  if (!props.items[index].items || open.value === index) return
  const row = (e.currentTarget as HTMLElement).getBoundingClientRect()
  open.value = index
  isFromKeyboard.value = byKeyboard
  place.value = { left: `${row.right + 2}px`, top: `${row.top - 5}px` }
  await nextTick()
  const box = list.value?.querySelector<HTMLElement>(':scope > .sub > .menu')?.getBoundingClientRect()
  if (!box) return
  const left = row.right + 2 + box.width > innerWidth - EDGE ? row.left - box.width - 2 : row.right + 2
  place.value = { left: `${Math.max(EDGE, left)}px`, top: `${Math.max(EDGE, Math.min(row.top - 5, innerHeight - box.height - EDGE))}px` }
}

function choose(item: MenuItem, index: number, e: Event) {
  if (item.items) return openSub(index, e, (e as MouseEvent).detail === 0)
  item.run?.()
  if (item.isChecked === undefined) emit('close', false)
}

function onKey(e: KeyboardEvent) {
  const all = buttons()
  const at = all.indexOf(document.activeElement as HTMLButtonElement)
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (step) all[(at + step + all.length) % all.length]?.focus()
  else if (e.key === 'Home') all[0]?.focus()
  else if (e.key === 'End') all.at(-1)?.focus()
  else if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup')) (document.activeElement as HTMLElement).click()
  else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && props.isSub)) emit('close', true)
  else if (e.key === 'Tab') return emit('close', false)
  else return
  e.preventDefault()
  e.stopPropagation()
}

function hover(item: MenuItem, index: number, e: PointerEvent) {
  ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
  if (item.items) void openSub(index, e)
  else open.value = null
}

function closeSub(isBack: boolean, index: number) {
  open.value = null
  if (!isBack) emit('close', false)
  else list.value?.querySelectorAll<HTMLElement>(':scope > button')[index]?.focus()
}

onMounted(() => props.isFocused && buttons()[0]?.focus({ preventScroll: true }))
</script>

<template>
  <div ref="list" class="menu" role="menu" :aria-label="label" @keydown="onKey">
    <template v-for="(item, index) in items" :key="index">
      <hr v-if="item.isFirst && index" />
      <button
        type="button"
        :role="item.isChecked === undefined ? 'menuitem' : 'menuitemcheckbox'"
        :aria-checked="item.isChecked"
        :aria-haspopup="item.items ? 'menu' : undefined"
        :aria-expanded="item.items ? open === index : undefined"
        :class="{ danger: item.isDanger }"
        :disabled="item.isDisabled"
        tabindex="-1"
        @click="choose(item, index, $event)"
        @pointerenter="hover(item, index, $event)"
      >
        <span class="icon"><Check v-if="item.isChecked" :size="15" /><component :is="item.icon" v-else-if="item.icon" :size="15" /></span>
        <span class="label">{{ item.label }}</span>
        <span v-if="item.hint" class="hint">{{ item.hint }}</span>
        <ChevronRight v-if="item.items" :size="14" class="more" />
      </button>
      <div v-if="item.items && open === index" class="sub" :style="place">
        <MenuList :items="item.items" :label="item.label" is-sub :is-focused="isFromKeyboard" @close="closeSub($event, index)" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.menu {
  min-width: 200px;
  max-width: 340px;
  max-height: calc(100dvh - 16px);
  padding: 5px;
  overflow-y: auto;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.5);
}

.sub {
  position: fixed;
  z-index: 70;
}

hr {
  margin: 5px 0;
  border: 0;
  border-top: 1px solid var(--line);
}

button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: var(--radius);
  color: var(--text);
  font-size: 14px;
  line-height: 1.35;
  text-align: left;
}

button:focus {
  outline: none;
  background: var(--raised);
}

button.danger {
  color: var(--bad);
}

.icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  color: var(--muted);
}

.danger .icon {
  color: inherit;
}

.label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hint {
  color: var(--faint);
  font-size: 12.5px;
}

.more {
  color: var(--faint);
}
</style>
