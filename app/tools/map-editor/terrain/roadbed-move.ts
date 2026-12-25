import type { FilePath, Vec3 } from '../format/world-file'
import { FLOOR, HEIGHT, heightOf, type Rect, shortOf } from '../model/grids'
import type { MapPathItem } from '../model/document'
import { distance, routeKind, widestOf } from '../model/routes'
import { cellsUnder } from './brush'
import { bedHeight, layerOf, markBed, near, paintBed, reachOf, type RoadbedOptions, type Roadland, sideOf, shareOf } from './roadbed'

/** From this share of a bed on there is nothing left of the land that was there. */
const GONE = 0.5

/** Knows the land from before a path was laid on it, for as long as nobody else changes that. */
export class LandMemory {
  /** By path and cell: what the land was, and what the path made of it. */
  private readonly paths = new Map<number, Map<number, [was: number, is: number]>>()

  private of(key: number) {
    let cells = this.paths.get(key)
    if (!cells) this.paths.set(key, (cells = new Map()))
    return cells
  }

  /** What a cell was before. Undefined if that isn't known, or it was sculpted since. */
  recall(key: number, cell: number, is: number) {
    const known = this.paths.get(key)?.get(cell)
    return known && known[1] === is ? known[0] : undefined
  }

  keep(key: number, cell: number, was: number, is: number) {
    if (was === is) this.paths.get(key)?.delete(cell)
    else this.of(key).set(cell, [was, is])
  }

  /** Runs what lays a path, and keeps what that changes. */
  watch(key: number, heights: ArrayLike<number> & { slice(): ArrayLike<number> }, run: () => void) {
    const before = heights.slice()
    run()
    for (let i = 0; i < before.length; i++) if (before[i] !== heights[i]) this.keep(key, i, this.recall(key, i, before[i]) ?? before[i], heights[i])
  }
}

/** Which stretches of a line are no longer the same, by the numbers of the points they end at. */
function changedPart(before: Vec3[], after: Vec3[]) {
  const same = (a: Vec3, b: Vec3) => distance(a, b) < 1e-4
  const most = Math.min(before.length, after.length)
  let head = 0
  while (head < most && same(before[head], after[head])) head++
  let tail = 0
  while (tail < most - head && same(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++
  const part = (count: number) => [Math.max(1, head), Math.min(count - 1, count - tail)] as const
  return head === most && before.length === after.length ? null : { old: part(before.length), now: part(after.length) }
}

/** Fills in what isn't known from what is around it, coarse to fine. */
export function fillGaps(values: Float32Array, known: Uint8Array, width: number, height: number, rounds = 24) {
  const levels = [{ width, height, values, weights: Float32Array.from(known) }]
  for (let at = levels[0]; at.weights.some((x) => !x) && (at.width > 1 || at.height > 1); at = levels.at(-1)!) {
    const next = { width: (at.width + 1) >> 1, height: (at.height + 1) >> 1, values: new Float32Array(0), weights: new Float32Array(0) }
    next.values = new Float32Array(next.width * next.height)
    next.weights = new Float32Array(next.width * next.height)
    for (let z = 0; z < at.height; z++) {
      for (let x = 0; x < at.width; x++) {
        const i = z * at.width + x
        const k = (z >> 1) * next.width + (x >> 1)
        next.values[k] += at.values[i] * at.weights[i]
        next.weights[k] += at.weights[i]
      }
    }
    for (let k = 0; k < next.values.length; k++) {
      if (!next.weights[k]) continue
      next.values[k] /= next.weights[k]
      next.weights[k] = 1
    }
    levels.push(next)
  }
  for (let level = levels.length - 2; level >= 0; level--) {
    const to = levels[level]
    const from = levels[level + 1]
    for (let z = 0; z < to.height; z++) {
      for (let x = 0; x < to.width; x++) {
        const i = z * to.width + x
        if (to.weights[i]) continue
        const px = Math.max(0, x / 2 - 0.25)
        const pz = Math.max(0, z / 2 - 0.25)
        const [x0, z0] = [Math.floor(px), Math.floor(pz)]
        const [x1, z1] = [Math.min(from.width - 1, x0 + 1), Math.min(from.height - 1, z0 + 1)]
        const at = (cx: number, cz: number) => from.values[cz * from.width + cx]
        const [tx, tz] = [px - x0, pz - z0]
        to.values[i] = (at(x0, z0) * (1 - tx) + at(x1, z0) * tx) * (1 - tz) + (at(x0, z1) * (1 - tx) + at(x1, z1) * tx) * tz
      }
    }
  }
  // Smooth over the squares it was put together from.
  const gaps = known.reduce<number[]>((out, x, i) => (x ? out : (out.push(i), out)), [])
  for (let round = 0; round < rounds; round++) {
    for (const i of gaps) {
      const x = i % width
      const z = (i / width) | 0
      values[i] = (values[x ? i - 1 : i] + values[x < width - 1 ? i + 1 : i] + values[z ? i - width : i] + values[z < height - 1 ? i + width : i]) / 4
    }
  }
}

/** For every cell the closest one that is known, or itself. */
export function closestKnown(known: Uint8Array, width: number, height: number) {
  const from = new Int32Array(known.length).fill(-1)
  const far = new Float32Array(known.length).fill(1e9)
  known.forEach((x, i) => {
    if (!x) return
    from[i] = i
    far[i] = 0
  })
  const look = (i: number, x: number, z: number, step: number) => {
    if (x < 0 || z < 0 || x >= width || z >= height) return
    const k = z * width + x
    if (far[k] + step >= far[i]) return
    far[i] = far[k] + step
    from[i] = from[k]
  }
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x
      look(i, x - 1, z, 1)
      look(i, x, z - 1, 1)
      look(i, x - 1, z - 1, 1.41)
      look(i, x + 1, z - 1, 1.41)
    }
  }
  for (let z = height - 1; z >= 0; z--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = z * width + x
      look(i, x + 1, z, 1)
      look(i, x, z + 1, 1)
      look(i, x + 1, z + 1, 1.41)
      look(i, x - 1, z + 1, 1.41)
    }
  }
  return from.map((x, i) => (x < 0 ? i : x))
}

