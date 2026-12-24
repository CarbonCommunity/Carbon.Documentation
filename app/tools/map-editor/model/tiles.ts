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
  private readonly changed: TileChange = { tiles: [], bytes: 0 }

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
    for (const _ of this.finishing());
    return this.changed.tiles.length ? this.changed : null
  }

  /** The same with breaks, telling what changed on the way. `done` has nothing left to do then. */
  *finishing(onChange?: (name: GridName, rect: Rect) => void) {
    for (const [key, tile] of this.tiles) {
      this.tiles.delete(key)
      const after = copy(this.grids[tile.grid], tile.x, tile.z)
      if (after.some((value, i) => value !== tile.before[i])) {
        tile.after = after
        this.changed.tiles.push(tile)
        this.changed.bytes += after.byteLength * 2
        onChange?.(tile.grid, areaOf(this.grids[tile.grid], tile))
      }
      yield
    }
  }
}

const areaOf = ({ res }: Grid, { x, z }: Tile): Rect => ({ x0: x * TILE, z0: z * TILE, x1: Math.min(res, (x + 1) * TILE) - 1, z1: Math.min(res, (z + 1) * TILE) - 1 })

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

/** Puts the squares back the way they were before, or after. Calls back with what changed. */
export function applyTiles(grids: Grids, change: TileChange, isUndo: boolean, onChange: (name: GridName, rect: Rect) => void) {
  for (const tile of change.tiles) {
    const { res, channels, data } = grids[tile.grid]
    const from = (isUndo ? tile.before : tile.after)!
    const x0 = tile.x * TILE
    const z0 = tile.z * TILE
    const width = Math.min(TILE, res - x0)
    const height = Math.min(TILE, res - z0)
    for (let c = 0; c < channels; c++) {
      for (let z = 0; z < height; z++) data.set(from.subarray((c * height + z) * width, (c * height + z + 1) * width), (c * res + z0 + z) * res + x0)
    }
    onChange(tile.grid, { x0, z0, x1: x0 + width - 1, z1: z0 + height - 1 })
  }
}
