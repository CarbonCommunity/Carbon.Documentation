import type { Vec3 } from '../format/world-file'
import { T } from '../model/layers'
import { distances } from '../terrain/landscape'
import { Noise } from '../terrain/noise'
import type { Ground } from './ground'

type Flat = [x: number, z: number]

export type Way = 'road' | 'trail' | 'rail' | 'power'

/** How each kind gets over land: the steepness that starts to hurt, and what it makes of the places it crosses. */
const WAYS: Record<Way, { grade: number; river: number; monument: number; wander: number }> = {
  road: { grade: 0.09, river: 14, monument: 30, wander: 0.5 },
  trail: { grade: 0.2, river: 20, monument: 30, wander: 0.9 },
  rail: { grade: 0.035, river: 10, monument: 60, wander: 0.25 },
  power: { grade: 0.9, river: 1.5, monument: 25, wander: 0 },
}
/** Cells next to each other, and those a knight's move away, so lines aren't stuck to eight directions. */
const STEPS: Flat[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]

/** Finds ways over the land on a grid of about ten metres. */
export class Travel {
  readonly res: number
  readonly cell: number
  readonly heights: Float32Array
  /** What is there, by its topologies. */
  readonly bits: Int32Array
  readonly toSea: Float32Array
  private readonly wild: Float32Array

  constructor(
    private readonly ground: Ground,
    seed: number
  ) {
    const { size } = ground
    this.res = Math.round(size / 10)
    this.cell = size / this.res
    const count = this.res * this.res
    this.heights = new Float32Array(count)
    this.bits = new Int32Array(count)
    this.wild = new Float32Array(count)
    const noise = new Noise(seed)
    for (let i = 0; i < count; i++) {
      const [x, z] = this.middleOf(i)
      this.wild[i] = noise.layers(x / 160, z / 160, 3) * 0.5 + 0.5
    }
    this.look()
    this.toSea = distances(this.res, this.cell, (i) => !!(this.bits[i] & T.Ocean))
  }

  /** Reads the land again, after something was put on it. */
  look() {
    for (let i = 0; i < this.heights.length; i++) {
      const [x, z] = this.middleOf(i)
      this.heights[i] = this.ground.heightAt(x, z)
      this.bits[i] = this.ground.topologiesNear(x, z, this.cell / 2)
    }
  }

  middleOf(i: number): Flat {
    return [((i % this.res) + 0.5) * this.cell - this.ground.size / 2, (Math.floor(i / this.res) + 0.5) * this.cell - this.ground.size / 2]
  }

  indexAt(x: number, z: number) {
    const at = (v: number) => Math.min(this.res - 1, Math.max(0, Math.floor((v + this.ground.size / 2) / this.cell)))
    return at(z) * this.res + at(x)
  }

  /** The cheapest way from a place to the first one that will do. Null when there is none, or only one that costs too much. */
  find(way: Way, from: Flat, isGoal: (i: number) => boolean, most: number, avoids: (i: number) => number = () => 1): number[] | null {
    const { res, cell, heights, bits, wild } = this
    const { grade, river, monument, wander } = WAYS[way]
    const start = this.indexAt(...from)
    const cost = new Float32Array(heights.length).fill(Infinity)
    const before = new Int32Array(heights.length).fill(-1)
    const queue = new Heap()
    cost[start] = 0
    queue.push(start, 0)
    const price = (i: number) => {
      const b = bits[i]
      if (heights[i] < 0.8 || b & (T.Ocean | T.Lake)) return way === 'power' && heights[i] > -12 ? 4 : Infinity
      let value = 1 + wild[i] * wander
      // Out of a place it starts in, and into the one it leads to.
      if (b & T.Monument) value *= Math.hypot((i % res) - (start % res), Math.floor(i / res) - Math.floor(start / res)) * cell < 40 ? 2 : monument
      if (b & T.Building) value *= 4
      if (b & T.River) value *= river
      else if (b & T.Riverside) value *= 1.6
      if (b & T.Cliff && way !== 'power') value *= 5
      if (b & T.Rail && way !== 'power') value *= way === 'rail' ? 1 : 5
      else if (b & T.Railside && way !== 'power' && way !== 'rail') value *= 3
      if (b & T.Riverside && way === 'rail') value *= 2
      if (b & (T.Beach | T.Swamp)) value *= 2
      return value * avoids(i)
    }
    for (let at = queue.pop(); at >= 0; at = queue.pop()) {
      if (at !== start && isGoal(at)) {
        const line = [at]
        while (before[line.at(-1)!] >= 0) line.push(before[line.at(-1)!])
        return line.reverse()
      }
      if (queue.taken > cost[at] + 1e-3) continue
      if (cost[at] > most) return null
      const x = at % res
      const z = (at - x) / res
      for (const [dx, dz] of STEPS) {
        const nx = x + dx
        const nz = z + dz
        if (nx < 1 || nz < 1 || nx >= res - 1 || nz >= res - 1) continue
        const next = nz * res + nx
        const there = isGoal(next) ? 1 : price(next)
        if (there === Infinity) continue
        const far = Math.hypot(dx, dz) * cell
        const steep = Math.abs(heights[next] - heights[at]) / far / grade
        const total = cost[at] + far * there * (1 + steep * steep)
        if (total < cost[next]) {
          cost[next] = total
          before[next] = at
          queue.push(next, total)
        }
      }
    }
    return null
  }

