import { Matrix4, Quaternion, Vector3 } from 'three'
import { GUARD, nameOf, pick, PLACE, type SpawnTable } from '../render/spawn-layer'
import { randomFrom } from '../terrain/noise'

export interface SpawnedPart {
  path: string
  /** Column-major 4x4, relative to the prefab it comes up in. */
  matrix: number[]
}

/** Trees, bushes and ores. Which ones come up goes by the biome, and most of the time it's none. */
const PLANT = /\/autospawn\/resource\//

/** Two of the same this close are the same thing (m). */
const SAME = 0.3

/**
 * What a server puts into a prefab by itself, such as doors, recyclers and crates. Of what comes up at random it's one
 * way it could be. Plants and ores aren't in it, nor guards, as they'd only be there once. `known` is what the prefab has already.
 */
export async function spawnedIn(path: string, known: SpawnedPart[]): Promise<SpawnedPart[]> {
  const { prefabs, places } = await import('../spawn-places.json').then((x) => x.default as SpawnTable)
  const out: SpawnedPart[] = []
  const random = randomFrom(7)
  for (const { of, most, at } of places[path.toLowerCase()] ?? []) {
    const free = Array.from({ length: at.length / PLACE }, (_, i) => i * PLACE)
    for (let left = Math.min(most, free.length); left > 0; left--) {
      const [i] = free.splice(left >= free.length ? 0 : Math.floor(random() * free.length), 1)
      const kind = prefabs[pick(of, random())]
      if (GUARD.test(nameOf(kind)) || PLANT.test(kind)) continue
      const matrix = new Matrix4().compose(new Vector3(at[i], at[i + 1], at[i + 2]), new Quaternion(at[i + 3], at[i + 4], at[i + 5], at[i + 6]).normalize(), new Vector3(1, 1, 1)).toArray()
      const isThere = [...known, ...out].some((x) => x.path === kind && Math.hypot(x.matrix[12] - at[i], x.matrix[13] - at[i + 1], x.matrix[14] - at[i + 2]) < SAME)
      if (!isThere) out.push({ path: kind, matrix })
    }
  }
  return out
}
