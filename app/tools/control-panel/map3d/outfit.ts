import { reactive, watch } from 'vue'
import type { Garment } from '../../rust-files/figure'

/** The same as in the game: seven pieces, and something on the back. */
export const SLOTS = 7
const KEY = 'carbon-map-player'
const START = ['hoodie', 'pants', 'shoes.boots']

function load() {
  const start = { worn: START, isKept: true }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (Array.isArray(saved?.worn) && saved.worn.every((x: unknown) => typeof x === 'string')) start.worn = saved.worn.slice(0, SLOTS + 1)
    if (typeof saved?.isKept === 'boolean') start.isKept = saved.isKept
  } catch {
    // Unreadable or blocked storage counts as nothing saved.
  }
  return start
}

/** What the player on every map wears, and whether they stay there after walking. */
export const outfit = reactive(load())

watch(outfit, () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(outfit))
  } catch {
    // It then lasts until the page closes.
  }
})

/** Whether two pieces are in each other's way. Those that don't say what they cover are when they go in the same place. */
function clash(a: Garment, b: Garment) {
  if ((a.over & b.over) !== 0 || (a.under & b.under) !== 0 || (a.isBackpack && b.isBackpack)) return true
  return !(a.over | a.under) && !(b.over | b.under) && a.place === b.place
}

/** Puts something on, in place of what doesn't go with it, or takes it off. False when there is no room left. */
export function toggleGarment(garment: Garment, all: Map<string, Garment>) {
  if (outfit.worn.includes(garment.shortName)) {
    outfit.worn = outfit.worn.filter((x) => x !== garment.shortName)
    return true
  }
  const left = outfit.worn.filter((x) => !all.has(x) || !clash(all.get(x)!, garment))
  if (!garment.isBackpack && left.filter((x) => !all.get(x)?.isBackpack).length >= SLOTS) return false
  outfit.worn = [...left, garment.shortName]
  return true
}
