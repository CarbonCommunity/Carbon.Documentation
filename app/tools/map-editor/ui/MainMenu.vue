<script setup lang="ts">
import { Check, Info } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import type { MenuGroup, MenuItem } from './menus'

/** Everything the editor can do on one panel, in columns under what it is about. */
defineProps<{ menus: MenuGroup[] }>()
const emit = defineEmits<{ close: [] }>()
const root = useTemplateRef('root')

onMounted(async () => {
  await nextTick()
  root.value?.focus({ preventScroll: true })
})

function pick(item: MenuItem) {
  emit('close')
  item.run?.()
}

const ITEMS = '.item:not(:disabled)'
const shownKey = (key: string) => key.replace(/,$/, 'Comma')

/** Up and down go through a column and on to the next one, left and right to what is beside it. */
function step(event: KeyboardEvent) {
  const by = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[event.key]
  const all = [...root.value!.querySelectorAll<HTMLElement>(ITEMS)]
  const now = document.activeElement as HTMLElement
  const at = all.indexOf(now)
  if (event.key === 'Home') return all[0]?.focus()
  if (event.key === 'End') return all.at(-1)?.focus()
  if (!by) return
  if (at < 0) return all.at(by[0] + by[1] > 0 ? 0 : -1)?.focus()
  if (by[1]) return all.at((at + by[1]) % all.length)?.focus()
  const columns = [...root.value!.querySelectorAll<HTMLElement>('section')].filter((x) => x.querySelector(ITEMS))
  const next = columns.at((columns.findIndex((x) => x.contains(now)) + by[0]) % columns.length)!
  const { top } = now.getBoundingClientRect()
  const away = (x: HTMLElement) => Math.abs(x.getBoundingClientRect().top - top)
  ;[...next.querySelectorAll<HTMLElement>(ITEMS)].sort((a, b) => away(a) - away(b))[0]?.focus()
}

/** One line is lit, whether the mouse or the keys got there. */
function point(event: PointerEvent) {
  const item = (event.target as HTMLElement).closest<HTMLElement>('.item')
  if (item && item !== document.activeElement && !item.matches(':disabled')) item.focus({ preventScroll: true })
}

/** The button that opened it closes it by itself. */
const away = ({ target }: Event) => !root.value?.contains(target as Node) && !(target as HTMLElement).closest?.('[data-guide="menu"]') && emit('close')
onMounted(() => addEventListener('pointerdown', away, true))
onBeforeUnmount(() => removeEventListener('pointerdown', away, true))
</script>

<template>
  <div id="main-menu" ref="root" class="main-menu" role="menu" tabindex="-1" aria-label="Menu" @keydown.esc.stop.prevent="emit('close')" @keydown.down.prevent.stop="step" @keydown.up.prevent.stop="step" @keydown.left.prevent.stop="step" @keydown.right.prevent.stop="step" @keydown.home.prevent.stop="step" @keydown.end.prevent.stop="step" @pointermove="point">
    <section v-for="menu in menus" :key="menu.id" role="group" :aria-label="menu.name" :data-guide="`menu-${menu.id}`">
      <h2 :title="menu.name.length > 28 ? menu.name : undefined">{{ menu.name }}</h2>
      <template v-for="item in menu.items" :key="item.name">
        <hr v-if="item.starts" />
        <a v-if="item.href" class="item" role="menuitem" :href="item.href" target="_blank" @click="emit('close')"><component :is="item.icon" v-if="item.icon" :size="14" /><span>{{ item.name }}</span></a>
        <button v-else type="button" class="item" :role="item.isOn === undefined ? 'menuitem' : 'menuitemcheckbox'" :aria-checked="item.isOn" :disabled="item.isOff" @click="pick(item)">
          <i v-if="item.isOn !== undefined" class="box" :class="{ on: item.isOn }"><Check v-if="item.isOn" :size="11" /></i>
          <component :is="item.icon" v-else-if="item.icon" :size="14" />
          <span>{{ item.name }}</span>
          <kbd v-if="item.key">{{ shownKey(item.key) }}</kbd>
        </button>
      </template>
    </section>
    <p class="foot"><Info :size="14" /> A right click on the map gives you the list for what is there. What the map shows is under View, at the top right.</p>
  </div>
</template>

<style scoped>
.main-menu {
  position: absolute;
  z-index: 40;
  top: 37px;
  left: 55px;
  display: grid;
  grid-template-columns: 220px 222px 232px 220px 214px;
  max-width: calc(100% - 55px);
  max-height: calc(100% - 37px);
  overflow-y: auto;
  border: solid var(--line-strong);
  border-width: 0 1px 1px 0;
  outline: none;
  background: #1d1e19;
  scrollbar-width: thin;
}

section {
  padding: 8px 0 10px;
  border-right: 1px solid var(--edge);
  min-width: 0;
}

section:last-of-type {
  border-right: 0;
}

h2 {
  overflow: hidden;
  height: 24px;
  padding: 0 14px;
  color: var(--folder);
  font-size: 12px;
  font-stretch: inherit;
  font-weight: 650;
  line-height: 24px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 25px;
  padding: 0 14px;
  outline: none;
  color: var(--text);
  text-align: left;
  text-decoration: none;
  white-space: nowrap;
}

.item span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item svg {
  flex: none;
  color: var(--faint);
}

.item:focus {
  background: var(--picked);
  color: #fff;
}

.item:focus :is(svg, kbd) {
  color: #dfe8cf;
}

.item:disabled {
  opacity: 1;
  color: #7a7c70;
}

.item:disabled :is(svg, kbd) {
  color: #5f6157;
}

kbd {
  padding: 0;
  border: 0;
  background: none;
  color: var(--faint);
  font: inherit;
  font-size: 11.5px;
}

.box {
  display: grid;
  flex: none;
  place-items: center;
  width: 13px;
  height: 13px;
  margin-right: 1px;
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

.box.on {
  background: var(--ember-deep);
  box-shadow: none;
}

.box svg {
  color: #fff;
}

hr {
  height: 1px;
  margin: 6px 14px;
  border: 0;
  background: var(--line);
}

.foot {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 14px;
  border-top: 1px solid var(--edge);
  background: #181915;
  color: var(--muted);
  font-size: 12px;
}

.foot svg {
  flex: none;
}

@media (max-width: 1500px) {
  .main-menu {
    left: 53px;
    grid-template-columns: 199px 205px 214px 205px 206px;
  }

  h2,
  .item {
    padding: 0 11px;
  }

  hr {
    margin: 6px 11px;
  }
}

@media (max-height: 850px) {
  .item {
    height: 24px;
  }

  .foot {
    display: none;
  }
}

@media (max-width: 1050px) {
  .main-menu {
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    right: 0;
  }

  section {
    border-bottom: 1px solid var(--edge);
  }
}

@media (max-width: 719px) {
  .main-menu {
    left: 0;
    max-width: 100%;
  }
}

@media (max-width: 420px) {
  .main-menu {
    grid-template-columns: minmax(0, 1fr);
  }

  .item {
    height: 34px;
  }
}
</style>