  /** For every piece of land, where water that falls there runs on. Follows valleys, and cuts through what is in the way when it must. */
  drains() {
    const { res, cell, heights, bits, wild } = this
    const cost = new Float32Array(heights.length).fill(Infinity)
    const next = new Int32Array(heights.length).fill(-1)
    const queue = new Heap()
    for (let i = 0; i < heights.length; i++) {
      if (!(bits[i] & T.Ocean) || heights[i] < -4) continue
      cost[i] = 0
      queue.push(i, 0)
    }
    for (let at = queue.pop(); at >= 0; at = queue.pop()) {
      if (queue.taken > cost[at] + 1e-3) continue
      const x = at % res
      const z = (at - x) / res
      for (const [dx, dz] of STEPS) {
        const nx = x + dx
        const nz = z + dz
        if (nx < 1 || nz < 1 || nx >= res - 1 || nz >= res - 1) continue
        const from = nz * res + nx
        if (bits[from] & (T.Ocean | T.Lake | T.Monument)) continue
        const far = Math.hypot(dx, dz) * cell
        const drop = (heights[from] - heights[at]) / far
        const total = cost[at] + far * (0.4 + wild[from] * 1.4 + (drop < 0 ? -drop * 60 : drop > 0.35 ? (drop - 0.35) * 12 : 0))
        if (total < cost[from]) {
          cost[from] = total
          next[from] = at
          queue.push(from, total)
        }
      }
    }
    return next
  }

  /** Leaves out where a way runs somewhere and comes back to nearly the same place. */
  shorten(cells: number[], near: number, least: number) {
    const { res } = this
    const isLoop = cells[0] === cells.at(-1)
    const out = [cells[0]]
    for (let i = 0; i < cells.length - 1; ) {
      let next = i + 1
      const [x, z] = [cells[i] % res, Math.floor(cells[i] / res)]
      const last = Math.min(cells.length - 1, i + Math.floor(cells.length * (isLoop ? 0.45 : 1)))
      for (let k = last; k > i + least; k--) {
        if (Math.hypot((cells[k] % res) - x, Math.floor(cells[k] / res) - z) > near) continue
        next = k
        break
      }
      out.push(cells[(i = next)])
    }
    return out
  }

  /** The middles of some cells as an even line that doesn't show the grid it came from. */
  line(cells: number[], from?: Flat, to?: Flat, passes = 6): Vec3[] {
    let points = cells.map((i) => this.middleOf(i))
    // The ends are somewhere in their cells: the next ones can lie behind them.
    if (from) points = [from, ...points.slice(2)]
    if (to) points = [...points.slice(0, Math.max(1, points.length - 2)), to]
    const isLoop = cells.length > 3 && cells[0] === cells.at(-1)
    // In even steps first, or the smoothing would pull more where the cells are far apart.
    points = evenFlat(points, 10)
    if (isLoop) points[points.length - 1] = points[0]
    for (let pass = 0; pass < passes; pass++) {
      const last = points.length - 1
      points = points.map(([x, z], i) => {
        if (!isLoop && (i === 0 || i === last)) return [x, z]
        const a = points[i === 0 ? last - 1 : i - 1]
        const b = points[i === last ? 1 : i + 1]
        return [(a[0] + x * 2 + b[0]) / 4, (a[1] + z * 2 + b[1]) / 4]
      })
    }
    return points.map(([x, z]) => [x, 0, z])
  }
}

export function evenFlat(points: Flat[], gap: number): Flat[] {
  const along = [0]
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const total = along.at(-1)!
  const steps = Math.max(1, Math.round(total / gap))
  const out: Flat[] = []
  let i = 1
  for (let k = 0; k <= steps; k++) {
    const want = (total * k) / steps
    while (i < points.length - 1 && along[i] < want) i++
    const [a, b] = [points[i - 1], points[i] ?? points[i - 1]]
    const t = (want - along[i - 1]) / ((along[i] ?? 0) - along[i - 1] || 1)
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

/** Gives back the lowest first. */
class Heap {
  private keys = new Float64Array(1024)
  private values = new Int32Array(1024)
  private count = 0
  /** What the last one that came out cost. */
  taken = 0

  push(value: number, key: number) {
    if (this.count === this.keys.length) {
      const keys = new Float64Array(this.count * 2)
      const values = new Int32Array(this.count * 2)
      keys.set(this.keys)
      values.set(this.values)
      this.keys = keys
      this.values = values
    }
    let i = this.count++
    while (i > 0) {
      const up = (i - 1) >> 1
      if (this.keys[up] <= key) break
      this.keys[i] = this.keys[up]
      this.values[i] = this.values[up]
      i = up
    }
    this.keys[i] = key
    this.values[i] = value
  }

  pop() {
    if (!this.count) return -1
    const first = this.values[0]
    this.taken = this.keys[0]
    const key = this.keys[--this.count]
    const value = this.values[this.count]
    let i = 0
    for (;;) {
      let down = i * 2 + 1
      if (down >= this.count) break
      if (down + 1 < this.count && this.keys[down + 1] < this.keys[down]) down++
      if (this.keys[down] >= key) break
      this.keys[i] = this.keys[down]
      this.values[i] = this.values[down]
      i = down
    }
    this.keys[i] = key
    this.values[i] = value
    return first
  }
}
