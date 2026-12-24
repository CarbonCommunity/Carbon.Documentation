import { type Component } from 'vue'
import { Box, Boxes, Building2, Flag, Landmark, Lamp, Mountain, PackageOpen, TreePine, Zap } from '@lucide/vue'

export interface Kind {
  name: string
  icon: Component
  category: string
  has: (path: string) => boolean
}

/** What a prefab is for, by where the game keeps it. */
export const KINDS: Kind[] = [
  { name: 'Everything', icon: Boxes, category: 'Decor', has: () => true },
  { name: 'Monuments', icon: Landmark, category: 'Monument', has: (x) => /\/autospawn\/monument\//.test(x) },
  { name: 'Buildings', icon: Building2, category: 'Decor', has: (x) => /\/(building|structures?|compound|bunker|modding\/.*(building|wall|floor))/.test(x) },
  { name: 'Rocks and cliffs', icon: Mountain, category: 'Decor', has: (x) => /(rock|cliff|boulder|formation)/.test(x) },
  { name: 'Trees and plants', icon: TreePine, category: 'Decor', has: (x) => /(\/trees?\/|\/plants?\/|bush|\/resource\/.*(tree|log)|v3_[a-z]+_(forest|field|beach))/.test(x) },
  { name: 'Deployables', icon: Lamp, category: 'Decor', has: (x) => /\.deployed\.prefab$|\/deployable\//.test(x) },
  { name: 'Electricity', icon: Zap, category: 'Decor', has: (x) => /\/(playerioents|io)\/|electric/.test(x) },
  { name: 'Loot and spawns', icon: PackageOpen, category: 'Decor', has: (x) => /(crate|barrel|loot|spawner|spawn_group)/.test(x) },
  { name: 'Volumes and markers', icon: Flag, category: 'Decor', has: (x) => /volumes_and_triggers|monument_marker|prevent_building|safezone/.test(x) },
]
/** What none of them fits. */
export const OTHER: Kind = { name: 'Other things', icon: Box, category: 'Decor', has: () => true }

const NAMED = KINDS.slice(1)
const known = new Map<string, Kind>()

/** The first one that fits says what it is mostly. */
export function kindOf(path: string) {
  let kind = known.get(path)
  if (!kind) known.set(path, (kind = NAMED.find((x) => x.has(path)) ?? OTHER))
  return kind
}

const KEPT = 'map-editor-prefab-kind'

/** The kind that was looked at last. At first it is what players put down: everybody knows those. */
export function keptKind() {
  let name: string | null = null
  try {
    name = localStorage.getItem(KEPT)
  } catch {
    // Private windows may not keep anything.
  }
  return Math.max(0, KINDS.findIndex((x) => x.name === (name ?? 'Deployables')))
}

export function keepKind(index: number) {
  try {
    localStorage.setItem(KEPT, KINDS[index].name)
  } catch {
    // Then it starts with the same one next time.
  }
}

/** What never belongs on a map. */
const USELESS = /^assets\/(content\/ui|bundled\/prefabs\/ui|bundled\/prefabs\/fx|content\/effects|prefabs\/(clothing|weapons?|player|misc\/.*viewmodel))|\.(viewmodel|worldmodel|item|guide|skinnable|gib)s?\.prefab$|_gibs?\.prefab$|\/fx\/|\/effects\//
export const isUseful = (path: string) => !USELESS.test(path)

/** How the map file calls what a prefab is. */
export const categoryOf = (path: string) => (KINDS[1].has(path) ? 'Monument' : /monument_marker/.test(path) ? 'New place' : 'Decor')
