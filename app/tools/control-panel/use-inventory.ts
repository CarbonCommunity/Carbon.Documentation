import { computed, ref, shallowRef } from 'vue'
import { inventory, moveItem, type Inventory, type Item, type Slot } from '../server/calls'
import { ask } from './ask'
import { number, quote } from './format'
import { itemList, loadItems, nameOfItem, stackOfItem } from './items'
import { usePanel, usePoll } from './panel'
import { change, messageOf, toast } from './toasts'

/** Of everything, when the name isn't a known one: the server also takes a part of a name. */
const totalOf = (list: Inventory, shortName?: string) => [...list.main, ...list.belt, ...list.wear, ...(list.backpack?.items ?? [])].filter((x) => !shortName || x.shortName === shortName).reduce((sum, x) => sum + x.amount, 0)

export const describeItem = (item: Item) => `${nameOfItem(item.shortName)}${item.amount > 1 ? `, ${number(item.amount)}` : ''}${item.hasCondition ? `, ${Math.round(item.conditionLeft * 100)}% left` : ''}`

/** Servers with an older Carbon don't send which item it is, only what kind. */
function isSame(a: Item | undefined, b: Item) {
  const id = b.details?.id ?? '0'
  return !!a && (id !== '0' ? a.details?.id === id : a.id === b.id) && a.amount === b.amount
}

/** The place among the clothes where a backpack goes. */
export const BACKPACK_SLOT = 7

/** What it looks like after a move, as far as the page can know. The server's answer comes right after and wins. */
function moved(list: Inventory, from: Slot, to: Slot): Inventory {
  const sides = { main: list.main, belt: list.belt, wear: list.wear, backpack: list.backpack?.items ?? [] }
  const listOf = (slot: Slot) => (slot.container in sides ? sides[slot.container as keyof typeof sides] : [])
  const item = listOf(from).find((x) => x.position === from.position)
  const other = listOf(to).find((x) => x.position === to.position)
  if (!item) return list
  const stack = stackOfItem(item.shortName)
  const isStacking = other?.id === item.id && stack !== 1
  const added = isStacking ? Math.min(item.amount, stack - other.amount) : 0
  if (isStacking && added <= 0) return list
  const place = (slot: Slot, next: Item | undefined) => {
    if (!(slot.container in sides)) return
    const rest = listOf(slot).filter((x) => x.position !== slot.position)
    sides[slot.container as keyof typeof sides] = next ? [...rest, { ...next, position: slot.position }] : rest
  }
  if (other && isStacking) {
    place(from, added < item.amount ? { ...item, amount: item.amount - added } : undefined)
    place(to, { ...other, amount: other.amount + added })
  } else {
    place(from, other)
    place(to, item)
  }
  const isBackpack = [from, to].some((x) => x.container === 'wear' && x.position === BACKPACK_SLOT)
  return { ...list, main: sides.main, belt: sides.belt, wear: sides.wear, backpack: list.backpack && !isBackpack ? { ...list.backpack, items: sides.backpack } : list.backpack && null }
}

