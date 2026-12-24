import type { FileMap } from '../format/world-file'

/** The terrain of a map spans this much height, with the sea level at 0. */
export const FLOOR = -500
export const HEIGHT = 1000
export const SPLATS = 8
export const BIOME_COUNT = 5
const UNIT = 32766

export const shortOf = (height: number) => Math.min(32767, Math.max(-32768, Math.trunc(((height - FLOOR) / HEIGHT) * UNIT + 0.5)))
export const heightOf = (short: number) => FLOOR + (short / UNIT) * HEIGHT

export type GridName = 'height' | 'water' | 'splat' | 'biome' | 'topology' | 'alpha'
export const GRID_NAMES: GridName[] = ['height', 'water', 'splat', 'biome', 'topology', 'alpha']

export interface Grid {
  name: GridName
  /** Cells along each side. */
  res: number
  /** Layers, one after the other in the data. */
  channels: number
  data: Int16Array | Uint8Array | Int32Array
}

export type Grids = Record<GridName, Grid>

const KINDS = { height: Int16Array, water: Int16Array, splat: Uint8Array, biome: Uint8Array, topology: Int32Array, alpha: Uint8Array }
export const emptyGrid = (name: GridName, res: number, channels: number): Grid => ({ name, res, channels, data: new KINDS[name](res * res * channels) })

const isPower = (value: number) => (value & (value - 1)) === 0
const nextPower = (value: number) => 2 ** Math.ceil(Math.log2(value))
const closestPower = (value: number) => {
  const next = nextPower(value)
  return isPower(value) || next - value < value - next / 2 ? next : next / 2
}

/** The sizes the game gives the grids of a map. */
export const heightResFor = (size: number) => Math.min(4096, closestPower(size)) + 1
export const splatResFor = (size: number) => Math.min(2048, nextPower(Math.trunc(size * 0.5)))

export function emptyGrids(size: number, heights = heightResFor(size), splat = splatResFor(size)): Grids {
  const cells = splat * splat
  return {
    height: { name: 'height', res: heights, channels: 1, data: new Int16Array(heights * heights) },
    water: { name: 'water', res: heights, channels: 1, data: new Int16Array(heights * heights).fill(shortOf(0)) },
    splat: { name: 'splat', res: splat, channels: SPLATS, data: new Uint8Array(cells * SPLATS) },
    biome: { name: 'biome', res: splat, channels: BIOME_COUNT, data: new Uint8Array(cells * BIOME_COUNT) },
    topology: { name: 'topology', res: splat, channels: 1, data: new Int32Array(cells) },
    alpha: { name: 'alpha', res: splat, channels: 1, data: new Uint8Array(cells).fill(255) },
  }
}

const shorts = (bytes: Uint8Array) => (bytes.byteOffset % 2 ? new Int16Array(bytes.slice().buffer) : new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1))
const ints = (bytes: Uint8Array) => (bytes.byteOffset % 4 ? new Int32Array(bytes.slice().buffer) : new Int32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2))

/** Takes the grids out of a file. What this editor doesn't know stays in `rest`, to be saved as it was. */
export function gridsOf(maps: FileMap[], size: number): { grids: Grids; rest: FileMap[] } {
  const byName = new Map(maps.map((x) => [x.name, x.data]))
  const terrain = byName.get('terrain') ?? byName.get('height')
  if (!terrain?.length) throw new Error('This map has no terrain in it.')
  const grids = {} as Grids
  const square = (name: GridName, count: number, channels: number) => {
    const res = Math.round(Math.sqrt(count / channels))
    if (res * res * channels !== count) throw new Error(`The “${name}” part of this map has a size that makes no sense.`)
    return res
  }
  const heights = shorts(terrain)
  grids.height = { name: 'height', res: square('height', heights.length, 1), channels: 1, data: heights }
  const water = byName.get('water')
  if (water?.length) grids.water = { name: 'water', res: square('water', water.length / 2, 1), channels: 1, data: shorts(water) }
  else grids.water = { name: 'water', res: grids.height.res, channels: 1, data: new Int16Array(heights.length).fill(shortOf(0)) }
  const splat = byName.get('splat')
  if (splat?.length) grids.splat = { name: 'splat', res: square('splat', splat.length, SPLATS), channels: SPLATS, data: splat }
  else grids.splat = { name: 'splat', res: splatResFor(size), channels: SPLATS, data: new Uint8Array(splatResFor(size) ** 2 * SPLATS) }
  const { res } = grids.splat
  const cells = res * res
  const biome = byName.get('biome')
  // Maps from before the jungle have four biomes. The game wants all five.
  const channels = biome ? (Number.isInteger(Math.sqrt(biome.length / BIOME_COUNT)) ? BIOME_COUNT : 4) : BIOME_COUNT
  if (biome?.length) {
    const all = new Uint8Array((biome.length / channels) * BIOME_COUNT)
    all.set(biome)
    grids.biome = { name: 'biome', res: square('biome', biome.length, channels), channels: BIOME_COUNT, data: channels === BIOME_COUNT ? biome : all }
  } else {
    const data = new Uint8Array(cells * BIOME_COUNT)
    data.fill(255, cells, cells * 2)
    grids.biome = { name: 'biome', res, channels: BIOME_COUNT, data }
  }
  const topology = byName.get('topology')
  if (topology?.length) grids.topology = { name: 'topology', res: square('topology', topology.length / 4, 1), channels: 1, data: ints(topology) }
  else grids.topology = { name: 'topology', res, channels: 1, data: new Int32Array(cells) }
  const alpha = byName.get('alpha')
  if (alpha?.length) grids.alpha = { name: 'alpha', res: square('alpha', alpha.length, 1), channels: 1, data: alpha }
  else grids.alpha = { name: 'alpha', res, channels: 1, data: new Uint8Array(cells).fill(255) }
  const known = new Set(['terrain', ...GRID_NAMES])
  return { grids, rest: maps.filter((x) => !known.has(x.name)) }
}

const bytesOf = ({ data }: Grid) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

/** In the order the game writes them. It reads the ground twice: as `terrain` and as `height`. */
export function mapsOf(grids: Grids, rest: FileMap[]): FileMap[] {
  const height = bytesOf(grids.height)
  return [
    { name: 'terrain', data: height },
    { name: 'height', data: height },
    ...(['splat', 'biome', 'topology', 'alpha', 'water'] as const).map((name) => ({ name, data: bytesOf(grids[name]) })),
    ...rest,
  ]
}

/** Cells x0 to x1 and z0 to z1, the last ones included. */
export interface Rect {
  x0: number
  z0: number
  x1: number
  z1: number
}

export const join = (a: Rect | null, b: Rect): Rect => (a ? { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) } : { ...b })
export const wholeOf = ({ res }: Grid): Rect => ({ x0: 0, z0: 0, x1: res - 1, z1: res - 1 })
