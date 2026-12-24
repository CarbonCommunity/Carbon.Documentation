import type * as THREE from 'three'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'

/** This much goes to the graphics card in one frame (bytes), or a whole monument would hold up the picture. */
const FRAME_BYTES = 6e6

interface Part {
  held: HeldShape
  /** Which of the objects its copies stand for. */
  indices: number[]
}

/** Many objects that are on their way somewhere, each kind of them drawn in one go. */
export class Crowd {
  private constructor(private readonly parts: Part[]) {}

  /** Objects without anything to draw are left out. `hold` reads a prefab, for this many copies, the first of which is this object. */
  static async of(paths: (string | undefined)[], hold: (path: string, count: number, first: number) => Promise<HeldShape | null>) {
    const byPath = new Map<string, number[]>()
    paths.forEach((path, i) => {
      if (!path) return
      const list = byPath.get(path)
      if (list) list.push(i)
      else byPath.set(path, [i])
    })
    const parts = await Promise.all([...byPath].map(async ([path, indices]) => ({ held: await hold(path, indices.length, indices[0]).catch(() => null), indices })))
    return new Crowd(parts.filter((x): x is Part => !!x.held))
  }

  /** The objects it draws. */
  get indices() {
    return this.parts.flatMap((x) => x.indices)
  }

  /** What it draws with one object, and the parts of that which cast a shadow. Null for several. */
  get only() {
    return this.parts.length === 1 && this.parts[0].indices.length === 1 ? this.parts[0].held : null
  }

  /** Resolves once all of it is drawn. */
  async add(to: THREE.Object3D) {
    const waiting: THREE.Mesh[] = []
    for (const { held } of this.parts) {
      held.object.traverse((x) => {
        const mesh = x as THREE.Mesh
        if (!mesh.isMesh || !mesh.visible) return
        mesh.visible = false
        waiting.push(mesh)
      })
      to.add(held.object)
    }
    let bytes = 0
    for (const mesh of waiting) {
      mesh.visible = true
      for (const { array } of Object.values(mesh.geometry.attributes) as THREE.BufferAttribute[]) bytes += array.byteLength
      if (bytes < FRAME_BYTES) continue
      bytes = 0
      await new Promise(requestAnimationFrame)
      if (this.isReleased) return
    }
  }

  private isReleased = false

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
    this.isReleased = true
    for (const { held } of this.parts) held.release()
  }
}
