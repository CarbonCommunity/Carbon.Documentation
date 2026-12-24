import { copyCells, putCells, squareOf } from './cells'
import type { Grid, GridName, Grids, Rect } from './grids'

const TILE = 64

interface Tile {
  grid: GridName
  x: number
  z: number
  /** The other side of the step: how it was before while the step is done, and how it came out while it is undone. */
  data: Grid['data']
}

export interface TileChange {
  tiles: Tile[]
  bytes: number
}

/** Remembers what a stroke changes, in squares: `touch` keeps a square as it is before the first change to it. */
export class TileRecorder {
  private readonly tiles = new Map<string, Tile>()
  private readonly changed: TileChange = { tiles: [], bytes: 0 }

  constructor(private readonly grids: Grids) {}

  touch(name: GridName, { x0, z0, x1, z1 }: Rect) {
    for (let z = z0 >> 6; z <= z1 >> 6; z++) {
      for (let x = x0 >> 6; x <= x1 >> 6; x++) {
        const key = `${name}|${x}|${z}`
        if (!this.tiles.has(key)) this.tiles.set(key, { grid: name, x, z, data: copyCells(this.grids[name], squareOf(this.grids[name], x, z, TILE)) })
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
    return tile.data[(channel * height + (z & 63)) * width + (x & 63)]
  }

  /** The squares that came out different. */
  done(): TileChange | null {
    for (const _ of this.finishing());
    return this.changed.tiles.length ? this.changed : null
  }

  /** The same with breaks, telling what changed on the way. `done` has nothing left to do then. */
  *finishing(onChange?: (name: GridName, rect: Rect) => void) {
    for (const [key, tile] of this.tiles) {
      this.tiles.delete(key)
      const grid = this.grids[tile.grid]
      if (isChanged(grid, tile)) {
        this.changed.tiles.push(tile)
        this.changed.bytes += tile.data.byteLength
        onChange?.(tile.grid, squareOf(grid, tile.x, tile.z, TILE))
      }
      yield
    }
  }
}

function isChanged(grid: Grid, { x, z, data: before }: Tile) {
  const { res, channels, data } = grid
  const { x0, z0, x1, z1 } = squareOf(grid, x, z, TILE)
  let i = 0
  for (let c = 0; c < channels; c++) {
    for (let row = z0; row <= z1; row++) {
      const at = (c * res + row) * res
      for (let cell = at + x0; cell <= at + x1; cell++) if (data[cell] !== before[i++]) return true
    }
  }
  return false
}

/** Trades the squares with what is in the grids: undoes the change if it is done, and does it again if it isn't. Calls back with what changed. */
export function swapTiles(grids: Grids, change: TileChange, onChange: (name: GridName, rect: Rect) => void) {
  for (const tile of change.tiles) {
    const grid = grids[tile.grid]
    const rect = squareOf(grid, tile.x, tile.z, TILE)
    const now = copyCells(grid, rect)
    putCells(grid, rect, tile.data)
    tile.data = now
    onChange(tile.grid, rect)
  }
}

// ---------- Others who edit the same map ----------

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

/** What a step did to the ground, right after it was done or undone. */
export function cellsOf(grids: Grids, { tiles }: TileChange): CellChange[] {
  return tiles.flatMap(({ grid: name, x, z, data: other }) => {
    const grid = grids[name]
    const now = copyCells(grid, squareOf(grid, x, z, TILE))
    const count = now.length / grid.channels
    const mask = new Uint8Array(Math.ceil(count / 8))
    const cells: number[] = []
    for (let i = 0; i < count; i++) {
      let at = i
      while (at < now.length && now[at] === other[at]) at += count
      if (at >= now.length) continue
      mask[i >> 3] |= 1 << (i & 7)
      cells.push(i)
    }
    if (!cells.length) return []
    const data = new (now.constructor as new (length: number) => Grid['data'])(cells.length * grid.channels)
    let at = 0
    for (let c = 0; c < grid.channels; c++) for (const i of cells) data[at++] = now[c * count + i]
    return { grid: name, x, z, mask, data }
  })
}

/**
 * Puts in cells from someone else, but for those that are also in `held`. The steps get them too: undoing one of
 * them then leaves these cells as they are.
 */
export function takeCells(grids: Grids, changes: CellChange[], held: CellChange[], steps: TileChange[], onChange: (name: GridName, rect: Rect) => void) {
  if (!changes.length) return
  const idOf = (x: { grid: GridName; x: number; z: number }) => `${x.grid}|${x.x}|${x.z}`
  const wanted = new Set(changes.map(idOf))
  const known = new Map<string, Tile[]>()
  for (const { tiles } of steps) {
    for (const tile of tiles) {
      const id = idOf(tile)
      if (!wanted.has(id)) continue
      if (known.has(id)) known.get(id)!.push(tile)
      else known.set(id, [tile])
    }
  }
  for (const change of changes) {
    const { grid: name, x, z, mask, data } = change
    const grid = grids[name]
    const { width, height } = sizeOf(grid, x, z)
    const count = width * height
    const kept = held.filter((o) => idOf(o) === idOf(change))
    const tiles = known.get(idOf(change)) ?? []
    const cells = data.length / grid.channels
    let at = 0
    for (let i = 0; i < count; i++) {
      if (!has(mask, i)) continue
      const from = at++
      if (kept.some((o) => has(o.mask, i))) continue
      const to = (z * TILE + Math.floor(i / width)) * grid.res + x * TILE + (i % width)
      for (let c = 0; c < grid.channels; c++) {
        const value = data[c * cells + from]
        grid.data[c * grid.res * grid.res + to] = value
        for (const tile of tiles) tile.data[c * count + i] = value
      }
    }
    onChange(name, squareOf(grid, x, z, TILE))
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
