<script setup lang="ts" generic="T extends string">
import { Check, ChevronDown } from '@lucide/vue'
import { type Component, computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

/** A button that says what is picked, and a short list below it to pick something else. */
const props = defineProps<{ label: string; items: readonly { id: T; name: string; about: string; icon: Component }[] }>()
const picked = defineModel<T>({ required: true })
const root = useTemplateRef('root')
const isOpen = ref(false)
const shown = computed(() => props.items.find((x) => x.id === picked.value) ?? props.items[0])

const options = () => [...root.value!.querySelectorAll<HTMLElement>('[role=menuitemradio]')]

async function open() {
  isOpen.value = !isOpen.value
  if (!isOpen.value) return
  await nextTick()
  options()[props.items.indexOf(shown.value)]?.focus({ preventScroll: true })
}

function step(by: number) {
  const all = options()
  all.at((all.indexOf(document.activeElement as HTMLElement) + by) % all.length)?.focus()
}

function close() {
  isOpen.value = false
  root.value?.querySelector('button')?.focus({ preventScroll: true })
}

function pick(id: T, event: MouseEvent) {
  picked.value = id
  // Only with the keyboard: a button that has it would take keys from the map.
  if (event.detail) isOpen.value = false
  else close()
}

const away = (event: Event) => isOpen.value && !root.value?.contains(event.target as Node) && (isOpen.value = false)
onMounted(() => addEventListener('pointerdown', away, true))
onBeforeUnmount(() => removeEventListener('pointerdown', away, true))
</script>

<template>
  <div ref="root" class="pick" @keydown.esc="isOpen && ($event.stopPropagation(), close())">
    <button type="button" class="shown" :title="`${label}. ${shown.about}`" :aria-label="`${label}: ${shown.name}`" aria-haspopup="menu" :aria-expanded="isOpen" @click="open"><component :is="shown.icon" :size="15" /><span>{{ shown.name }}</span><ChevronDown :size="13" class="down" /></button>
    <div v-if="isOpen" class="list" role="menu" :aria-label="label" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)">
      <button v-for="x in items" :key="x.id" type="button" role="menuitemradio" :aria-checked="x.id === shown.id" :title="x.about" @click="pick(x.id, $event)"><Check v-if="x.id === shown.id" :size="15" class="tick" /><component :is="x.icon" v-else :size="15" /><span>{{ x.name }}</span></button>
    </div>
  </div>
</template>

<style scoped>
.pick {
  position: relative;
  flex: 1;
  min-width: 0;
}

button {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 26px;
  padding: 0 8px;
  text-align: left;
}

span {
  flex: 1;
}

svg {
  flex: none;
  color: var(--muted);
}

.shown {
  background: var(--well);
  font-weight: 560;
}

.shown:hover,
.shown[aria-expanded='true'] {
  background: var(--hover);
}

.list {
  position: absolute;
  z-index: 5;
  top: calc(100% + 2px);
  right: 0;
  left: 0;
  padding: 3px;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  box-shadow: 0 8px 22px rgb(0 0 0 / 0.5);
}

.list button {
  height: 24px;
  padding: 0 6px;
}

.list button:is(:hover, :focus-visible) {
  outline: none;
  background: var(--ember-deep);
  color: #fff;
}

.list .tick {
  color: var(--ember);
}

.list button:is(:hover, :focus-visible) svg {
  color: inherit;
}
</style>
