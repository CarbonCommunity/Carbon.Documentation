import type { Grid, GridName, Grids, Rect } from './grids'

const TILE = 64

interface Tile {
  grid: GridName
  x: number
  z: number
  before: Grid['data']
  after: Grid['data'] | null
}

export interface TileChange {
  tiles: Tile[]
  bytes: number
}

/**
 * Remembers what a stroke changes, in squares: `touch` keeps a square as it is before the first change to
 * it, and `done` keeps how it came out.
 */
export class TileRecorder {
  private readonly tiles = new Map<string, Tile>()

  constructor(private readonly grids: Grids) {}

  touch(name: GridName, { x0, z0, x1, z1 }: Rect) {
    for (let z = z0 >> 6; z <= z1 >> 6; z++) {
      for (let x = x0 >> 6; x <= x1 >> 6; x++) {
        const key = `${name}|${x}|${z}`
        if (!this.tiles.has(key)) this.tiles.set(key, { grid: name, x, z, before: copy(this.grids[name], x, z), after: null })
      }
    }
  }

  /** The value a cell had when the stroke began. */
  before(name: GridName, x: number, z: number, channel = 0) {
    const tile = this.tiles.get(`${name}|${x >> 6}|${z >> 6}`)
    const grid = this.grids[name]
    if (!tile) return grid.data[(channel * grid.res + z) * grid.res + x]
    const width = Math.min(TILE, grid.res - tile.x * TILE)
    const height = Math.min(TILE, grid.res - tile.z * TILE)
    return tile.before[(channel * height + (z & 63)) * width + (x & 63)]
  }

  done(): TileChange | null {
    const tiles: Tile[] = []
    let bytes = 0
    for (const tile of this.tiles.values()) {
      const after = copy(this.grids[tile.grid], tile.x, tile.z)
      if (after.every((value, i) => value === tile.before[i])) continue
      tile.after = after
      tiles.push(tile)
      bytes += after.byteLength * 2
    }
    return tiles.length ? { tiles, bytes } : null
  }
}

function copy({ res, channels, data }: Grid, tx: number, tz: number) {
  const x0 = tx * TILE
  const z0 = tz * TILE
  const width = Math.min(TILE, res - x0)
  const height = Math.min(TILE, res - z0)
  const out = new (data.constructor as new (length: number) => Grid['data'])(width * height * channels)
  for (let c = 0; c < channels; c++) {
    for (let z = 0; z < height; z++) {
      const from = (c * res + z0 + z) * res + x0
      out.set(data.subarray(from, from + width), (c * height + z) * width)
    }
  }
  return out
}

/** The cells of a square that changed, and what they are now. Everything of a cell goes together: its shares of ground add up to one. */
export interface CellChange {
  grid: GridName
  x: number
  z: number
  /** A bit for each cell of the square, row by row. */
  mask: Uint8Array
  /** Only the cells in the mask, layer after layer. */
  data: Grid['data']
}

const has = (mask: Uint8Array, i: number) => (mask[i >> 3] & (1 << (i & 7))) !== 0

const sizeOf = ({ res }: Grid, x: number, z: number) => ({ width: Math.min(TILE, res - x * TILE), height: Math.min(TILE, res - z * TILE) })

/** Keeps the cells for which `isIn` holds, out of the data of a whole square. */
function pack(grid: Grid, x: number, z: number, data: Grid['data'], isIn: (cell: number) => boolean): CellChange | null {
  const { width, height } = sizeOf(grid, x, z)
  const count = width * height
  const mask = new Uint8Array(Math.ceil(count / 8))
  const cells: number[] = []
  for (let i = 0; i < count; i++) {
    if (!isIn(i)) continue
    mask[i >> 3] |= 1 << (i & 7)
    cells.push(i)
  }
  if (!cells.length) return null
  const out = new (data.constructor as new (length: number) => Grid['data'])(cells.length * grid.channels)
  let at = 0
  for (let c = 0; c < grid.channels; c++) for (const i of cells) out[at++] = data[c * count + i]
  return { grid: grid.name, x, z, mask, data: out }
}

const differs = (a: Grid['data'], b: Grid['data'], count: number, cell: number) => {
  for (let i = cell; i < a.length; i += count) if (a[i] !== b[i]) return true
  return false
}

/** What a step did to the ground, cell by cell. */
export const cellsOf = (grids: Grids, change: TileChange): CellChange[] =>
  change.tiles.flatMap(({ grid: name, x, z, before, after }) => {
    const { width, height } = sizeOf(grids[name], x, z)
    return pack(grids[name], x, z, after!, (i) => differs(before, after!, width * height, i)) ?? []
  })

/**
 * Takes a step back, or does it again. Cells that someone else changed since keep what they have.
 * Gives the cells that did change.
 */
export function stepTiles(grids: Grids, change: TileChange, isUndo: boolean, onChange: (name: GridName, rect: Rect) => void): CellChange[] {
  return change.tiles.flatMap(({ grid: name, x, z, before, after }) => {
    const grid = grids[name]
    const [from, to] = isUndo ? [after!, before] : [before, after!]
    const now = copy(grid, x, z)
    const { width, height } = sizeOf(grid, x, z)
    const count = width * height
    const cells = pack(grid, x, z, to, (i) => differs(from, to, count, i) && !differs(now, from, count, i))
    if (!cells) return []
    putCells(grids, [cells], [], onChange)
    return cells
  })
}

/** Puts cells in, but for those that are also in `held`. */
export function putCells(grids: Grids, changes: CellChange[], held: CellChange[], onChange: (name: GridName, rect: Rect) => void) {
  for (const { grid: name, x, z, mask, data } of changes) {
    const grid = grids[name]
    const { width, height } = sizeOf(grid, x, z)
    const kept = held.filter((o) => o.grid === name && o.x === x && o.z === z)
    const cells = data.length / grid.channels
    let at = 0
    for (let i = 0; i < width * height; i++) {
      if (!has(mask, i)) continue
      const from = at++
      if (kept.some((o) => has(o.mask, i))) continue
      const to = (z * TILE + Math.floor(i / width)) * grid.res + x * TILE + (i % width)
      for (let c = 0; c < grid.channels; c++) grid.data[c * grid.res * grid.res + to] = data[c * cells + from]
    }
    onChange(name, { x0: x * TILE, z0: z * TILE, x1: x * TILE + width - 1, z1: z * TILE + height - 1 })
  }
}

/** Whether cells from someone else fit this map. */
export function fits(grids: Grids, { grid: name, x, z, mask, data }: CellChange) {
  const grid = grids[name]
  if (!grid || !Number.isInteger(x) || !Number.isInteger(z) || x < 0 || z < 0 || x * TILE >= grid.res || z * TILE >= grid.res) return false
  const { width, height } = sizeOf(grid, x, z)
  if (mask.length !== Math.ceil((width * height) / 8)) return false
  let count = 0
  for (let i = 0; i < width * height; i++) if (has(mask, i)) count++
  return data.length === count * grid.channels && data.constructor === grid.data.constructor
}
