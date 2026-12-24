import * as THREE from 'three'
import type { PrefabSet } from '../world/map-data'
import type { MapScene } from './map-scene'
import type { PropLoader } from './prop-loader'
import type { Placement } from './prop-renderer'

/** Finds what a server placed on its map by prefab, and takes single ones out of the picture. */
export class PlacedPrefabs {
  /** Keys count through all sets, one after the other. */
  private readonly sets: { set: PrefabSet; from: number }[] = []
  private readonly byPath = new Map<string, number[]>()
  private count = 0
  private lifted = new Set<number>()

  constructor(
    private readonly scene: MapScene,
    private readonly loader: PropLoader
  ) {}

  /** Call every frame: servers send it in parts. Gives the keys of what is new. */
  update() {
    const added: number[] = []
    while (this.sets.length < this.scene.placed.length) {
      const set = this.scene.placed[this.sets.length]
      const from = this.count
      this.sets.push({ set, from })
      this.count += set.count
      for (let i = 0; i < set.count; i++) {
        const path = set.paths[set.pathIndex[i]]
        if (!path) continue
        const keys = this.byPath.get(path)
        if (keys) keys.push(from + i)
        else this.byPath.set(path, [from + i])
        added.push(from + i)
      }
    }
    return added
  }

  get paths() {
    return this.byPath.keys()
  }

  keysOf(path: string): readonly number[] {
    return this.byPath.get(path) ?? []
  }

  private find(key: number) {
    const { set, from } = this.sets.findLast((x) => x.from <= key)!
    return { set, i: key - from }
  }

  pathOf(key: number) {
    const { set, i } = this.find(key)
    return set.paths[set.pathIndex[i]]
  }

  positionOf(key: number): [number, number, number] {
    const { set, i } = this.find(key)
    return [set.positions[i * 3], set.positions[i * 3 + 1], set.positions[i * 3 + 2]]
  }

  matrixOf(key: number) {
    const { set, i } = this.find(key)
    return new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(set.positions, i * 3),
      new THREE.Quaternion().fromArray(set.rotations, i * 4),
      new THREE.Vector3().fromArray(set.scales, i * 3)
    )
  }

  private cellOf(key: number) {
    const [x, , z] = this.positionOf(key)
    return this.loader.cellOf(x, z)
  }

  /** Takes these out of the picture while something else draws them, and puts all others back. Resolves once that shows. */
  async lift(wanted: Iterable<number>) {
    // The map went away meanwhile, or another one came.
    if (this.scene.loader !== this.loader) return
    const before = this.lifted
    const now = (this.lifted = new Set(wanted))
    const changed = new Map<string, Set<number>>()
    for (const key of new Set([...before, ...now])) {
      if (before.has(key) === now.has(key)) continue
      const path = this.pathOf(key)
      const cells = changed.get(path)
      if (cells) cells.add(this.cellOf(key))
      else changed.set(path, new Set([this.cellOf(key)]))
    }
    await Promise.all(
      [...changed].map(([path, cells]) => {
        const all = new Map<number, Placement[]>([...cells].map((cell) => [cell, []]))
        for (const key of this.keysOf(path)) {
          const list = now.has(key) ? undefined : all.get(this.cellOf(key))
          if (!list) continue
          const [x, , z] = this.positionOf(key)
          list.push({ matrix: this.matrixOf(key).toArray(new Float32Array(16)), biome: this.scene.field!.dominantBiome(x, z) })
        }
        return this.loader.setPlacements(path, all)
      })
    )
  }
}
