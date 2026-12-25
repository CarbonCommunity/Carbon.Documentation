<script setup lang="ts">
import { LayoutGrid, X } from '@lucide/vue'
import { computed, ref, useTemplateRef, watch } from 'vue'
import { hashOf, place } from '../route'
import type { Section } from '../sections'

/** The sections on a phone: the first ones in reach of the thumb, the rest one tap further. */
const props = defineProps<{ sections: Section[]; slug: string; isBooting: boolean }>()
defineSlots<{ default(): unknown }>()

const IN_BAR = 4

const sheet = useTemplateRef('sheet')
const isOpen = ref(false)
const first = computed(() => props.sections.slice(0, IN_BAR))
const rest = computed(() => props.sections.slice(IN_BAR))
const nameOf = (section: Section) => section.short ?? section.label
/** The open section, when it has no place of its own in the bar. */
const other = computed(() => rest.value.find((x) => x.id === place.section))
const isClosed = (section: Section) => props.isBooting && section.needsServer

function toggle() {
  if (isOpen.value) return sheet.value?.close()
  sheet.value?.showModal()
  isOpen.value = true
}

watch(() => place.section, () => sheet.value?.close())
</script>

<template>
  <div class="phone-bar" role="navigation" aria-label="Server">
    <a v-for="section in first" :key="section.id" :href="hashOf(slug, section.id)" target="_self" :class="{ closed: isClosed(section) }" :aria-current="place.section === section.id ? 'page' : undefined"><component :is="section.icon" :size="20" />{{ nameOf(section) }}</a>
    <button type="button" :class="{ current: other }" :aria-label="other && `More, now ${nameOf(other)}`" aria-haspopup="dialog" :aria-expanded="isOpen" @click="toggle"><LayoutGrid :size="20" />{{ other ? nameOf(other) : 'More' }}</button>

    <dialog ref="sheet" aria-label="More" @close="isOpen = false" @click.self="sheet?.close()">
      <div class="sheet">
        <header>
          <h2>More</h2>
          <button type="button" class="close" aria-label="Close" @click="sheet?.close()"><X :size="20" /></button>
        </header>
        <div class="rest">
          <!-- The one that is open changes no address, so it closes by itself. -->
          <a v-for="section in rest" :key="section.id" :href="hashOf(slug, section.id)" target="_self" :class="{ closed: isClosed(section) }" :aria-current="place.section === section.id ? 'page' : undefined" @click="place.section === section.id && sheet?.close()"><component :is="section.icon" :size="22" />{{ nameOf(section) }}</a>
        </div>
        <div class="session"><slot /></div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.phone-bar {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--line);
  background: var(--bg);
}

.phone-bar > a,
.phone-bar > button,
.rest a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  color: var(--muted);
  font-weight: 540;
  line-height: 1.2;
  touch-action: manipulation;
}

.phone-bar > a,
.phone-bar > button {
  height: 56px;
  font-size: 12px;
}

.phone-bar > :is([aria-current], .current) {
  box-shadow: inset 0 2px var(--ember);
  color: var(--text);
}

.phone-bar :is([aria-current], .current) svg {
  color: var(--ember);
}

.phone-bar :focus-visible {
  outline-offset: -2px;
}

.closed {
  opacity: 0.45;
}

dialog {
  width: 100%;
  max-width: none;
  max-height: 85dvh;
  margin: auto 0 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 0;
  border-top: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--text);
}

dialog[open] {
  animation: rise 0.18s ease-out;
}

dialog::backdrop {
  background: rgb(10 9 9 / 0.7);
}

@keyframes rise {
  from {
    transform: translateY(24px);
    opacity: 0;
  }
}

.sheet {
  padding: 0 12px calc(12px + env(safe-area-inset-bottom));
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding-left: 4px;
}

h2 {
  font-size: 17px;
}

.close {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: -8px;
  color: var(--muted);
}

.rest {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.rest a {
  gap: 7px;
  height: 72px;
  background: var(--raised);
  color: var(--text);
  font-size: 13.5px;
}

.rest svg {
  color: var(--muted);
}

.rest [aria-current] {
  box-shadow: inset 0 2px var(--ember);
}

.session {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

@media (min-width: 560px) {
  .rest {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
</style>
