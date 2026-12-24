import { computed, shallowRef } from 'vue'
import { search } from '../../asset-explorer/search'
import type { AssetClient } from '../../rust-files/client'
import { prefabId } from '../../server/protocol'
import type { Vec3 } from '../format/world-file'
import type { MapObject } from './objects'

const FULL: Vec3 = [1, 1, 1]
const isScaled = ({ scale }: Pick<MapObject, 'scale'>) => scale.some((x) => Math.abs(x - 1) > 1e-3)

/** Maps only have the number of each prefab. Their paths are known once the game's files are open. */
export class Prefabs {
  readonly paths = shallowRef<string[]>([])
  private byId = new Map<number, string>()
  /** What the game shows at full size unless Carbon tells players otherwise: doors, crates and all else the server spawns. */
  private readonly fixed = shallowRef<ReadonlySet<number>>(new Set())
  private asked = new Set<number>()
  readonly isKnown = computed(() => this.paths.value.length > 0)

  /** Working out all numbers takes a moment, so it stops for the page now and then. */
  async setPaths(paths: string[]) {
    const byId = new Map<number, string>()
    let until = performance.now() + 8
    for (const path of paths) {
      byId.set(prefabId(path), path)
      if (performance.now() > until) {
        await new Promise((resolve) => setTimeout(resolve))
        until = performance.now() + 8
      }
    }
    this.byId = byId
    this.fixed.value = new Set()
    this.asked = new Set()
    this.paths.value = paths
  }

  clear() {
    this.byId = new Map()
    this.fixed.value = new Set()
    this.asked = new Set()
    this.paths.value = []
  }

  pathOf(id: number) {
    return this.byId.get(id)
  }

  /** Finds out which of these the server spawns, so that their scale only counts when someone chose it. Gives the keys of those with one. */
  async learnSizes(client: AssetClient, objects: Iterable<MapObject>, isAll = false) {
    const all = [...objects].filter((x) => isAll || isScaled(x))
    const { byId } = this
    const paths = [...new Set(all.map((x) => x.prefab))].flatMap((id) => {
      const path = this.asked.has(id) ? undefined : byId.get(id)
      if (path) this.asked.add(id)
      return path ? [path] : []
    })
    const found = new Set<number>()
    // In parts, as the worker has more to do.
    for (let i = 0; i < paths.length; i += 40) {
      for (const path of await client.fixedSize(paths.slice(i, i + 40)).catch(() => [])) {
        found.add(prefabId(path))
      }
    }
    if (found.size) this.fixed.value = new Set([...this.fixed.value, ...found])
    return all.filter((x) => found.has(x.prefab) && isScaled(x)).map((x) => x.key)
  }

  isFixed(id: number) {
    return this.fixed.value.has(id)
  }

  /** The object the way the game shows it. */
  shown<T extends Pick<MapObject, 'prefab' | 'scale' | 'isScaled'>>(object: T): T {
    return !object.isScaled && this.fixed.value.has(object.prefab) ? { ...object, scale: FULL } : object
  }

  nameOf(id: number) {
    const path = this.byId.get(id)
    return path ? shortName(path) : `Prefab ${id}`
  }
}

export const shortName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '')

/** What the game calls the things players put down, by path. */
export const itemNames = shallowRef<Readonly<Record<string, string>>>({})

/** A prefab's name as words, for people: the one of its item in the game, or that of its file. */
export function readableName(path: string) {
  const known = itemNames.value[path]
  if (known) return known
  const words = shortName(path).replace(/\.(deployed|entity|static)$/, '').replace(/[._-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Finds prefabs by their path, and by what the game calls them. */
export function searchNamed(paths: string[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return paths
  const named = paths.filter((x) => {
    const name = itemNames.value[x]?.toLowerCase()
    return name && words.every((word) => name.includes(word))
  })
  return [...new Set([...named, ...search(paths, query)])]
}