/**
 * After a path was bent: gives back the land where it was, and fits the land to where it is now, up or down.
 * Only next to the points that moved. `others` are the map's other paths, which keep their beds.
 */
export function moveRoadbed(document: Roadland, before: MapPathItem, after: MapPathItem, { shape, ground, topology }: RoadbedOptions, others: Iterable<FilePath>, memory: LandMemory) {
  const changed = changedPart(before.nodes, after.nodes)
  if (!changed || before.nodes.length < 2 || after.nodes.length < 2) return
  const { grids, size } = document
  const points = [...before.nodes.slice(changed.old[0] - 1, changed.old[1] + 1), ...after.nodes.slice(changed.now[0] - 1, changed.now[1] + 1)]
  const [xs, zs] = [points.map((x) => x[0]), points.map((x) => x[2])]
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  const reach = Math.max(reachOf(before), reachOf(after))
  const middle = [(minX + maxX) / 2, (minZ + maxZ) / 2] as const
  const isIn = (part: readonly [number, number], segment: number) => segment >= part[0] && segment <= part[1]
  const isRiver = routeKind(after) === 'river'
  const inWay = [...others].filter((x) => x.width && x.nodes.length > 1 && x.nodes.some((n) => n[0] > minX - reach && n[0] < maxX + reach && n[2] > minZ - reach && n[2] < maxZ + reach))

  /** The part of a grid that changes, and where both lines are in it. */
  const look = (name: 'height' | 'splat') => {
    const square = cellsUnder(grids[name], size, ...middle, Math.max(maxX - minX, maxZ - minZ) / 2 + reach)
    if (!square) return null
    const [wide, tall] = [cellsUnder(grids[name], size, middle[0], middle[1], (maxX - minX) / 2 + reach)!, cellsUnder(grids[name], size, middle[0], middle[1], (maxZ - minZ) / 2 + reach)!]
    const rect: Rect = { x0: wide.x0, x1: wide.x1, z0: tall.z0, z1: tall.z1 }
    const width = rect.x1 - rect.x0 + 1
    const height = rect.z1 - rect.z0 + 1
    const old = near(document, before, name, reach, rect)
    const now = near(document, after, name, reach, rect)
    const isKept = new Uint8Array(width * height)
    for (const path of inWay) {
      const { far, radius } = near(document, path, name, Math.max(path.width, widestOf(path)) + path.outerPadding + 2, rect)
      far.forEach((x, k) => {
        if (x < radius[k] + path.outerPadding + 1) isKept[k] = 1
      })
    }
    const { res } = grids[name]
    return { rect, width, height, old, now, isKept, res, cell: (k: number) => (rect.z0 + ((k / width) | 0)) * res + rect.x0 + (k % width) }
  }

  const reshape = () => {
    const part = shape && look('height')
    if (!part) return
    const { rect, width, height, old, now, isKept, cell } = part
    const { data } = grids.height
    const { water } = grids
    const hasWater = isRiver && water.res === grids.height.res
    const land = new Float32Array(width * height)
    const known = new Uint8Array(land.length).fill(1)
    for (let k = 0; k < land.length; k++) {
      const is = heightOf(data[cell(k)])
      const was = memory.recall(before.key, cell(k), data[cell(k)])
      land[k] = was === undefined ? is : heightOf(was)
      if (was !== undefined) continue
      const share = shareOf(before, old.radius[k], old.far[k])
      if (share <= 0) continue
      if (share > GONE) {
        known[k] = 0
        continue
      }
      // What it was blended with. A river's banks were only blended where they were higher.
      const edge = old.radius[k] + before.outerPadding
      const wanted = old.height[k] + (isRiver ? 0 : before.terrainOffset) + (isRiver ? Math.max(0, old.far[k] - edge) * 0.35 : 0)
      if (!isRiver || is > wanted) land[k] = (is - wanted * share) / (1 - share)
    }
    if (known.includes(1)) fillGaps(land, known, width, height)
    document.touch('height', rect)
    if (hasWater) document.touch('water', rect)
    for (let k = 0; k < land.length; k++) {
      const wasHere = old.far[k] < 1e9 && isIn(changed.old, old.segment[k])
      const isHere = now.far[k] < 1e9 && isIn(changed.now, now.segment[k])
      if ((!wasHere && !isHere) || isKept[k]) continue
      const i = cell(k)
      const share = shareOf(after, now.radius[k], now.far[k])
      if (share > 0 || shareOf(before, old.radius[k], old.far[k]) > 0) {
        const height = share > 0 ? bedHeight(after, land[k], now.height[k], now.far[k], now.radius[k], now.along[k]) : land[k]
        data[i] = shortOf(Math.max(FLOOR, Math.min(FLOOR + HEIGHT, height)))
        memory.keep(after.key, i, shortOf(land[k]), data[i])
      }
      if (!hasWater) continue
      const edge = before.outerPadding + 3
      // Only its own water: a lake or another river next to it stays.
      if (old.far[k] < old.radius[k] + edge && Math.abs(heightOf(water.data[i]) - old.height[k] - before.meshOffset) < 1) water.data[i] = shortOf(0)
      if (now.far[k] < now.radius[k] + edge) water.data[i] = Math.max(water.data[i], shortOf(now.height[k] + after.meshOffset))
    }
    document.touched('height', rect)
    if (hasWater) document.touched('water', rect)
  }

  const repaint = () => {
    const part = (ground || topology) && look('splat')
    if (!part) return
    const { rect, width, height, old, now, isKept, cell, res } = part
    const { splat } = grids
    const paints = ground && layerOf(after) >= 0
    const marks = topology && grids.topology.res === res
    const side = sideOf(before)
    const known = Uint8Array.from(old.far, (far, k) => Number(far > old.radius[k] + before.outerPadding + Math.max(2, side?.[2] ?? 0)))
    const from = closestKnown(known, width, height)
    const bits = grids.topology.data
    const was = marks ? Int32Array.from(known, (_, k) => bits[cell(k)]) : null
    const looked = paints ? Uint8Array.from({ length: known.length * splat.channels }, (_, n) => splat.data[((n / known.length) | 0) * res * res + cell(n % known.length)]) : null
    if (paints) document.touch('splat', rect)
    if (marks) document.touch('topology', rect)
    for (let k = 0; k < known.length; k++) {
      const wasHere = !known[k] && isIn(changed.old, old.segment[k])
      const isHere = now.far[k] < 1e9 && isIn(changed.now, now.segment[k])
      if ((!wasHere && !isHere) || isKept[k]) continue
      const i = cell(k)
      if (!known[k]) {
        if (looked) for (let c = 0; c < splat.channels; c++) splat.data[c * res * res + i] = looked[c * known.length + from[k]]
        if (was) bits[i] = was[from[k]] & ~(before.topology | (side?.[1] ?? 0))
      }
      if (paints) paintBed(splat, after, i, now.far[k], now.radius[k])
      if (marks) markBed(bits, after, i, now.far[k], now.radius[k])
    }
    if (paints) document.touched('splat', rect)
    if (marks) document.touched('topology', rect)
  }

  reshape()
  repaint()
}
