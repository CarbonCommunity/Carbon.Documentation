import type { MapDocument } from '../model/document'
import { type Grids, heightOf, type Rect, shortOf } from '../model/grids'
import { T } from '../model/layers'

/** The game only has the sea where the topology says Ocean, so land that goes under it needs that, and land that comes up must lose it. */
const SEA = T.Ocean | T.Offshore
/** The game has water with either of these. */
const HAS_SEA = T.Ocean | T.Oceanside
/** What the sea never runs into by itself: these have water of their own. */
const OTHER_WATER = T.River | T.Lake
const ZERO = shortOf(0)
/** Only on land. */
const ON_LAND = T.Field | T.Cliff | T.Summit | T.Beachside | T.Beach | T.Forest | T.Forestside | T.Cliffside | T.Mountain | T.Hilltop | T.Mainland | T.Decor | T.Clutter
/** One of these is needed to build and for things to grow. */
const KINDS = T.Field | T.Cliff | T.Beach | T.Beachside | T.Forest | T.Forestside | T.Swamp | T.Monument | T.Road | T.Rail

/** Where the ground under the middle of each topology cell is in the heights. */
function heightsUnder({ height, topology }: Grids) {
  const step = (height.res - 1) / topology.res
  return { at: (cell: number) => ((cell + 0.5) * step) | 0, res: topology.res, bits: topology.data as Int32Array }
}

/** Every cell the sea runs into from these, as long as `isOpen` lets it. */
function flood(res: number, from: number[], isOpen: (i: number) => boolean, seen: Uint8Array) {
  const found: number[] = []
  const left: number[] = []
  const reach = (i: number) => {
    if (seen[i] || !isOpen(i)) return
    seen[i] = 1
    found.push(i)
    left.push(i)
  }
  from.forEach(reach)
  for (let i = left.pop(); i !== undefined; i = left.pop()) {
    const x = i % res
    if (x > 0) reach(i - 1)
    if (x < res - 1) reach(i + 1)
    if (i >= res) reach(i - res)
    if (i < res * (res - 1)) reach(i + res)
  }
  return found
}

/** Changes the topology of single cells, as part of the step that is open or as one of its own. */
function change(document: MapDocument, name: string, cells: number[], to: (bits: number) => number) {
  if (!cells.length) return
  const { topology } = document.grids
  const { res, data } = topology
  const area: Rect = { x0: res, z0: res, x1: 0, z1: 0 }
  for (const i of cells) {
    const x = i % res
    const z = (i / res) | 0
    area.x0 = Math.min(area.x0, x)
    area.x1 = Math.max(area.x1, x)
    area.z0 = Math.min(area.z0, z)
    area.z1 = Math.max(area.z1, z)
  }
  document.edit(name, () => {
    document.touch('topology', area)
    for (const i of cells) data[i] = to(data[i])
    document.touched('topology', area)
  })
}

const toSea = (bits: number) => (bits & ~ON_LAND) | T.Ocean
const toLand = (bits: number) => ((bits &= ~SEA), bits & KINDS ? bits : bits | T.Field)

/** Call in the step that shaped the land, with where it did (m): what went below the sea becomes sea where that can get to it, and what came out of it becomes land. `sparesMonuments` leaves alone what belongs to one. */
export function moveCoast(document: MapDocument, area: { x0: number; z0: number; x1: number; z1: number }, sparesMonuments = false) {
  const { at, res, bits } = heightsUnder(document.grids)
  const { data, res: heightRes } = document.grids.height
  const { size } = document
  const cellOf = (m: number) => Math.min(res - 1, Math.max(0, Math.floor((m / size + 0.5) * res)))
  const risen: number[] = []
  const sunk: number[] = []
  for (let z = cellOf(area.z0); z <= cellOf(area.z1); z++) {
    for (let x = cellOf(area.x0); x <= cellOf(area.x1); x++) {
      const [hx, hz] = [at(x), at(z)]
      const isLow = data[hz * heightRes + hx] < ZERO
      if (isLow === document.before('height', hx, hz) < ZERO) continue
      const i = z * res + x
      if (sparesMonuments && bits[i] & T.Monument) continue
      if (isLow) sunk.push(i)
      else if (bits[i] & SEA) risen.push(i)
    }
  }
  change(document, 'Shape the coast', risen, toLand)
  // What was dug earlier fills up too, once there is a way for the sea.
  const seen = new Uint8Array(sunk.length ? res * res : 0)
  // What was already below a monument is a room, not the sea.
  const isNew = new Uint8Array(seen.length)
  for (const i of sunk) isNew[i] = 1
  const isDry = (i: number) => !(bits[i] & (OTHER_WATER | T.Ocean)) && (!(bits[i] & T.Monument) || !!isNew[i]) && data[at((i / res) | 0) * heightRes + at(i % res)] < ZERO
  const isSea = (i: number) => {
    const x = i % res
    const z = (i / res) | 0
    if (x === 0 || z === 0 || x === res - 1 || z === res - 1) return true
    return [i - 1, i + 1, i - res, i + res].some((k) => bits[k] & T.Ocean && data[at((k / res) | 0) * heightRes + at(k % res)] < ZERO)
  }
  const wet: number[] = []
  for (const i of sunk) {
    if (seen[i]) continue
    const pool = flood(res, [i], isDry, seen)
    if (pool.some(isSea)) for (const k of pool) wet.push(k)
  }
  change(document, 'Shape the coast', wet, toSea)
}

