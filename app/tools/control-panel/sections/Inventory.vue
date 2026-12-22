<script setup lang="ts">
import { computed, reactive, ref, shallowRef } from 'vue'
import { inventory, moveItem, type Container, type Inventory, type Item, type Slot } from '../../server/calls'
import { ask } from '../ask'
import { number, quote } from '../format'
import { itemList, loadItems, nameOfItem } from '../items'
import { usePanel, usePoll } from '../panel'
import { change, messageOf, toast } from '../toasts'

/** What a player carries. Items move by dragging, or by picking one and then its new place. */
const props = defineProps<{ steamId: string }>()
const { session, can } = usePanel()

const GROUPS = [
  { container: 'main', label: 'Inventory', slots: 24 },
  { container: 'belt', label: 'Belt', slots: 6 },
  { container: 'wear', label: 'Clothing', slots: 8 },
] as const

const data = shallowRef<Inventory | null>(null)
const problem = ref('')
const picked = ref<Slot | null>(null)
const isMoving = ref(false)
/** New items don't have a picture right away. */
const noPicture = reactive(new Set<string>())

async function refresh() {
  try {
    data.value = await inventory(session.link, props.steamId)
    problem.value = ''
  } catch (error) {
    if (!data.value) problem.value = messageOf(error)
    throw error
  }
}
usePoll(() => (isMoving.value ? undefined : refresh()), 2500)

const itemsOf = (container: Container) => (container === 'main' || container === 'belt' || container === 'wear' ? (data.value?.[container] ?? []) : [])
const itemAt = (slot: Slot) => itemsOf(slot.container).find((x) => x.position === slot.position)
const isPicked = (slot: Slot) => picked.value?.container === slot.container && picked.value.position === slot.position
const pickedItem = computed(() => (picked.value ? itemAt(picked.value) : undefined))

const describe = (item: Item) => `${nameOfItem(item.shortName)}${item.amount > 1 ? `, ${number(item.amount)}` : ''}${item.hasCondition ? `, ${Math.round(item.conditionLeft * 100)}% left` : ''}`

async function move(from: Slot, to: Slot) {
  picked.value = null
  if (isMoving.value) return
  const item = itemAt(from)
  if (!item || (from.container === to.container && from.position === to.position)) return
  const name = nameOfItem(item.shortName)
  if (to.container === 'delete') {
    const answer = await ask({ title: `Delete ${name}?`, text: `${item.amount > 1 ? `All ${number(item.amount)} are` : 'It’s'} gone for good. Drop it instead to leave it on the ground.`, confirm: 'Delete', isDangerous: true })
    if (answer === null) return
  }
  isMoving.value = true
  // The server only knows the slot, and the player may have put something else there by now.
  try {
    await refresh()
  } catch (error) {
    toast('bad', `${name} wasn’t moved. ${messageOf(error)}`)
    isMoving.value = false
    return
  }
  const found = itemAt(from)
  if (!found || found.id !== item.id || found.amount !== item.amount) {
    toast('bad', `${name} isn’t in that slot anymore. Nothing was moved.`)
    isMoving.value = false
    return
  }
  await change({
    write: () => moveItem(session.link, props.steamId, from, to),
    check: async () => {
      await refresh()
      const left = itemAt(from)
      return !left || left.id !== item.id || left.amount !== item.amount
    },
    done: to.container === 'drop' ? `${name} is on the ground` : to.container === 'delete' ? `${name} is deleted` : `${name} was moved`,
    failed: `${name} stayed where it was. It may not fit there.`,
  })
  isMoving.value = false
}

function press(slot: Slot) {
  if (isPicked(slot)) picked.value = null
  else if (picked.value) void move(picked.value, slot)
  else if (itemAt(slot)) picked.value = slot
}

function onDrop(slot: Slot) {
  if (picked.value) void move(picked.value, slot)
}

const targetOf = (container: 'drop' | 'delete'): Slot => ({ container, position: 0 })

// ---------- Giving ----------

const newItem = ref('')
const newAmount = ref(1)

/** Of everything, when the name isn't a known one: the server also takes a part of a name. */
const totalOf = (list: Inventory, shortName?: string) => [...list.main, ...list.belt, ...list.wear].filter((x) => !shortName || x.shortName === shortName).reduce((sum, x) => sum + x.amount, 0)

async function give() {
  const text = newItem.value.trim()
  const shortName = itemList.value.find((x) => x.name.toLowerCase() === text.toLowerCase())?.shortName ?? text.toLowerCase()
  if (!shortName || !data.value) return
  const known = itemList.value.find((x) => x.shortName === shortName)?.shortName
  const before = totalOf(data.value, known)
  const isGiven = await change({
    write: () => session.run(`inventory.giveto ${props.steamId} ${quote(shortName)} ${newAmount.value}`),
    check: async () => {
      await refresh()
      return totalOf(data.value!, known) > before
    },
    done: `Gave ${number(newAmount.value)} ${nameOfItem(shortName)}`,
    failed: 'Nothing arrived. The name may be wrong or the inventory full.',
  })
  if (isGiven) newItem.value = ''
}
</script>

