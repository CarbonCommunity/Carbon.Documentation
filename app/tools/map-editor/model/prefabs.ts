import { computed, shallowRef } from 'vue'
import { prefabId } from '../../server/protocol'

/** Maps only have the number of each prefab. Their paths are known once the game's files are open. */
export class Prefabs {
  readonly paths = shallowRef<string[]>([])
  private byId = new Map<number, string>()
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
    this.paths.value = paths
  }

  clear() {
    this.byId = new Map()
    this.paths.value = []
  }

  pathOf(id: number) {
    return this.byId.get(id)
  }

  nameOf(id: number) {
    const path = this.byId.get(id)
    return path ? shortName(path) : `Prefab ${id}`
  }
}

export const shortName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '')

/** A prefab's name as words, for people. */
export function readableName(path: string) {
  const words = shortName(path).replace(/\.(deployed|entity|static)$/, '').replace(/[._-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
