<script setup lang="ts">
import { Check } from '@lucide/vue'
import { type Component, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

export interface MenuItem {
  name: string
  key?: string
  isOff?: boolean
  /** Shows a check in front when it's on. */
  isOn?: boolean
  /** A line above it. */
  starts?: boolean
  href?: string
  /** For the search: a picture, and what else people may call it. */
  icon?: Component
  words?: string
  run?: () => void
}

/** A menu like programs have: a click opens it, and moving along the bar opens the next one. */
const emit = defineEmits<{ open: [] }>()
defineProps<{ menus: { name: string; items: MenuItem[] }[] }>()
const root = useTemplateRef('root')
const open = ref(-1)
/** The bar scrolls on phones and would cut the list off, so that one goes by the window. */
const place = ref({ left: '0px', top: '0px' })

function show(index: number, target: EventTarget | null) {
  const box = (target as HTMLElement).getBoundingClientRect()
  place.value = { left: `${Math.min(box.left, innerWidth - 250)}px`, top: `${box.bottom + 2}px` }
  if (open.value < 0) emit('open')
  open.value = index
}

function pick(item: MenuItem) {
  open.value = -1
  item.run?.()
}

function step(event: KeyboardEvent) {
  const items = [...root.value!.querySelectorAll<HTMLElement>('.list > :not(:disabled)')]
  const at = items.indexOf(document.activeElement as HTMLElement)
  items.at((at + (event.key === 'ArrowUp' ? -1 : 1) + (at < 0 && event.key === 'ArrowUp' ? 1 : 0)) % items.length)?.focus()
}

const away = (event: Event) => !root.value?.contains(event.target as Node) && (open.value = -1)
onMounted(() => addEventListener('pointerdown', away, true))
onBeforeUnmount(() => removeEventListener('pointerdown', away, true))
</script>

<template>
  <div ref="root" class="menu" role="menubar" @keydown.esc.stop="open = -1" @keydown.down.prevent.stop="open >= 0 && step($event)" @keydown.up.prevent.stop="open >= 0 && step($event)">
    <div v-for="(menu, i) in menus" :key="menu.name">
      <button type="button" role="menuitem" :data-guide="`menu-${menu.name}`" aria-haspopup="menu" :aria-expanded="open === i" @click="open === i ? (open = -1) : show(i, $event.currentTarget)" @pointerenter="open >= 0 && show(i, $event.currentTarget)">{{ menu.name }}</button>
      <div v-if="open === i" class="list" role="menu" :aria-label="menu.name" :style="place">
        <template v-for="item in menu.items" :key="item.name">
          <hr v-if="item.starts" />
          <a v-if="item.href" role="menuitem" :href="item.href" target="_blank" @click="open = -1"><span>{{ item.name }}</span></a>
          <button v-else type="button" :role="item.isOn === undefined ? 'menuitem' : 'menuitemcheckbox'" :aria-checked="item.isOn" :disabled="item.isOff" @click="pick(item)"><Check v-if="item.isOn" :size="13" /><span>{{ item.name }}</span><kbd v-if="item.key">{{ item.key }}</kbd></button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.menu {
  display: flex;
  flex: none;
}

.menu > div > button {
  height: 24px;
  padding: 0 9px;
  border-radius: 2px;
  font-weight: 620;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.menu > div > button:hover,
.menu > div > button[aria-expanded='true'] {
  background: var(--raised);
}

.list {
  position: fixed;
  z-index: 80;
  display: grid;
  min-width: 216px;
  padding: 4px;
  border: 1px solid var(--line-strong);
  border-radius: 3px;
  background: var(--panel);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.55);
  animation: drop 0.09s ease-out;
}

@keyframes drop {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
}

.list > a,
.list > button {
  position: relative;
  display: flex;
  align-items: center;
  gap: 18px;
  height: 25px;
  padding: 0 9px 0 26px;
  border-radius: 2px;
  color: var(--text);
  text-align: left;
  text-decoration: none;
  outline: none;
}

.list > a:hover,
.list > button:not(:disabled):hover,
.list > :focus-visible {
  background: var(--ember-deep);
  color: #fff;
}

.list > button:disabled {
  opacity: 0.4;
}

.list svg {
  position: absolute;
  left: 8px;
  color: var(--ember);
}

.list > button:hover svg {
  color: #fff;
}

.list span {
  flex: 1;
}

kbd {
  color: var(--faint);
  font: inherit;
  font-size: 11.5px;
}

.list > button:hover kbd {
  color: inherit;
}

hr {
  width: 100%;
  height: 1px;
  margin: 4px 0;
  border: 0;
  background: var(--line);
}
</style>
