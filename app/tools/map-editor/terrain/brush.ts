import { type Grid, type GridName, heightOf, type Rect } from '../model/grids'
import type { MapDocument } from '../model/document'
import { NOISE_TILE, noiseTile } from './noise-tile'

/** How a brush fades from its middle to its edge. */
export type Falloff = 'smooth' | 'dome' | 'cone' | 'tip'

export interface Brush {
  /** Metres. */
  radius: number
  /** 0 to 1. */
  strength: number
  /** How much of the brush is at full strength, 0 to 1. The rest fades out. */
  hardness: number
  isSquare: boolean
  falloff: Falloff
  /** 0 to 1: how far patches eat into the edge. */
  roughness: number
}

/** Only cells this holds for change. */
export interface Limits {
  isOn: boolean
  minHeight: number
  maxHeight: number
  /** Degrees. */
  minSlope: number
  maxSlope: number
  /** 0 to 1: how softly it ends, up to FADE_HEIGHT and FADE_SLOPE. */
  fade: number
}

export const FADE_HEIGHT = 20
export const FADE_SLOPE = 15

const FALLOFFS: Record<Falloff, (t: number) => number> = {
  // No crease where it begins or ends.
  smooth: (t) => t * t * t * (t * (t * 6 - 15) + 10),
  dome: (t) => Math.sqrt(t * (2 - t)),
  cone: (t) => t,
  tip: (t) => t * t * t,
}

/** How much of the brush reaches a place, from its distance as a part of the radius. */
export function weightAt({ hardness, isSquare, falloff }: Brush, dx: number, dz: number) {
  const distance = isSquare ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz)
  if (distance >= 1) return 0
  return distance <= hardness ? 1 : FALLOFFS[falloff]((1 - distance) / (1 - hardness))
}

const isCornerGrid = (name: GridName) => name === 'height' || name === 'water'

/** The cells a brush can reach. Heights sit on the corners of the map, everything else in the middle of its cell. */
export function cellsUnder({ res, name }: Grid, size: number, x: number, z: number, radius: number): Rect | null {
  const isCorner = isCornerGrid(name)
  const scale = (isCorner ? res - 1 : res) / size
  const offset = isCorner ? 0 : -0.5
  const at = (v: number) => (v + size / 2) * scale + offset
  const rect = { x0: Math.max(0, Math.ceil(at(x - radius))), z0: Math.max(0, Math.ceil(at(z - radius))), x1: Math.min(res - 1, Math.floor(at(x + radius))), z1: Math.min(res - 1, Math.floor(at(z + radius))) }
  return rect.x0 > rect.x1 || rect.z0 > rect.z1 ? null : rect
}

/** The heights of a map as they are drawn: finer than the file's steps, so small changes add up instead of getting rounded away. */
export interface FineLand {
  heights: Float32Array
  res: number
  size: number
}

const STEPS = 4096
const table = new Float32Array(STEPS + 1)
let tableOf = ''

/** The falloff by the distance squared, so no cell needs a root. */
function falloffTable({ falloff, hardness }: Brush) {
  const key = `${falloff}|${hardness}`
  if (key !== tableOf) {
    tableOf = key
    const curve = FALLOFFS[falloff]
    for (let i = 0; i < STEPS; i++) {
      const distance = Math.sqrt(i / STEPS)
      table[i] = distance <= hardness ? 1 : curve((1 - distance) / (1 - hardness))
    }
    table[STEPS] = 0
  }
  return table
}

/** How much limits let through, by the sine of the slope. */
const slopeTable = new Float32Array(2049)
let slopeTableOf = ''

/** 1 between two numbers, and fading to 0 within `fade` outside of them. */
export function band(value: number, min: number, max: number, fade: number) {
  if (value >= min && value <= max) return 1
  const out = value < min ? min - value : value - max
  if (out >= fade) return 0
  const t = 1 - out / fade
  return t * t * (3 - 2 * t)
}