<template>
  <div @keydown.esc="picked && ($event.stopPropagation(), (picked = null))">
    <p v-if="problem" class="muted">{{ problem }}</p>
    <p v-else-if="!data" class="muted" role="status">Loading the inventory</p>
    <template v-else>
      <p class="hint" role="status">
        {{ pickedItem ? `${describe(pickedItem)}. Pick where it goes.` : 'Drag an item, or select it and then its new place.' }}
      </p>
      <div v-for="group in GROUPS" :key="group.container">
        <h3>{{ group.label }}</h3>
        <div class="slots" :class="group.container">
          <button
            v-for="slot in Array.from({ length: group.slots }, (_, position) => ({ container: group.container, position }))"
            :key="slot.position"
            type="button"
            class="slot"
            :class="{ active: slot.container === 'belt' && slot.position === data.activeSlot }"
            :aria-pressed="isPicked(slot)"
            :aria-label="itemAt(slot) ? describe(itemAt(slot)!) : `Empty, ${group.label} ${slot.position + 1}`"
            :title="itemAt(slot) ? describe(itemAt(slot)!) : undefined"
            :disabled="isMoving || (!itemAt(slot) && !picked)"
            :draggable="!!itemAt(slot)"
            @click="press(slot)"
            @dragstart="picked = slot"
            @dragend="picked = null"
            @dragover.prevent
            @drop.prevent="onDrop(slot)"
          >
            <template v-if="itemAt(slot)">
              <span v-if="noPicture.has(itemAt(slot)!.shortName)" class="name">{{ nameOfItem(itemAt(slot)!.shortName) }}</span>
              <img v-else :key="itemAt(slot)!.shortName" :src="`https://cdn.carbonmod.gg/items/${itemAt(slot)!.shortName}.png`" alt="" draggable="false" loading="lazy" @error="noPicture.add(itemAt(slot)!.shortName)" />
              <span v-if="itemAt(slot)!.amount > 1" class="amount numbers">{{ number(itemAt(slot)!.amount) }}</span>
              <span v-if="itemAt(slot)!.hasCondition" class="condition"><i :style="{ height: `${itemAt(slot)!.conditionLeft * 100}%` }" /></span>
            </template>
          </button>
        </div>
      </div>

      <div class="ends">
        <button type="button" class="button small" :disabled="!picked" @click="onDrop(targetOf('drop'))" @dragover.prevent @drop.prevent="onDrop(targetOf('drop'))">Drop on the ground</button>
        <button type="button" class="button small danger" :disabled="!picked" @click="onDrop(targetOf('delete'))" @dragover.prevent @drop.prevent="onDrop(targetOf('delete'))">Delete</button>
      </div>

      <div v-if="data.looting" class="looting">
        <h3>In the container they have open</h3>
        <ul>
          <li v-for="item in data.looting.items" :key="item.position">{{ describe(item) }}</li>
          <li v-if="data.looting.items.length === 0" class="muted">Empty</li>
        </ul>
      </div>

      <form v-if="can('console_input')" class="give" @submit.prevent="give">
        <label class="labeled">Give an item<input v-model="newItem" class="field" list="item-names" placeholder="rifle.ak" autocomplete="off" spellcheck="false" @focus="loadItems" /></label>
        <label class="labeled">Amount<input v-model.number="newAmount" class="field" type="number" min="1" max="100000" required /></label>
        <button type="submit" class="button small" :disabled="!newItem.trim()">Give</button>
        <datalist id="item-names">
          <option v-for="item in itemList" :key="item.shortName" :value="item.shortName">{{ item.name }}</option>
        </datalist>
      </form>
    </template>
  </div>
</template>

<style scoped>
.hint {
  min-height: 22px;
  color: var(--muted);
  font-size: 14px;
}

h3 {
  margin: 14px 0 6px;
  font-size: 14px;
}

.slots {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}

.wear {
  grid-template-columns: repeat(8, minmax(0, 1fr));
}

.slot {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.slot:disabled {
  opacity: 1;
  cursor: default;
}

.slot:not(:disabled):hover {
  border-color: var(--faint);
}

.slot.active {
  border-color: var(--info);
}

.slot[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--ember-tint);
}

img {
  width: 82%;
  height: 82%;
  object-fit: contain;
}

.name {
  padding: 0 4px;
  overflow-wrap: anywhere;
  font-size: 10.5px;
  line-height: 1.2;
  text-align: center;
}

.amount {
  position: absolute;
  right: 3px;
  bottom: 1px;
  padding: 0 2px;
  border-radius: 2px;
  background: rgb(15 14 14 / 0.7);
  font-size: 11.5px;
  line-height: 1.3;
}

.condition {
  position: absolute;
  inset: 0 auto 0 0;
  display: flex;
  align-items: flex-end;
  width: 3px;
  background: var(--line);
}

.condition i {
  width: 100%;
  background: var(--good);
}

.ends {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.looting ul {
  padding: 0;
  list-style: none;
  font-size: 14px;
}

.give {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 88px auto;
  align-items: end;
  gap: 8px;
  margin-top: 18px;
}

.give .button {
  min-height: 34px;
}
</style>
