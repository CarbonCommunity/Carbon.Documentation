import type { MapDocument } from '../model/document'
import { type Grid, heightOf, shortOf, wholeOf } from '../model/grids'
import { WATERS } from './coast'
import { bandsOf, type Brush, type FineLand, type Footprint, layDown, type Limits } from './brush'

export type PaintLayer = 'splat' | 'biome' | 'topology' | 'alpha' | 'water'

export interface Paint {
  layer: PaintLayer
  /** The ground or biome, or for topologies all bits to set or take away. */
  value: number
  /** Takes it away instead. */
  isErasing: boolean
  /** Height of the water's surface. */
  level: number
  /** Water only goes where the topology has some. */
  fits?: boolean
}

const parts = new Float32Array(8)

/** Changes in whole steps that come out right on average: a brush that is weak in a place mustn't get there as fast as a strong one. */
const dice = Int32Array.of(1)
export function roll() {
  dice[0] = Math.imul(dice[0], 1664525) + 1013904223
  return (dice[0] >>> 8) / 16777216
}

/** Brings the layers of a cell closer to how much there should be of each (`to`, from `at`). Leaves it once it's as good as there. */
export function mixTo(data: Uint8Array, i: number, cells: number, channels: number, to: Float32Array, at: number, amount: number) {
  let chance = roll()
  let sum = 0
  let most = 0
  let mostOf = -1
  let far = 0
  for (let c = 0, k = i; c < channels; c++, k += cells) {
    const now = data[k]
    const by = to[at + c] - now
    if (by > far) far = by
    else if (-by > far) far = -by
    const value = (now + by * amount + chance) | 0
    // Another number for each layer, without rolling again.
    chance += 0.618034
    if (chance >= 1) chance--
    parts[c] = value
    sum += value
    if (value > mostOf) {
      mostOf = value
      most = c
    }
  }
  if (far < 1.5) return
  parts[most] += 255 - sum
  for (let c = 0, k = i; c < channels; c++, k += cells) data[k] = parts[c]
}

/** Rounds what is in `parts`, so together they make 255 again. */
export function settle(data: Uint8Array, i: number, cells: number, channels: number) {
  let sum = 0
  let most = 0
  for (let c = 0; c < channels; c++) {
    const value = (parts[c] = Math.round(parts[c]))
    sum += value
    if (value > parts[most]) most = c
  }
  parts[most] += 255 - sum
  for (let c = 0; c < channels; c++) data[c * cells + i] = parts[c]
}

export { parts as mixed }

/** More of one layer and less of the others: together they always make 255. */
function mix(data: Uint8Array, i: number, cells: number, channels: number, channel: number, amount: number, isErasing: boolean) {
  const mine = data[channel * cells + i]
  if (mine === (isErasing ? 0 : 255)) return
  const step = Math.floor(255 * amount + roll())
  if (step === 0) return
  let others = 0
  for (let c = 0; c < channels; c++) {
    parts[c] = data[c * cells + i]
    if (c !== channel) others += parts[c]
  }
  // The last layer that is left can't go: there would be no ground.
  const next = isErasing ? (others > 0 ? Math.max(0, mine - step) : 255) : Math.min(255, mine + step)
  const scale = others > 0 ? (255 - next) / others : 0
  for (let c = 0; c < channels; c++) parts[c] = c === channel ? next : parts[c] * scale
  settle(data, i, cells, channels)
}

const isHard = (layer: PaintLayer) => layer !== 'splat' && layer !== 'biome'

/** Changes the cells of one grid. `push` is how much of it the brush does in its middle. */
function paintCells({ rect, width, weights, first, last }: Footprint, { res, data, channels }: Grid, { layer, value, isErasing, level, fits }: Paint, push: number, topology: Grid) {
  const cells = res * res
  const water = shortOf(isErasing ? 0 : level)
  const scale = topology.res / (res - 1)
  for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
    for (let k = first[row], w = row * width + k, i = z * res + rect.x0 + k; k <= last[row]; k++, w++, i++) {
      const weight = weights[w]
      // Layers that are there or not use the brush up to where it is half as strong.
      if (layer === 'topology') {
        if (weight >= 0.5) data[i] = isErasing ? data[i] & ~value : data[i] | value
      } else if (layer === 'alpha') {
        if (weight >= 0.5) data[i] = isErasing ? 255 : 0
      } else if (layer === 'water') {
        // Taken away, it is as high as the sea, which is under the ground wherever there is land.
        if (weight >= 0.5 && (!fits || topology.data[Math.min(topology.res - 1, (z * scale) | 0) * topology.res + Math.min(topology.res - 1, ((rect.x0 + k) * scale) | 0)] & WATERS)) data[i] = water
      } else if (weight > 0) mix(data as Uint8Array, i, cells, channels, value, weight * push, isErasing)
    }
  }
}

