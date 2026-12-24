import type { FileObjects, Vec3 } from '../format/world-file'
import type { OldLink } from './rustedit-data'

/** Something placed on the map. Never changed in place: an edit puts a new one with the same key in. */
export interface MapObject {
  key: number
  /** The number the game has for its prefab. */
  prefab: number
  category: string
  position: Vec3
  /** Degrees, turned around z, then x, then y. */
  rotation: Vec3
  scale: Vec3
  /** Someone chose this scale. Without it, what the server spawns is shown at full size, whatever the map says. */
  isScaled?: boolean
  /** Objects with the same group are selected together. */
  group?: number
  /** What RustEdit has wires or settings for. */
  old?: OldLink
}

export function objectsOf(file: FileObjects, nextKey: () => number): MapObject[] {
  const { count, ids, places, category, categories } = file
  const out = new Array<MapObject>(count)
  for (let i = 0; i < count; i++) {
    const at = i * 9
    out[i] = {
      key: nextKey(),
      prefab: ids[i],
      category: categories[category[i]],
      position: [places[at], places[at + 1], places[at + 2]],
      rotation: [places[at + 3], places[at + 4], places[at + 5]],
      scale: [places[at + 6], places[at + 7], places[at + 8]],
    }
  }
  return out
}

export function fileObjectsOf(objects: MapObject[]): FileObjects {
  const count = objects.length
  const file: FileObjects = { count, ids: new Uint32Array(count), places: new Float32Array(count * 9), category: new Uint16Array(count), categories: [] }
  const known = new Map<string, number>()
  objects.forEach((object, i) => {
    let index = known.get(object.category)
    if (index === undefined) {
      index = file.categories.push(object.category) - 1
      known.set(object.category, index)
    }
    file.ids[i] = object.prefab
    file.category[i] = index
    file.places.set(object.position, i * 9)
    file.places.set(object.rotation, i * 9 + 3)
    file.places.set(object.scale, i * 9 + 6)
  })
  return file
}
