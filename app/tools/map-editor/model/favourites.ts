import { shallowRef } from 'vue'

/** Prefabs somebody marked, and those used last. Kept in the browser, for every map. */
const read = (key: string): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const write = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    // Private windows may not keep anything.
  }
}

const FAVOURITES = 'map-editor-favourites'
const RECENT = 'map-editor-recent'
const MOST_RECENT = 40

export const favourites = shallowRef(read(FAVOURITES))
export const recent = shallowRef(read(RECENT))

export function toggleFavourite(path: string) {
  favourites.value = favourites.value.includes(path) ? favourites.value.filter((x) => x !== path) : [...favourites.value, path]
  write(FAVOURITES, favourites.value)
}

export function noteUsed(path: string) {
  if (!path || recent.value[0] === path) return
  recent.value = [path, ...recent.value.filter((x) => x !== path)].slice(0, MOST_RECENT)
  write(RECENT, recent.value)
}
