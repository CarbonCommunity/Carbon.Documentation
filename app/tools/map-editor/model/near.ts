import type { MapDocument } from './document'
import type { MapObject } from './objects'

const CELL = 48
const cellAt = (v: number) => Math.floor(v / CELL) + 2048

/** Finds what is close to a place without going through the whole map. */
export class Near {
  private readonly cells = new Map<number, Set<number>>()
  private readonly homes = new Map<number, number>()

  constructor(private readonly document: MapDocument) {
    for (const object of document.objects.values()) this.put(object)
  }

  change(items: { key: number; after: unknown }[]) {
    for (const { key, after } of items) {
      const home = this.homes.get(key)
      if (home !== undefined) {
        this.cells.get(home)!.delete(key)
        this.homes.delete(key)
      }
      if (after) this.put(after as MapObject)
    }
  }

  private put({ key, position }: MapObject) {
    const cell = cellAt(position[0]) * 4096 + cellAt(position[2])
    const keys = this.cells.get(cell)
    if (keys) keys.add(key)
    else this.cells.set(cell, new Set([key]))
    this.homes.set(key, cell)
  }

  /** Everything whose middle is at most this far away, seen from above. */
  around(x: number, z: number, radius: number): MapObject[] {
    const out: MapObject[] = []
    const { objects } = this.document
    for (let cx = cellAt(x - radius); cx <= cellAt(x + radius); cx++) {
      for (let cz = cellAt(z - radius); cz <= cellAt(z + radius); cz++) {
        for (const key of this.cells.get(cx * 4096 + cz) ?? []) {
          const object = objects.get(key)
          if (object && Math.hypot(object.position[0] - x, object.position[2] - z) <= radius) out.push(object)
        }
      }
    }
    return out
  }
}
