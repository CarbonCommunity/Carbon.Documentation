import { shallowRef } from 'vue'

const ITEMS_URL = 'https://api.carbonmod.gg/meta/rust/items.json'

interface ItemInfo {
  shortName: string
  name: string
  description: string
  /** How many fit in a slot, unless the server changed it. */
  stack: number
}

/** What can be given. */
export const itemList = shallowRef<ItemInfo[]>([])
/** Every item by short name, also hidden ones like photos. */
const allItems = shallowRef(new Map<string, ItemInfo>())
let request: Promise<void> | undefined

/** Every item in Rust, with names to read. Over a megabyte, so only when someone looks at one or starts to give one. */
export function loadItems() {
  request ??= fetch(ITEMS_URL)
    .then((response) => response.json() as Promise<{ ShortName: string; DisplayName: string; Description: string | null; Stack: number; Hidden: boolean }[]>)
    .then((items) => {
      const infoOf = (x: (typeof items)[number]) => ({ shortName: x.ShortName, name: x.DisplayName, description: x.Description ?? '', stack: x.Stack })
      allItems.value = new Map(items.map((x) => [x.ShortName, infoOf(x)]))
      itemList.value = items
        .filter((x) => !x.Hidden)
        .map(infoOf)
        .sort((a, b) => a.name.localeCompare(b.name))
    })
    .catch(() => {
      // Typing the short name works without the list.
      request = undefined
    })
}

export const nameOfItem = (shortName: string) => allItems.value.get(shortName)?.name ?? shortName

/** 0 while the items aren't loaded. */
export const stackOfItem = (shortName: string) => allItems.value.get(shortName)?.stack ?? 0

export const descriptionOfItem = (shortName: string) => allItems.value.get(shortName)?.description ?? ''
