import type { Grid, GridName, Rect } from '../model/grids'
import { FLOOR, HEIGHT, heightOf, shortOf } from '../model/grids'
import type { MapDocument } from '../model/document'
import { Noise } from './noise'

export interface Brush {
  /** Metres. */
  radius: number
  /** 0 to 1. */
  strength: number
  /** How much of the brush is at full strength, 0 to 1. The rest fades out. */
  hardness: number
  isSquare: boolean
}

export type SculptMode = 'raise' | 'lower' | 'smooth' | 'flatten' | 'height' | 'noise' | 'erode'

/** Only cells this holds for change. */
export interface Limits {
  isOn: boolean
  minHeight: number
  maxHeight: number
  /** Degrees. */
  minSlope: number
  maxSlope: number
}

/** Metres a second at full strength. */
const RAISE_SPEED = 45
const UNIT = HEIGHT / 32766

/** How much of the brush reaches a place, from its distance as a part of the radius. */
export function weightAt({ hardness, isSquare }: Brush, dx: number, dz: number) {
  const distance = isSquare ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz)
  if (distance >= 1) return 0
  if (distance <= hardness) return 1
  const t = (1 - distance) / (1 - hardness)
  return t * t * (3 - 2 * t)
}

/** The cells a brush can reach. Heights sit on the corners of the map, everything else in the middle of its cell. */
export function cellsUnder({ res, name }: Grid, size: number, x: number, z: number, radius: number): Rect | null {
  const isCorner = name === 'height' || name === 'water'
  const scale = (isCorner ? res - 1 : res) / size
  const offset = isCorner ? 0 : -0.5
  const at = (v: number) => (v + size / 2) * scale + offset
  const rect = { x0: Math.max(0, Math.ceil(at(x - radius))), z0: Math.max(0, Math.ceil(at(z - radius))), x1: Math.min(res - 1, Math.floor(at(x + radius))), z1: Math.min(res - 1, Math.floor(at(z + radius))) }
  return rect.x0 > rect.x1 || rect.z0 > rect.z1 ? null : rect
}

const cellPosition = ({ res, name }: Grid, size: number, cell: number) => (name === 'height' || name === 'water' ? (cell / (res - 1) - 0.5) * size : ((cell + 0.5) / res - 0.5) * size)

function passes(document: MapDocument, limits: Limits, x: number, z: number) {
  if (!limits.isOn) return true
  const height = document.heightAt(x, z)
  if (height < limits.minHeight || height > limits.maxHeight) return false
  if (limits.minSlope <= 0 && limits.maxSlope >= 90) return true
  const slope = (Math.acos(document.normalAt(x, z)[1]) * 180) / Math.PI
  return slope >= limits.minSlope && slope <= limits.maxSlope
}

/** Heights between two steps of the file: small changes add up in here instead of getting rounded away. */
class FineHeights {
  private readonly tiles = new Map<number, Float32Array>()

  constructor(private readonly grid: Grid) {}

  private tile(x: number, z: number) {
    const key = (z >> 6) * 4096 + (x >> 6)
    let tile = this.tiles.get(key)
    if (!tile) {
      const { res, data } = this.grid
      tile = new Float32Array(4096)
      const x0 = (x >> 6) << 6
      const z0 = (z >> 6) << 6
      for (let dz = 0; dz < 64 && z0 + dz < res; dz++) for (let dx = 0; dx < 64 && x0 + dx < res; dx++) tile[dz * 64 + dx] = heightOf(data[(z0 + dz) * res + x0 + dx])
      this.tiles.set(key, tile)
    }
    return tile
  }

  get(x: number, z: number) {
    return this.tile(x, z)[(z & 63) * 64 + (x & 63)]
  }

  set(x: number, z: number, value: number) {
    this.tile(x, z)[(z & 63) * 64 + (x & 63)] = value
    this.grid.data[z * this.grid.res + x] = shortOf(value)
  }
}

/** One press of the mouse, over any number of places. */
export class SculptStroke {
  private readonly heights: FineHeights
  private readonly noise = new Noise(Math.floor(Math.random() * 1e9))
  /** What the ground is flattened to: how high it was where the stroke began. */
  private readonly start: number

  constructor(
    private readonly document: MapDocument,
    private readonly mode: SculptMode,
    private readonly brush: Brush,
    private readonly limits: Limits,
    private readonly target: number,
    x: number,
    z: number
  ) {
    this.heights = new FineHeights(document.grids.height)
    this.start = document.heightAt(x, z)
  }