/** What a player carries, kept up to date. Selecting an item only shows it. Items move by dragging, or with the Move button for keyboards and phones. */
export function useInventory(steamId: string) {
  const { session, can } = usePanel()
  const isAllowed = can('players_inventory')
  const data = shallowRef<Inventory | null>(null)
  const problem = ref('')
  const picked = ref<Slot | null>(null)
  /** The slot an item is being dragged out of. What is selected stays selected. */
  const dragged = ref<Slot | null>(null)
  /** The next slot that is pressed is where the picked item goes. */
  const isPlacing = ref(false)

  /** How often something was moved here. */
  let changes = 0

  /** Says whether the answer was used. One that was asked for before the latest move is out of date. */
  async function refresh() {
    const asked = changes
    try {
      const answer = await inventory(session.link, steamId)
      if (asked !== changes) return false
      data.value = answer
      problem.value = ''
      return true
    } catch (error) {
      if (!data.value) problem.value = messageOf(error)
      throw error
    }
  }
  usePoll(() => (isAllowed ? refresh() : undefined), 2500)

  const itemsOf = (container: Slot['container']) => {
    if (container === 'backpack') return data.value?.backpack?.items
    return container === 'main' || container === 'belt' || container === 'wear' ? data.value?.[container] : undefined
  }
  const itemAt = ({ container, position }: Slot) => itemsOf(container)?.find((x) => x.position === position)
  const isPicked = (slot: Slot) => picked.value?.container === slot.container && picked.value.position === slot.position
  const pickedItem = computed(() => (picked.value ? itemAt(picked.value) : undefined))

  function pick(slot: Slot | null) {
    picked.value = slot
    isPlacing.value = false
    if (slot) loadItems()
  }

  async function move(from: Slot, to: Slot) {
    let item = itemAt(from)
    if (!item || (from.container === to.container && from.position === to.position)) return
    // A backpack can't go into itself.
    if (to.container === 'backpack' && from.container === 'wear' && from.position === BACKPACK_SLOT) return
    const name = nameOfItem(item.shortName)
    if (to.container === 'delete') {
      const answer = await ask({ title: `Delete ${name}?`, text: `${item.amount > 1 ? `All ${number(item.amount)} are` : 'It’s'} gone for good. Drop it instead to leave it on the ground.`, confirm: 'Delete', isDangerous: true })
      if (answer === null) return
      // The server only knows the slot, and the player may have put something else there by now.
      await refresh().catch(() => {})
      const found = itemAt(from)
      if (!isSame(found, item)) {
        toast('bad', `${name} isn’t in that slot anymore. Nothing was deleted.`)
        return
      }
      item = found!
    }
    const before = data.value!
    try {
      moveItem(session.link, steamId, from, to)
      // It shows right away. The server does things in order, so what it sends next already has the move in it.
      data.value = moved(before, from, to)
      changes++
      if (await refresh()) {
        if (isSame(itemAt(from), item)) toast('bad', `${name} stayed where it was. It may not fit there.`)
      }
    } catch (error) {
      if (data.value === before) toast('bad', `${name} wasn’t moved. ${messageOf(error)}`)
    }
  }

  /** Puts what is picked there. */
  function put(to: Slot) {
    const from = picked.value
    pick(null)
    if (from) void move(from, to)
  }

  function drag(slot: Slot | null) {
    dragged.value = slot
    if (slot) loadItems()
  }

  function drop(to: Slot) {
    const from = dragged.value
    drag(null)
    if (!from) return
    // The details stay with the item they are about.
    if (isPicked(from)) pick(to.container === 'drop' || to.container === 'delete' ? null : to)
    void move(from, to)
  }

  function press(slot: Slot) {
    if (isPlacing.value && !isPicked(slot)) put(slot)
    else pick(isPicked(slot) || !itemAt(slot) ? null : slot)
  }

  /** `text` is a name or a short name. Says whether it arrived. */
  async function give(text: string, amount: number) {
    const wanted = text.trim().toLowerCase()
    const shortName = itemList.value.find((x) => x.name.toLowerCase() === wanted)?.shortName ?? wanted
    if (!shortName || !data.value) return false
    const known = itemList.value.find((x) => x.shortName === shortName)?.shortName
    const before = totalOf(data.value, known)
    return change({
      write: () => session.run(`inventory.giveto ${steamId} ${quote(shortName)} ${amount}`),
      check: async () => {
        await refresh()
        return totalOf(data.value!, known) > before
      },
      done: `Gave ${number(amount)} ${nameOfItem(shortName)}`,
      failed: 'Nothing arrived. The name may be wrong or the inventory full.',
    })
  }

  return { data, problem, picked, pickedItem, isPlacing, isAllowed, itemAt, isPicked, pick, press, put, dragged, drag, drop, give }
}

export type InventoryState = ReturnType<typeof useInventory>