export interface SeaFaults {
  /** The sea gets there, but the topology doesn't have it. */
  unmarked: number[]
  /** Land that counts as sea. */
  dry: number[]
  /** Below the sea, without a way for it to get there and without other water. */
  hollow: number[]
}

/** More than this below or above the sea, a cell is clearly on that side (m). The rest are only edges. */
const CLEAR_BELOW = shortOf(-1)
const CLEAR_ABOVE = shortOf(2)

/** Where the heights and the topology don't agree about the sea. */
export async function findSeaFaults(grids: Grids, breathe: () => Promise<void> | undefined = () => undefined): Promise<SeaFaults> {
  const { at, res, bits } = heightsUnder(grids)
  const { height, water, alpha } = grids
  const under = new Int16Array(res * res)
  const from: number[] = []
  const dry: number[] = []
  for (let z = 0, i = 0; z < res; z++) {
    if (!(z & 31)) await breathe()
    const row = at(z) * height.res
    for (let x = 0; x < res; x++, i++) {
      const high = (under[i] = height.data[row + at(x)])
      if (high < ZERO) {
        if (bits[i] & T.Ocean || x === 0 || z === 0 || x === res - 1 || z === res - 1) from.push(i)
      } else if (high > CLEAR_ABOVE && bits[i] & T.Ocean && !(bits[i] & T.Monument)) dry.push(i)
    }
  }
  const seen = new Uint8Array(res * res)
  const reached = flood(res, from, (i) => under[i] < ZERO && (!!(bits[i] & T.Ocean) || !(bits[i] & (OTHER_WATER | T.Monument))), seen)
  await breathe()
  const unmarked = reached.filter((i) => !(bits[i] & HAS_SEA))
  const hollow: number[] = []
  const waterStep = (water.res - 1) / res
  const holeStep = alpha.res / res
  for (let i = 0; i < under.length; i++) {
    if (under[i] >= ZERO || seen[i] || bits[i] & (OTHER_WATER | HAS_SEA | T.Monument)) continue
    const x = (i % res) + 0.5
    const z = ((i / res) | 0) + 0.5
    const surface = water.data[((z * waterStep) | 0) * water.res + ((x * waterStep) | 0)]
    // As high as the sea it says nothing: that is what it is everywhere without lakes and rivers.
    if (surface > ZERO + 3 || !alpha.data[((z * holeStep) | 0) * alpha.res + ((x * holeStep) | 0)]) continue
    hollow.push(i)
  }
  /** Slivers along the shore are everywhere, also in the game's own maps. */
  const isClear = (i: number) => under[i] < CLEAR_BELOW
  return { unmarked: unmarked.some(isClear) ? unmarked : [], dry, hollow: hollow.some(isClear) ? hollow : [] }
}

/** How much of them is well below the sea (m²), and where that is. */
export function measured(document: MapDocument, cells: number[], isBelow = true) {
  const { at, res } = heightsUnder(document.grids)
  const { height } = document.grids
  const { size } = document
  const high = (i: number) => height.data[at((i / res) | 0) * height.res + at(i % res)]
  const clear = isBelow ? cells.filter((i) => high(i) < CLEAR_BELOW) : cells
  const every = Math.max(1, Math.ceil(clear.length / 12))
  const places = clear.filter((_, k) => k % every === 0).map((i): [number, number, number] => [(((i % res) + 0.5) / res - 0.5) * size, heightOf(high(i)), ((((i / res) | 0) + 0.5) / res - 0.5) * size])
  return { area: clear.length * (size / res) ** 2, places }
}

/** For land that is still being made: the sea goes everywhere it can get to. */
export async function fillSea(grids: Grids) {
  const { data } = grids.topology
  for (const i of (await findSeaFaults(grids)).unmarked) data[i] = toSea(data[i])
}

/** Looks again first: the map can have changed since the check. */
export async function mendSea(document: MapDocument, fault: keyof SeaFaults) {
  const cells = (await findSeaFaults(document.grids))[fault]
  if (fault === 'dry') change(document, 'Take the sea off the land', cells, toLand)
  else change(document, 'Mark the sea', cells, toSea)
}

/** Whether the topology has water at a place: the sea, a river or a lake. */
export const WATERS = T.Ocean | T.River | T.Lake