  dab(x: number, z: number, seconds: number) {
    const { document, brush, mode, heights, limits } = this
    const grid = document.grids.height
    const { size } = document
    const rect = cellsUnder(grid, size, x, z, brush.radius)
    if (!rect) return
    document.touch('height', rect)
    const { res } = grid
    const width = rect.x1 - rect.x0 + 1
    const next = new Float32Array(width * (rect.z1 - rect.z0 + 1))
    const spacing = size / (res - 1)
    const push = 1 - Math.exp(-seconds * brush.strength * 14)
    const speed = RAISE_SPEED * brush.strength * seconds * Math.min(1, 0.15 + brush.radius / 120)
    for (let cz = rect.z0; cz <= rect.z1; cz++) {
      const wz = cellPosition(grid, size, cz)
      for (let cx = rect.x0; cx <= rect.x1; cx++) {
        const wx = cellPosition(grid, size, cx)
        const height = heights.get(cx, cz)
        const i = (cz - rect.z0) * width + cx - rect.x0
        next[i] = height
        const weight = weightAt(brush, (wx - x) / brush.radius, (wz - z) / brush.radius)
        if (weight === 0 || !passes(document, limits, wx, wz)) continue
        if (mode === 'raise') next[i] = height + speed * weight
        else if (mode === 'lower') next[i] = height - speed * weight
        else if (mode === 'flatten') next[i] = height + (this.start - height) * push * weight
        else if (mode === 'height') next[i] = height + (this.target - height) * push * weight
        else if (mode === 'noise') next[i] = height + this.noise.layers((wx / brush.radius) * 3, (wz / brush.radius) * 3, 4) * speed * 1.6 * weight
        else if (mode === 'smooth') {
          // Wider brushes look further around, or they would take ages.
          const reach = Math.max(1, Math.min(8, Math.round(brush.radius / spacing / 14)))
          let sum = 0
          let count = 0
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const w = dx && dz ? 0.7 : 1
              sum += heights.get(clamp(cx + dx * reach, res), clamp(cz + dz * reach, res)) * w
              count += w
            }
          }
          next[i] = height + (sum / count - height) * Math.min(1, push * 1.6) * weight
        } else {
          // Steep ground slides down until it lies at an angle it can keep.
          const keep = spacing * 0.35
          let move = 0
          for (const [dx, dz] of AROUND) {
            const difference = heights.get(clamp(cx + dx, res), clamp(cz + dz, res)) - height
            if (difference > keep) move += difference - keep
            else if (difference < -keep) move += difference + keep
          }
          next[i] = height + move * 0.22 * Math.min(1, push * 3) * weight
        }
      }
    }
    for (let cz = rect.z0; cz <= rect.z1; cz++) for (let cx = rect.x0; cx <= rect.x1; cx++) heights.set(cx, cz, Math.min(FLOOR + HEIGHT, Math.max(FLOOR, next[(cz - rect.z0) * width + cx - rect.x0])))
    document.touched('height', rect)
  }
}

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
const clamp = (value: number, res: number) => Math.min(res - 1, Math.max(0, value))

/** A slope from one place to another, as wide as the brush. */
export function buildRamp(document: MapDocument, brush: Brush, from: [x: number, z: number], to: [x: number, z: number]) {
  const grid = document.grids.height
  const { size } = document
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (length < 1) return
  const start = document.heightAt(...from)
  const end = document.heightAt(...to)
  const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  const rect = cellsUnder(grid, size, middle[0], middle[1], length / 2 + brush.radius)
  if (!rect) return
  document.touch('height', rect)
  const dx = (to[0] - from[0]) / length
  const dz = (to[1] - from[1]) / length
  for (let cz = rect.z0; cz <= rect.z1; cz++) {
    const z = cellPosition(grid, size, cz) - from[1]
    for (let cx = rect.x0; cx <= rect.x1; cx++) {
      const x = cellPosition(grid, size, cx) - from[0]
      const along = Math.min(length, Math.max(0, x * dx + z * dz))
      const weight = weightAt({ ...brush, isSquare: false }, Math.hypot(x - along * dx, z - along * dz) / brush.radius, 0)
      if (weight === 0) continue
      const i = cz * grid.res + cx
      const height = heightOf(grid.data[i])
      grid.data[i] = shortOf(height + (start + (end - start) * (along / length) - height) * weight)
    }
  }
  document.touched('height', rect)
}

export type PaintLayer = 'splat' | 'biome' | 'topology' | 'alpha' | 'water'

