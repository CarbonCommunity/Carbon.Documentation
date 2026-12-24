import type { MapDocument } from '../model/document'
import { FLOOR, HEIGHT, type Rect } from '../model/grids'
import { bandsOf, type Brush, type FineLand, type Footprint, layDown, type Limits } from './brush'
import { NOISE_TILE, noiseTile } from './noise-tile'
import { randomFrom } from './noise'
import { rain } from './rain'

/** Points of the height grid that the way up to the next terrace takes at least. */
const WALL = 6

export type SculptMode = 'raise' | 'lower' | 'smooth' | 'sharpen' | 'flatten' | 'height' | 'noise' | 'terrace' | 'shore' | 'erode' | 'rain'

/** Which way ground may go to get to a height. */
export type Fill = 'both' | 'up' | 'down'

export interface SculptSettings {
  brush: Brush
  limits: Limits
  /** What the ground is brought to by 'height'. */
  target: number
  /** Flattens to the slope where the stroke began, and not level. */
  followsSlope: boolean
  fill: Fill
  /** Metres from one terrace to the next. */
  step: number
  /** Metres from the water to the end of a beach. */
  beach: number
}

/** Metres a second at full strength. */
const RAISE_SPEED = 45
const TOP = FLOOR + HEIGHT
const TO_SHORT = 32766 / HEIGHT
const clampRow = (value: number, last: number) => (value < 0 ? 0 : value > last ? last : value)

/** Some modes look at cells they are about to change, so they work next to the land. Kept, as making room takes longer than the work. */
let scratch = new Float32Array(0)
let around = new Float32Array(0)
let columns = new Float64Array(0)
const roomFor = (cells: number) => (scratch.length < cells ? (scratch = new Float32Array(Math.ceil(cells * 1.2))) : scratch)

/** Has the whole rect worked on, with nothing in its corners. */
function fillOut({ rect, width, weights, first, last }: Footprint) {
  for (let row = 0; row <= rect.z1 - rect.z0; row++) {
    const line = row * width
    if (last[row] < first[row]) weights.fill(0, line, line + width)
    else {
      weights.fill(0, line, line + first[row])
      weights.fill(0, line + last[row] + 1, line + width)
    }
    first[row] = 0
    last[row] = width - 1
  }
}

/** One press of the mouse, over any number of places. */
export class SculptStroke {
  mode: SculptMode
  /** What the ground is flattened to: how high it was where the stroke began, and how it sloped there. */
  readonly start: number
  private slopeX = 0
  private slopeZ = 0
  /** The heights before the stroke, square by square as it gets there. */
  private readonly origins = new Map<number, Float32Array>()
  private readonly random = randomFrom(Math.floor(Math.random() * 1e9))
  /** Where the noise is read from, so no two strokes add the same bumps. */
  private readonly shift = [this.random() * NOISE_TILE, this.random() * NOISE_TILE]
  private drops = 0
  private slides = 0

  constructor(
    private readonly document: MapDocument,
    private readonly land: FineLand,
    /** Tells who draws the land what changed. */
    private readonly changed: (rect: Rect) => void,
    private readonly settings: SculptSettings,
    mode: SculptMode,
    private readonly x: number,
    private readonly z: number
  ) {
    this.mode = mode
    this.start = document.heightAt(x, z)
    if (settings.followsSlope) this.readSlope()
  }

  /** The even slope that comes closest to the ground under the brush. */
  private readSlope() {
    const { document, x, z } = this
    const reach = this.settings.brush.radius * 0.7
    let sumX = 0
    let sumZ = 0
    let count = 0
    for (let a = -4; a <= 4; a++) {
      for (let b = -4; b <= 4; b++) {
        const dx = (a / 4) * reach
        const dz = (b / 4) * reach
        const height = document.heightAt(x + dx, z + dz)
        sumX += height * dx
        sumZ += height * dz
        count += dx * dx
      }
    }
    if (!count) return
    this.slopeX = sumX / count
    this.slopeZ = sumZ / count
  }

