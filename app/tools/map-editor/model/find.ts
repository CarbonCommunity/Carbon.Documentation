import type { Box3 } from 'three'
import type { MapDocument } from './document'
import type { MapObject } from './objects'
import type { Prefabs } from './prefabs'

export type FilterId = 'all' | 'selected' | 'hidden' | 'locked' | 'near' | 'sea' | 'air' | 'buried' | 'double' | 'unknown'

export const FILTERS: { id: FilterId; name: string }[] = [
  { id: 'all', name: 'Everything' },
  { id: 'selected', name: 'Selected' },
  { id: 'hidden', name: 'Hidden' },
  { id: 'locked', name: 'Locked' },
  { id: 'near', name: 'Near the camera' },
  { id: 'sea', name: 'Under water' },
  { id: 'air', name: 'Not touching the ground' },
  { id: 'buried', name: 'Under the ground' },
  { id: 'double', name: 'Twice in one place' },
  { id: 'unknown', name: 'Not in your Rust files' },
]

/** Room under something, or over it, that isn't on purpose anymore (m). */
const LOOSE = 1

/** The objects a filter is about. `selected` and the likes come from the editor. */
export function find(id: FilterId, document: MapDocument, prefabs: Prefabs, boundsOf: (object: MapObject) => Box3 | null): MapObject[] {
  const all = [...document.objects.values()]
  const ground = ({ position: [x, , z] }: MapObject) => document.heightAt(x, z)
  const isPlace = (x: MapObject) => x.category === 'Monument' || /volumes_and_triggers|monument_marker/.test(prefabs.pathOf(x.prefab) ?? '')
  if (id === 'sea') return all.filter((x) => !isPlace(x) && x.position[1] < 0 && ground(x) < 0)
  if (id === 'air') return all.filter((x) => !isPlace(x) && (boundsOf(x)?.min.y ?? x.position[1]) > Math.max(ground(x), 0) + LOOSE)
  if (id === 'buried') return all.filter((x) => !isPlace(x) && (boundsOf(x)?.max.y ?? x.position[1] + 2) < ground(x) - LOOSE)
  if (id === 'unknown') return prefabs.isKnown.value ? all.filter((x) => !prefabs.pathOf(x.prefab)) : []
  if (id === 'double') {
    const seen = new Set<string>()
    return all.filter((x) => {
      const place = `${x.prefab}|${[...x.position, ...x.rotation].map((v) => Math.round(v * 20)).join()}`
      if (seen.has(place)) return true
      seen.add(place)
      return false
    })
  }
  return all
}