function slopesAllowed({ minSlope, maxSlope, fade }: Limits) {
  const key = `${minSlope}|${maxSlope}|${fade}`
  if (key !== slopeTableOf) {
    slopeTableOf = key
    for (let i = 0; i <= 2048; i++) slopeTable[i] = band((Math.asin(i / 2048) * 180) / Math.PI, minSlope, maxSlope, fade * FADE_SLOPE)
  }
  return slopeTable
}

let buffer = new Float32Array(0)
let firsts = new Int32Array(0)
let lasts = new Int32Array(0)

/** What of a brush reaches which cell. The numbers are only good until the next one is laid down. */
export interface Footprint {
  rect: Rect
  /** Cells in a row of `weights`. */
  width: number
  weights: Float32Array
  /** The first and last cell of each row the brush reaches, counted from the left of the rect. The last is before the first where it reaches none. */
  first: Int32Array
  last: Int32Array
}

/** Lays a brush down on a grid. All cells it can change come out with how much of it reaches them. */
export function layDown(grid: Grid, land: FineLand, brush: Brush, limits: Limits, x: number, z: number): Footprint | null {
  const { size } = land
  const { radius, isSquare, roughness } = brush
  const rect = cellsUnder(grid, size, x, z, radius)
  if (!rect) return null
  const { res } = grid
  const width = rect.x1 - rect.x0 + 1
  const rows = rect.z1 - rect.z0 + 1
  if (buffer.length < width * rows) buffer = new Float32Array(Math.ceil(width * rows * 1.2))
  if (firsts.length < rows) {
    firsts = new Int32Array(rows + 64)
    lasts = new Int32Array(rows + 64)
  }
  const falloff = falloffTable(brush)
  const isCorner = isCornerGrid(grid.name)
  const cell = size / (isCorner ? res - 1 : res)
  const offset = isCorner ? 0 : 0.5
  const step = cell / radius
  // Where the first cell of a row is, in parts of the radius from the middle of the brush.
  const startX = ((rect.x0 + offset) * cell - size / 2 - x) / radius
  const startZ = ((rect.z0 + offset) * cell - size / 2 - z) / radius
  for (let row = 0; row < rows; row++) {
    const dz = startZ + row * step
    const dz2 = dz * dz
    let from = 0
    let to = width - 1
    if (!isSquare) {
      if (dz2 >= 1) {
        firsts[row] = 0
        lasts[row] = -1
        continue
      }
      const half = Math.sqrt(1 - dz2)
      from = Math.max(0, Math.ceil((-half - startX) / step))
      to = Math.min(width - 1, Math.floor((half - startX) / step))
    }
    firsts[row] = from
    lasts[row] = to
    let i = row * width + from
    let dx = startX + from * step
    for (let k = from; k <= to; k++, i++, dx += step) {
      const dx2 = dx * dx
      const d2 = isSquare ? (dx2 > dz2 ? dx2 : dz2) : dx2 + dz2
      buffer[i] = d2 >= 1 ? 0 : falloff[(d2 * STEPS) | 0]
    }
  }
  const footprint = { rect, width, weights: buffer, first: firsts, last: lasts }
  if (roughness > 0) roughen(footprint, brush, falloff, cell, startX, startZ)
  if (limits.isOn) limit(footprint, grid, land, limits)
  return footprint
}