  /** How high the ground is to be at a place, for what brings it to a height. */
  targetAt(x: number, z: number) {
    if (this.mode === 'height') return this.settings.target
    return this.start + this.slopeX * (x - this.x) + this.slopeZ * (z - this.z)
  }

  /** One spot of the stroke. `strength` is what is left of the brush's, with a pen that isn't pressed all the way. */
  dab(x: number, z: number, seconds: number, strength: number, radius = this.settings.brush.radius) {
    const { document, land, settings, mode } = this
    const brush = radius === settings.brush.radius ? settings.brush : { ...settings.brush, radius }
    const footprint = layDown(document.grids.height, land, brush, settings.limits, x, z)
    if (!footprint) return
    // Drops leave earth on the cells next to them too.
    if (mode === 'rain') fillOut(footprint)
    const bands = bandsOf(footprint)
    for (const band of bands) document.touch('height', band)
    if (mode === 'terrace') for (const band of bands) this.remember(band)
    const push = 1 - Math.exp(-seconds * strength * 14)
    const speed = RAISE_SPEED * strength * seconds * Math.min(1, 0.15 + radius / 120)
    if (mode === 'raise') this.add(footprint, speed)
    else if (mode === 'lower') this.add(footprint, -speed)
    else if (mode === 'flatten' || mode === 'height') this.level(footprint, push)
    else if (mode === 'smooth') this.even(footprint, radius, 1 - Math.exp(-seconds * strength * 26))
    else if (mode === 'sharpen') this.even(footprint, radius, -Math.min(0.3, seconds * strength * 2.5))
    else if (mode === 'noise') this.roughen(footprint, radius, speed * 1.6)
    else if (mode === 'terrace') this.terrace(footprint, push)
    else if (mode === 'shore') this.shore(footprint, push)
    else if (mode === 'erode') this.slide(footprint, seconds, strength)
    else this.wash(footprint, radius, seconds, strength)
    this.write(footprint)
    for (const band of bands) this.changed(band)
  }

