<script lang="ts">
import type { Component } from 'vue'

export interface MenuItem {
  label: string
  icon: Component
  keys?: string
  isDangerous?: boolean
  /** Starts a new part of the menu. */
  isApart?: boolean
  isDisabled?: boolean
  run: () => void
}
</script>

<script setup lang="ts">
import { onMounted, reactive, useTemplateRef } from 'vue'

/** A menu at a point on the screen. Open as long as it is rendered. */
const props = defineProps<{ x: number; y: number; label: string; items: MenuItem[] }>()
const emit = defineEmits<{ close: [] }>()
const menu = useTemplateRef('menu')
const at = reactive({ x: props.x, y: props.y })
const cameFrom = document.activeElement as HTMLElement | null

onMounted(() => {
  const box = menu.value!
  box.showPopover()
  at.x = Math.max(8, Math.min(props.x, innerWidth - box.offsetWidth - 8))
  at.y = Math.max(8, Math.min(props.y, innerHeight - box.offsetHeight - 8))
  box.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
})

function choose(item: MenuItem) {
  cameFrom?.focus({ preventScroll: true })
  emit('close')
  item.run()
}

function onKey(event: KeyboardEvent) {
  const buttons = [...menu.value!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = { ArrowDown: index + 1, ArrowUp: index - 1 + buttons.length, Home: 0, End: buttons.length - 1 }[event.key]
  if (event.key === 'Tab') event.preventDefault()
  if (next === undefined) return
  event.preventDefault()
  buttons[next % buttons.length].focus()
}
</script>

<template>
  <div ref="menu" popover role="menu" :aria-label="label" :style="{ left: `${at.x}px`, top: `${at.y}px` }" @toggle="($event as ToggleEvent).newState === 'closed' && emit('close')" @keydown.stop="onKey" @contextmenu.prevent>
    <template v-for="item in items" :key="item.label">
      <hr v-if="item.isApart" />
      <button type="button" role="menuitem" tabindex="-1" :class="{ bad: item.isDangerous }" :disabled="item.isDisabled" @click="choose(item)">
        <component :is="item.icon" :size="15" /><span>{{ item.label }}</span><kbd v-if="item.keys">{{ item.keys }}</kbd>
      </button>
    </template>
  </div>
</template>

<style scoped>
[role='menu'] {
  position: fixed;
  inset: auto;
  min-width: 200px;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
  overflow-y: auto;
  margin: 0;
  padding: 5px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 16px 44px rgb(0 0 0 / 0.5);
}

button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 31px;
  padding: 0 10px;
  border-radius: var(--radius);
  font-size: 14px;
  text-align: left;
}

button:is(:hover, :focus-visible) {
  outline: none;
  background: var(--raised);
}

button:disabled {
  opacity: 0.45;
}

button svg {
  flex: none;
  color: var(--faint);
}

button span {
  flex: 1;
}

button.bad,
button.bad svg {
  color: var(--bad);
}

kbd {
  border: 0;
  background: none;
  color: var(--faint);
  font-family: inherit;
  font-size: 12px;
}

hr {
  margin: 5px 0;
  border: 0;
  border-top: 1px solid var(--line);
}

@media (pointer: coarse) {
  button {
    min-height: 42px;
  }

  kbd {
    display: none;
  }
}
</style>