export interface Paint {
  layer: PaintLayer
  /** The ground or biome, or for topologies all bits to set or take away. */
  value: number
  /** Takes it away instead. */
  isErasing: boolean
  /** Height of the water's surface. */
  level: number
}

/** Changes cells to more of something. `weight` gives how much of it, or 0 to leave a cell alone. */
function paintCells(document: MapDocument, paint: Paint, rect: Rect, weight: (x: number, z: number) => number, limits: Limits) {
  const grid = document.grids[paint.layer]
  const { res, data, channels } = grid
  const { size } = document
  const cells = res * res
  document.touch(paint.layer, rect)
  for (let cz = rect.z0; cz <= rect.z1; cz++) {
    const z = cellPosition(grid, size, cz)
    for (let cx = rect.x0; cx <= rect.x1; cx++) {
      const x = cellPosition(grid, size, cx)
      const amount = weight(x, z)
      if (amount <= 0 || !passes(document, limits, x, z)) continue
      const i = cz * res + cx
      if (paint.layer === 'topology') {
        if (amount > 0.02) data[i] = paint.isErasing ? data[i] & ~paint.value : data[i] | paint.value
      } else if (paint.layer === 'alpha') {
        if (amount > 0.02) data[i] = paint.isErasing ? 255 : 0
      } else if (paint.layer === 'water') {
        // Taken away, it is as high as the sea, which is under the ground wherever there is land.
        if (amount > 0.02) data[i] = shortOf(paint.isErasing ? 0 : paint.level)
      } else mix(data as Uint8Array, i, cells, channels, paint.value, amount, paint.isErasing)
    }
  }
  document.touched(paint.layer, rect)
}

const parts = new Float32Array(8)

/** More of one layer and less of the others: together they always make 255. */
function mix(data: Uint8Array, i: number, cells: number, channels: number, channel: number, amount: number, isErasing: boolean) {
  let others = 0
  for (let c = 0; c < channels; c++) {
    parts[c] = data[c * cells + i]
    if (c !== channel) others += parts[c]
  }
  let mine = parts[channel]
  const step = Math.max(1, 255 * amount)
  // The last layer that is left can't go: there would be no ground.
  if (isErasing) mine = others > 0 ? Math.max(0, mine - step) : 255
  else mine = Math.min(255, mine + step)
  const scale = others > 0 ? (255 - mine) / others : 0
  let sum = 0
  let most = channel
  for (let c = 0; c < channels; c++) {
    parts[c] = Math.round(c === channel ? mine : parts[c] * scale)
    sum += parts[c]
    if (parts[c] > parts[most]) most = c
  }
  parts[most] += 255 - sum
  for (let c = 0; c < channels; c++) data[c * cells + i] = parts[c]
}

export function paintDab(document: MapDocument, paint: Paint, brush: Brush, limits: Limits, x: number, z: number, seconds: number) {
  const rect = cellsUnder(document.grids[paint.layer], document.size, x, z, brush.radius)
  if (!rect) return
  const isHard = paint.layer === 'topology' || paint.layer === 'alpha' || paint.layer === 'water'
  const push = isHard ? 1 : 1 - Math.exp(-seconds * brush.strength * brush.strength * 22)
  // Layers that are there or not use the brush up to where it is half as strong.
  paintCells(document, paint, rect, (cx, cz) => {
    const weight = weightAt(brush, (cx - x) / brush.radius, (cz - z) / brush.radius)
    return isHard ? (weight >= 0.5 ? 1 : 0) : weight * push
  }, limits)
}

/** The same for all of the map. */
export function paintAll(document: MapDocument, paint: Paint, limits: Limits) {
  const { res } = document.grids[paint.layer]
  paintCells(document, paint, { x0: 0, z0: 0, x1: res - 1, z1: res - 1 }, () => 1, limits)
}

/** What is at a place, for picking it up with a click. */
export function sample(document: MapDocument, name: GridName, x: number, z: number): number {
  const { res, data, channels } = document.grids[name]
  const at = (v: number) => Math.min(res - 1, Math.max(0, Math.floor((v / document.size + 0.5) * res)))
  const i = at(z) * res + at(x)
  if (channels === 1) return name === 'height' || name === 'water' ? heightOf(data[i]) : data[i]
  let best = 0
  for (let c = 1; c < channels; c++) if (data[c * res * res + i] > data[best * res * res + i]) best = c
  return best
}

export { UNIT as HEIGHT_STEP }