  /** Takes the cells over to the file's own steps. */
  private write({ rect, first, last }: Footprint) {
    const { heights, res } = this.land
    const { data } = this.document.grids.height
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const end = z * res + rect.x0 + last[row]
      for (let i = z * res + rect.x0 + first[row]; i <= end; i++) {
        let height = heights[i]
        if (height > TOP) heights[i] = height = TOP
        else if (height < FLOOR) heights[i] = height = FLOOR
        data[i] = ((height - FLOOR) * TO_SHORT + 0.5) | 0
      }
    }
  }

  private add({ rect, width, weights, first, last }: Footprint, by: number) {
    const { heights, res } = this.land
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) heights[from + k] += by * weights[w]
    }
  }

  private level({ rect, width, weights, first, last }: Footprint, push: number) {
    const { heights, res, size } = this.land
    const { fill } = this.settings
    const cell = size / (res - 1)
    const step = this.mode === 'height' ? 0 : this.slopeX * cell
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      let target = this.targetAt((rect.x0 + first[row]) * cell - size / 2, z * cell - size / 2)
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++, target += step) {
        const by = target - heights[from + k]
        if (fill === 'both' || (fill === 'up' ? by > 0 : by < 0)) heights[from + k] += by * push * weights[w]
      }
    }
  }

  /** Every cell of a rect as the average of a square around it, `reach` cells to each side, in two passes that take as long for any reach. */
  private blur(rect: Rect, reach: number) {
    const { heights, res } = this.land
    const width = rect.x1 - rect.x0 + 1
    const rows = rect.z1 - rect.z0 + 1
    const count = 2 * reach + 1
    const tall = rows + 2 * reach
    if (around.length < width * tall) around = new Float32Array(Math.ceil(width * tall * 1.2))
    const edge = res - 1
    for (let row = 0; row < tall; row++) {
      const line = clampRow(rect.z0 + row - reach, edge) * res
      const out = row * width
      let sum = 0
      for (let x = rect.x0 - reach; x <= rect.x0 + reach; x++) sum += heights[line + clampRow(x, edge)]
      around[out] = sum / count
      for (let k = 1; k < width; k++) {
        const x = rect.x0 + k
        sum += heights[line + (x + reach > edge ? edge : x + reach)] - heights[line + (x - reach - 1 < 0 ? 0 : x - reach - 1)]
        around[out + k] = sum / count
      }
    }
    const out = roomFor(width * rows)
    if (columns.length < width) columns = new Float64Array(width + 256)
    columns.fill(0, 0, width)
    for (let row = 0; row < count; row++) for (let k = 0, i = row * width; k < width; k++, i++) columns[k] += around[i]
    for (let row = 0; row < rows; row++) {
      const line = row * width
      const leaves = row * width
      const enters = (row + count) * width
      for (let k = 0; k < width; k++) out[line + k] = columns[k] / count
      if (row < rows - 1) for (let k = 0; k < width; k++) columns[k] += around[enters + k] - around[leaves + k]
    }
    return out
  }

  /** Brings the ground closer to what is around it, or further from it with a push below zero. */
  private even({ rect, width, weights, first, last }: Footprint, radius: number, push: number) {
    const { heights, res, size } = this.land
    const cells = radius / (size / (res - 1))
    const isSharper = push < 0
    // Wider brushes look further around, or they would take ages.
    const reach = Math.max(1, Math.min(48, Math.round(cells / (isSharper ? 7 : 12))))
    const even = this.blur(rect, reach)
    // No peak grows faster than this, or it would run away.
    const most = isSharper ? 1.2 + radius * 0.02 : Infinity
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
        let by = even[w] - heights[from + k]
        if (by > most) by = most
        else if (by < -most) by = -most
        heights[from + k] += by * push * weights[w]
      }
    }
  }

  private roughen({ rect, width, weights, first, last }: Footprint, radius: number, speed: number) {
    const { heights, res, size } = this.land
    const noise = noiseTile()
    const mask = NOISE_TILE - 1
    // Three hills across the brush, and smaller ones on them.
    const scale = Math.min(16, ((size / (res - 1) / radius) * 3 * NOISE_TILE) / 8)
    const [shiftX, shiftZ] = this.shift
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      const nz = z * scale + shiftZ
      const z0 = Math.floor(nz)
      const tz = nz - z0
      const a = (z0 & mask) * NOISE_TILE
      const b = ((z0 + 1) & mask) * NOISE_TILE
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
        const nx = (rect.x0 + k) * scale + shiftX
        const x0 = Math.floor(nx)
        const tx = nx - x0
        const p = x0 & mask
        const q = (x0 + 1) & mask
        const top = noise[a + p] + (noise[a + q] - noise[a + p]) * tx
        heights[from + k] += (top + (noise[b + p] + (noise[b + q] - noise[b + p]) * tx - top) * tz) * speed * weights[w]
      }
    }
  }

  /** Keeps the heights of squares the stroke gets to for the first time. */
  private remember({ x0, z0, x1, z1 }: Rect) {
    const { heights, res } = this.land
    for (let tz = z0 >> 6; tz <= z1 >> 6; tz++) {
      for (let tx = x0 >> 6; tx <= x1 >> 6; tx++) {
        const key = tz * 1024 + tx
        if (this.origins.has(key)) continue
        const tile = new Float32Array(4096)
        for (let row = 0; row < 64 && tz * 64 + row < res; row++) {
          const from = (tz * 64 + row) * res + tx * 64
          tile.set(heights.subarray(from, Math.min(from + 64, (tz * 64 + row + 1) * res)), row * 64)
        }
        this.origins.set(key, tile)
      }
    }
  }

  /** Goes by the ground as it was before the stroke, or the steps would wander. */
  private terrace({ rect, width, weights, first, last }: Footprint, push: number) {
    const { heights, res } = this.land
    const { step } = this.settings
    const noise = noiseTile()
    const mask = NOISE_TILE - 1
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      const line = (z & 63) * 64
      const row0 = Math.min(z & 63, 62) * 64
      const z0 = Math.floor(z * 0.25)
      const tz = z * 0.25 - z0
      const a = (z0 & mask) * NOISE_TILE
      const b = ((z0 + 1) & mask) * NOISE_TILE
      let tile: Float32Array | undefined
      let tileOf = -1
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
        const x = rect.x0 + k
        if (x >> 6 !== tileOf) {
          tileOf = x >> 6
          tile = this.origins.get((z >> 6) * 1024 + tileOf)
        }
        const weight = weights[w]
        if (!tile || weight === 0) continue
        // Uneven, so the edges aren't exact lines of one height.
        const nx = x * 0.25
        const x0 = Math.floor(nx)
        const p = x0 & mask
        const q = (x0 + 1) & mask
        const top = noise[a + p] + (noise[a + q] - noise[a + p]) * (nx - x0)
        const uneven = top + (noise[b + p] + (noise[b + q] - noise[b + p]) * (nx - x0) - top) * tz
        const column = Math.min(x & 63, 62)
        const here = tile[row0 + column]
        const dx = tile[row0 + column + 1] - here
        const dz = tile[row0 + 64 + column] - here
        const steep = Math.sqrt(dx * dx + dz * dz)
        const at = tile[line + (x & 63)] / step + uneven * 0.3
        const floor = Math.floor(at)
        // Flat for most of a step, then up to the next one. On steep land the way up takes several points of the grid, or its edge looks like a saw.
        const rise = Math.min(0.8, Math.max(0.45, (WALL * steep) / step))
        const t = Math.max(0, (at - floor - 1 + rise) / rise)
        const target = (floor + t * t * (3 - 2 * t)) * step
        heights[from + k] += (target - heights[from + k]) * push * weight
      }
    }
  }

  /** How far the edge of the sea is from places all over a rect and around it, in metres, below zero in the water. Every `step` cells, as it changes evenly. */
  private seaside(rect: Rect, step: number, around: number) {
    const { heights, res, size } = this.land
    const cell = (size / (res - 1)) * step
    const side = Math.ceil(around / cell)
    const x0 = rect.x0 - side * step
    const z0 = rect.z0 - side * step
    const width = Math.ceil((rect.x1 - x0) / step) + 1 + side
    const rows = Math.ceil((rect.z1 - z0) / step) + 1 + side
    const far = roomFor(width * rows)
    const edge = res - 1
    const at = (k: number, row: number) => heights[clampRow(z0 + row * step, edge) * res + clampRow(x0 + k * step, edge)]
    far.fill(1e6, 0, width * rows)
    // Where the sea begins between two places, both know how far it is.
    const meet = (i: number, j: number, a: number, b: number) => {
      if (a < 0 === b < 0) return
      const part = a / (a - b)
      far[i] = Math.min(far[i], part * cell)
      far[j] = Math.min(far[j], (1 - part) * cell)
    }
    for (let row = 0; row < rows; row++) {
      for (let k = 0; k < width; k++) {
        const i = row * width + k
        const here = at(k, row)
        if (k < width - 1) meet(i, i + 1, here, at(k + 1, row))
        if (row < rows - 1) meet(i, i + width, here, at(k, row + 1))
      }
    }
    // From place to place, once down and once up again.
    const across = cell * Math.SQRT2
    for (let row = 0; row < rows; row++) {
      for (let k = 0; k < width; k++) {
        const i = row * width + k
        let least = far[i]
        if (k > 0) least = Math.min(least, far[i - 1] + cell)
        if (row > 0) {
          least = Math.min(least, far[i - width] + cell)
          if (k > 0) least = Math.min(least, far[i - width - 1] + across)
          if (k < width - 1) least = Math.min(least, far[i - width + 1] + across)
        }
        far[i] = least
      }
    }
    for (let row = rows - 1; row >= 0; row--) {
      for (let k = width - 1; k >= 0; k--) {
        const i = row * width + k
        let least = far[i]
        if (k < width - 1) least = Math.min(least, far[i + 1] + cell)
        if (row < rows - 1) {
          least = Math.min(least, far[i + width] + cell)
          if (k < width - 1) least = Math.min(least, far[i + width + 1] + across)
          if (k > 0) least = Math.min(least, far[i + width - 1] + across)
        }
        far[i] = least
      }
    }
    for (let row = 0; row < rows; row++) for (let k = 0; k < width; k++) if (at(k, row) < 0) far[row * width + k] *= -1
    return { far, x0, z0, width }
  }

  /** Lays a beach along the line where the land meets the sea: gently up from the water, and gently down below it. */
  private shore({ rect, width, weights, first, last }: Footprint, push: number) {
    const { heights, res } = this.land
    const { beach } = this.settings
    const step = Math.max(1, Math.ceil((rect.x1 - rect.x0) / 160))
    const { far: lengths, x0, z0, width: across } = this.seaside(rect, step, beach * 2.2)
    const noise = noiseTile()
    const mask = NOISE_TILE - 1
    for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
      const from = z * res + rect.x0
      const v = (z - z0) / step
      const iz = Math.floor(v)
      const tz = v - iz
      for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
        const weight = weights[w]
        if (weight === 0) continue
        const u = (rect.x0 + k - x0) / step
        const ix = Math.floor(u)
        const tx = u - ix
        const i = iz * across + ix
        const top = lengths[i] + (lengths[i + 1] - lengths[i]) * tx
        const far = top + (lengths[i + across] + (lengths[i + across + 1] - lengths[i + across]) * tx - top) * tz
        const wide = beach * (1 + noise[(z & mask) * NOISE_TILE + ((rect.x0 + k) & mask)] * 0.45)
        const part = (far < 0 ? -far : far) / wide
        if (part >= 1.5) continue
        // A beach climbs faster the further it is from the water. Below it goes on down at the same angle.
        const target = far > 0 ? far * (0.045 + 0.05 * Math.min(1, part)) : far * 0.075
        const ends = part <= 0.7 ? 1 : 1 - (part - 0.7) / 0.8
        heights[from + k] += (target - heights[from + k]) * push * weight * ends * ends * (3 - 2 * ends)
      }
    }
  }

  /** Steep ground slides down until it lies at an angle it can keep. */
  private slide(footprint: Footprint, seconds: number, strength: number) {
    const { rect, width, weights, first, last } = footprint
    const { heights, res, size } = this.land
    const keep = (size / (res - 1)) * 0.35
    this.slides += seconds * 60
    const times = Math.min(3, Math.floor(this.slides))
    this.slides -= Math.floor(this.slides)
    const edge = res - 1
    const share = 0.22 * Math.min(1, 0.15 + strength)
    for (let n = 0; n < times; n++) {
      const next = roomFor(width * (rect.z1 - rect.z0 + 1))
      for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
        const up = z < edge ? res : 0
        const down = z > 0 ? res : 0
        for (let k = first[row], w = row * width + k, i = z * res + rect.x0 + k; k <= last[row]; k++, w++, i++) {
          const height = heights[i]
          const x = rect.x0 + k
          let move = 0
          let by = heights[x < edge ? i + 1 : i] - height
          if (by > keep) move += by - keep
          else if (by < -keep) move += by + keep
          by = heights[x > 0 ? i - 1 : i] - height
          if (by > keep) move += by - keep
          else if (by < -keep) move += by + keep
          by = heights[i + up] - height
          if (by > keep) move += by - keep
          else if (by < -keep) move += by + keep
          by = heights[i - down] - height
          if (by > keep) move += by - keep
          else if (by < -keep) move += by + keep
          next[w] = height + move * share * weights[w]
        }
      }
      for (let z = rect.z0, row = 0; z <= rect.z1; z++, row++) {
        if (last[row] >= first[row]) heights.set(next.subarray(row * width + first[row], row * width + last[row] + 1), z * res + rect.x0 + first[row])
      }
    }
  }

  /** Rain on the brush. The larger it is, the more drops fall, up to what a computer gets done. */
  private wash(footprint: Footprint, radius: number, seconds: number, strength: number) {
    const cells = (radius / (this.land.size / (this.land.res - 1))) ** 2
    this.drops += Math.min(48_000, cells * 6) * (0.2 + strength * 0.8) * seconds
    const count = Math.min(1600, Math.floor(this.drops))
    this.drops -= Math.floor(this.drops)
    rain(this.land, footprint, count, 0.35 + strength * 0.65, this.random)
  }
}