export const paintPush = (seconds: number, strength: number) => 1 - Math.exp(-seconds * strength * strength * 22)

/** Lays the brush on a grid and has what it reaches changed, as part of the step that is open. */
export function paintUnder(document: MapDocument, name: PaintLayer, land: FineLand, brush: Brush, limits: Limits, x: number, z: number, change: (footprint: Footprint, grid: Grid) => void) {
  const grid = document.grids[name]
  const footprint = layDown(grid, land, brush, limits, x, z)
  if (!footprint) return
  const bands = bandsOf(footprint)
  for (const band of bands) document.touch(name, band)
  change(footprint, grid)
  for (const band of bands) document.touched(name, band)
}

export function paintDab(document: MapDocument, land: FineLand, paint: Paint, brush: Brush, limits: Limits, x: number, z: number, seconds: number, strength: number) {
  const isAll = isHard(paint.layer)
  const push = isAll ? 1 : paintPush(seconds, strength)
  // What is there or not goes all the way to the ring.
  paintUnder(document, paint.layer, land, isAll ? { ...brush, hardness: 1 } : brush, limits, x, z, (footprint, grid) => paintCells(footprint, grid, paint, push, document.grids.topology))
}

let before = new Uint8Array(0)

/** Lets neighbours run into each other, where a hard edge between two grounds or biomes should be a soft one. */
export function softenDab(document: MapDocument, land: FineLand, layer: 'splat' | 'biome', brush: Brush, limits: Limits, x: number, z: number, seconds: number, strength: number) {
  const push = 1 - Math.exp(-seconds * strength * 26)
  paintUnder(document, layer, land, brush, limits, x, z, ({ rect, width, weights, first, last }, { res, data, channels }) => {
    const cells = res * res
    const reach = Math.max(1, Math.min(6, Math.round(width / 40)))
    const rows = rect.z1 - rect.z0 + 1
    const size = width * rows
    if (before.length < size * channels) before = new Uint8Array(Math.ceil(size * channels * 1.2))
    for (let c = 0; c < channels; c++) {
      for (let row = 0; row < rows; row++) {
        const from = (c * res + rect.z0 + row) * res + rect.x0
        before.set((data as Uint8Array).subarray(from, from + width), c * size + row * width)
      }
    }
    for (let row = 0; row < rows; row++) {
      const up = Math.min(rows - 1, row + reach) * width
      const down = Math.max(0, row - reach) * width
      for (let k = first[row]; k <= last[row]; k++) {
        const at = row * width + k
        const amount = weights[at] * push
        if (amount === 0) continue
        const right = row * width + Math.min(width - 1, k + reach)
        const left = row * width + Math.max(0, k - reach)
        let isSame = true
        for (let c = 0, p = 0; c < channels; c++, p += size) {
          const mine = before[p + at]
          const even = (before[p + right] + before[p + left] + before[p + up + k] + before[p + down + k]) / 4
          if (even !== mine) isSame = false
          parts[c] = mine + (even - mine) * amount
        }
        if (isSame) continue
        for (let c = 0; c < channels; c++) parts[c] = Math.floor(parts[c] + roll())
        settle(data as Uint8Array, (rect.z0 + row) * res + rect.x0 + k, cells, channels)
      }
    }
  })
}

const WHOLE: Brush = { radius: 1, strength: 1, hardness: 1, isSquare: true, falloff: 'smooth', roughness: 0 }

/** The same for all of the map. */
export function paintAll(document: MapDocument, paint: Paint, limits: Limits) {
  const grid = document.grids[paint.layer]
  const whole = wholeOf(grid)
  document.touch(paint.layer, whole)
  const { data, res } = document.grids.height
  const land: FineLand = { heights: new Float32Array(limits.isOn ? data.length : 0), res, size: document.size }
  for (let i = 0; i < land.heights.length; i++) land.heights[i] = heightOf(data[i])
  // In squares, as a brush over all of the map would take up as much room as the map.
  const { size } = document
  const count = Math.ceil(size / 512)
  const radius = size / count / 2
  for (let z = 0; z < count; z++) {
    for (let x = 0; x < count; x++) {
      const footprint = layDown(grid, land, { ...WHOLE, radius: radius * 1.0001 }, limits, (x * 2 + 1) * radius - size / 2, (z * 2 + 1) * radius - size / 2)
      if (footprint) paintCells(footprint, grid, paint, 1, document.grids.topology)
    }
  }
  document.touched(paint.layer, whole)
}