/** Patches of noise that stay where they are on the map eat into the edge, the same ones for every dab. */
function roughen({ rect, width, weights, first, last }: Footprint, { radius, roughness, isSquare }: Brush, falloff: Float32Array, cell: number, startX: number, startZ: number) {
  const noise = noiseTile()
  const mask = NOISE_TILE - 1
  // Patches about a third of the brush wide.
  const scale = Math.min(6, (cell * 90) / radius)
  const step = cell / radius
  const amount = roughness * 1.5
  for (let row = 0; row <= rect.z1 - rect.z0; row++) {
    const dz = startZ + row * step
    const nz = (rect.z0 + row) * scale
    const z0 = Math.floor(nz)
    const tz = nz - z0
    const a = (z0 & mask) * NOISE_TILE
    const b = ((z0 + 1) & mask) * NOISE_TILE
    for (let k = first[row]; k <= last[row]; k++) {
      const i = row * width + k
      if (weights[i] === 0) continue
      const nx = (rect.x0 + k) * scale
      const x0 = Math.floor(nx)
      const tx = nx - x0
      const p = x0 & mask
      const q = (x0 + 1) & mask
      const top = noise[a + p] + (noise[a + q] - noise[a + p]) * tx
      const value = top + (noise[b + p] + (noise[b + q] - noise[b + p]) * tx - top) * tz
      const dx = startX + k * step
      const d2 = isSquare ? Math.max(dx * dx, dz * dz) : dx * dx + dz * dz
      // Further from the middle than it is, up to half the brush.
      const far = 1 + amount * Math.max(0, value * 0.9 + 0.35)
      const at = d2 * far * far
      weights[i] = at >= 1 ? 0 : falloff[(at * STEPS) | 0]
    }
  }
}

function limit({ rect, width, weights, first, last }: Footprint, grid: Grid, { heights, res: land, size }: FineLand, limits: Limits) {
  const { minHeight, maxHeight } = limits
  const fade = limits.fade * FADE_HEIGHT
  const slopes = slopesAllowed(limits)
  const isAnySlope = limits.minSlope <= 0 && limits.maxSlope >= 90
  const isCorner = isCornerGrid(grid.name)
  // From cells of this grid to those of the heights.
  const scale = isCorner ? (land - 1) / (grid.res - 1) : (land - 1) / grid.res
  const offset = isCorner ? 0 : 0.5
  const run = ((land - 1) / size) * 0.5
  for (let row = 0; row <= rect.z1 - rect.z0; row++) {
    const hz = Math.min(land - 1, Math.round((rect.z0 + row + offset) * scale))
    const up = Math.min(land - 1, hz + 1) * land
    const down = Math.max(0, hz - 1) * land
    for (let k = first[row]; k <= last[row]; k++) {
      const i = row * width + k
      const weight = weights[i]
      if (weight === 0) continue
      const hx = Math.min(land - 1, Math.round((rect.x0 + k + offset) * scale))
      const height = heights[hz * land + hx]
      let share = height >= minHeight && height <= maxHeight ? 1 : band(height, minHeight, maxHeight, fade)
      if (share > 0 && !isAnySlope) {
        const dx = (heights[hz * land + (hx < land - 1 ? hx + 1 : hx)] - heights[hz * land + (hx > 0 ? hx - 1 : hx)]) * run
        const dz = (heights[up + hx] - heights[down + hx]) * run
        const steep = dx * dx + dz * dz
        share *= slopes[(Math.sqrt(steep / (1 + steep)) * 2048) | 0]
      }
      weights[i] = weight * share
    }
  }
}

/** What a brush reaches in rows of the squares undo and the picture go by, without the corners a round one leaves out. */
export function bandsOf({ rect, first, last }: Footprint): Rect[] {
  const out: Rect[] = []
  for (let z = rect.z0; z <= rect.z1; ) {
    const end = Math.min(rect.z1, z | 63)
    let from = Infinity
    let to = -1
    for (let row = z - rect.z0; row <= end - rect.z0; row++) {
      if (last[row] < first[row]) continue
      if (first[row] < from) from = first[row]
      if (last[row] > to) to = last[row]
    }
    if (to >= from) out.push({ x0: rect.x0 + from, z0: z, x1: rect.x0 + to, z1: end })
    z = end + 1
  }
  return out
}

/** What is at a place, for picking it up with a click. */
export function sample(document: MapDocument, name: GridName, x: number, z: number): number {
  const { res, data, channels } = document.grids[name]
  const at = (v: number) => Math.min(res - 1, Math.max(0, Math.floor((v / document.size + 0.5) * res)))
  const i = at(z) * res + at(x)
  if (channels === 1) return isCornerGrid(name) ? heightOf(data[i]) : data[i]
  let best = 0
  for (let c = 1; c < channels; c++) if (data[c * res * res + i] > data[best * res * res + i]) best = c
  return best
}
