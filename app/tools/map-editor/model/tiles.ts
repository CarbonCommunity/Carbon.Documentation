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
