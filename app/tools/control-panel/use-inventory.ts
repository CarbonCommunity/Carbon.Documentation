import { computed, ref, shallowRef } from 'vue'
import { inventory, moveItem, type Inventory, type Item, type Slot } from '../server/calls'
import { ask } from './ask'
import { number, quote } from './format'
import { itemList, loadItems, nameOfItem } from './items'
import { usePanel, usePoll } from './panel'
import { change, messageOf, toast } from './toasts'

/** Of everything, when the name isn't a known one: the server also takes a part of a name. */
const totalOf = (list: Inventory, shortName?: string) => [...list.main, ...list.belt, ...list.wear, ...(list.backpack?.items ?? [])].filter((x) => !shortName || x.shortName === shortName).reduce((sum, x) => sum + x.amount, 0)

export const describeItem = (item: Item) => `${nameOfItem(item.shortName)}${item.amount > 1 ? `, ${number(item.amount)}` : ''}${item.hasCondition ? `, ${Math.round(item.conditionLeft * 100)}% left` : ''}`

/** What a player carries, kept up to date. Selecting an item only shows it. Items move by dragging, or with the Move button for keyboards and phones. */
export function useInventory(steamId: string) {
  const { session, can } = usePanel()
  const isAllowed = can('players_inventory')
  const data = shallowRef<Inventory | null>(null)
  const problem = ref('')
  const picked = ref<Slot | null>(null)
  const isMoving = ref(false)
  /** The next slot that is pressed is where the picked item goes. */
  const isPlacing = ref(false)

  async function refresh() {
    try {
      data.value = await inventory(session.link, steamId)
      problem.value = ''
    } catch (error) {
      if (!data.value) problem.value = messageOf(error)
      throw error
    }
  }
  usePoll(() => (isMoving.value || !isAllowed ? undefined : refresh()), 2500)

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
    pick(null)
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
      write: () => moveItem(session.link, steamId, from, to),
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

  /** Puts what is picked there. */
  const put = (to: Slot) => void (picked.value && move(picked.value, to))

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

  return { data, problem, picked, pickedItem, isMoving, isPlacing, isAllowed, itemAt, isPicked, pick, press, put, give }
}

export type InventoryState = ReturnType<typeof useInventory>
