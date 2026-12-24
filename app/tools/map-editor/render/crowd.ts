import type * as THREE from 'three'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'

interface Part {
  held: HeldShape
  /** Which of the objects its copies stand for. */
  indices: number[]
}

/** Many objects that are on their way somewhere, each kind of them drawn in one go. */
export class Crowd {
  private constructor(private readonly parts: Part[]) {}

  /** Objects without anything to draw are left out. `hold` reads a prefab, for this many copies. */
  static async of(paths: (string | undefined)[], hold: (path: string, count: number) => Promise<HeldShape | null>) {
    const byPath = new Map<string, number[]>()
    paths.forEach((path, i) => {
      if (!path) return
      const list = byPath.get(path)
      if (list) list.push(i)
      else byPath.set(path, [i])
    })
    const parts = await Promise.all([...byPath].map(async ([path, indices]) => ({ held: await hold(path, indices.length).catch(() => null), indices })))
    return new Crowd(parts.filter((x): x is Part => !!x.held))
  }

  /** The objects it draws. */
  get indices() {
    return this.parts.flatMap((x) => x.indices)
  }

  add(to: THREE.Object3D) {
    for (const { held } of this.parts) to.add(held.object)
  }

  place(matrices: THREE.Matrix4[]) {
    for (const { held, indices } of this.parts) {
      if (indices.length > 1) indices.forEach((index, i) => held.place(i, matrices[index]))
      else {
        held.object.matrix.copy(matrices[indices[0]])
        held.object.matrixWorldNeedsUpdate = true
      }
    }
  }

  release() {
    for (const { held } of this.parts) held.release()
  }
}
