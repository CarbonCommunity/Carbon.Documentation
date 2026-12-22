import { shallowRef } from 'vue'

const ITEMS_URL = 'https://api.carbonmod.gg/meta/rust/items.json'

export const itemList = shallowRef<{ shortName: string; name: string }[]>([])
let request: Promise<void> | undefined

/** Every item in Rust, for suggestions. Over a megabyte, so only when someone starts to give one. */
export function loadItems() {
  request ??= fetch(ITEMS_URL)
    .then((response) => response.json() as Promise<{ ShortName: string; DisplayName: string; Hidden: boolean }[]>)
    .then((items) => {
      itemList.value = items
        .filter((x) => !x.Hidden)
        .map((x) => ({ shortName: x.ShortName, name: x.DisplayName }))
        .sort((a, b) => a.name.localeCompare(b.name))
    })
    .catch(() => {
      // Typing the short name works without the list.
      request = undefined
    })
}

export const nameOfItem = (shortName: string) => itemList.value.find((x) => x.shortName === shortName)?.name ?? shortName
