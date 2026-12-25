import { computed, ref, shallowRef } from 'vue'
import { itemIcon } from '../../rust-files/item-icons'

export interface Item {
  Id: number
  ShortName: string
  DisplayName: string
  Hidden: boolean
}

const items = shallowRef<Item[]>([])
export const itemsState = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')

/** Rust's items, for the picker and the icons. Without them an id can still be typed in. */
export async function loadItems() {
  if (itemsState.value === 'loading' || itemsState.value === 'ready') return
  itemsState.value = 'loading'
  try {
    const response = await fetch('https://api.carbonmod.gg/meta/rust/items.json')
    if (!response.ok) throw new Error(String(response.status))
    const list = (await response.json()) as Item[]
    items.value = list.map(({ Id, ShortName, DisplayName, Hidden }) => ({ Id, ShortName, DisplayName, Hidden }))
    itemsState.value = 'ready'
  } catch {
    itemsState.value = 'failed'
  }
}

const byId = computed(() => new Map(items.value.map((x) => [x.Id, x])))
export const visibleItems = computed(() => items.value.filter((x) => !x.Hidden).sort((a, b) => a.DisplayName.localeCompare(b.DisplayName)))

export const itemById = (id: number) => byId.value.get(id)
export const itemByName = (name: string) => items.value.find((x) => x.ShortName === name)
/** The picture of an item, null while there is none, and its name. What uses it calls `useItemIcons` too. */
export const iconOfId = (id: number) => {
  const item = itemById(id)
  return item && { url: itemIcon(item.ShortName) ?? null, name: item.DisplayName }
}
