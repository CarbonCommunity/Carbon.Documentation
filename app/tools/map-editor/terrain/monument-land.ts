import type { PrefabStamp } from '../../rust-files/world-rules'
import { between, digsAsFarAs, Ground, HalfReader, VectorReader } from '../generate/ground'
import { copyCells, putCells } from '../model/cells'
import type { MapDocument } from '../model/document'
import { type Grid, type GridName, heightOf, type Rect, shortOf } from '../model/grids'
import { T } from '../model/layers'
import type { MapObject } from '../model/objects'
import { cellsUnder } from './brush'
import { moveCoast } from './coast'
import { closestKnown, fillGaps } from './roadbed-move'

/** What can come with a monument, each a picture of its own in the game's files. */
export const LAND_PARTS = ['height', 'splat', 'biome', 'topology', 'alpha'] as const
export type LandPart = (typeof LAND_PARTS)[number]
export type LandParts = Record<LandPart, boolean>

export type Standing = { object: Pick<MapObject, 'position' | 'rotation'> & { key?: number }; stamp: PrefabStamp }

/** Which parts a stamp has. */
export const partsIn = (stamp: PrefabStamp) => LAND_PARTS.filter((x) => (x === 'splat' ? stamp.splat0 && stamp.splat1 && stamp.splatMask & 255 : x === 'biome' ? stamp.biome && stamp.biomeMask & 31 : stamp[x]))

/** Only what is wanted of it. */
export function onlyParts(stamp: PrefabStamp, parts?: LandParts): PrefabStamp {
  if (!parts || LAND_PARTS.every((x) => parts[x])) return stamp
  const { height, splat, biome, topology, alpha } = parts
  return { ...stamp, ...(!height && { height: undefined, blend: undefined }), ...(!splat && { splat0: undefined, splat1: undefined, cliffSplat: false }), ...(!biome && { biome: undefined }), ...(!topology && { topology: undefined }), ...(!alpha && { alpha: undefined }) }
}

/** The land that comes with a monument can only be turned. */
export const fitsLand = ({ rotation, scale }: Pick<MapObject, 'rotation' | 'scale'>) => [rotation[0], rotation[2]].every((x) => Math.min(x, 360 - x) < 0.1 && x > -0.1) && scale.every((x) => Math.abs(x - 1) < 0.01)

/** How far from where it stands its land goes. */
export function reachOfLand(stamp: PrefabStamp) {
  const { extents, offset, radius } = stamp
  return Math.max(digsAsFarAs(stamp), Math.hypot(extents[0], extents[2], radius) + Math.hypot(offset[0], offset[2]), radius * Math.SQRT2) + 4
}

interface Cells {
  grid: GridName
  rect: Rect
  data: Grid['data']
}

/** What a monument did to the land: how that was before, and how it came out. */
interface Laid {
  key: number
  pose: string
  cells: (Cells & { after: Grid['data'] })[]
}

const poseOf = ({ position, rotation }: Standing['object']) => [...position, rotation[1]].join()

function rectsOf(document: MapDocument, { object: { position: [x, , z] }, stamp }: Standing) {
  const reach = reachOfLand(stamp)
  return partsIn(stamp).flatMap((grid) => {
    const rect = cellsUnder(document.grids[grid], document.size, x, z, reach)
    return rect ? [{ grid, rect }] : []
  })
}

const copy = (document: MapDocument, rects: { grid: GridName; rect: Rect }[]): Cells[] => rects.map(({ grid, rect }) => ({ grid, rect, data: copyCells(document.grids[grid], rect) }))
const put = (document: MapDocument, cells: Cells[]) => cells.forEach(({ grid, rect, data }) => putCells(document.grids[grid], rect, data))

// ---------- The land from before ----------

/** The most monuments whose land is remembered. */
const MOST_LAID = 60
const memories = new WeakMap<MapDocument, Laid[]>()

/** What is known of the land under a monument that was shaped here. After undoing it is an earlier one that counts. */
export function laidUnder(document: MapDocument, object: Standing['object']): Laid | null {
  const own = memories.get(document)?.filter((x) => x.key === object.key) ?? []
  return own.findLast((x) => x.pose === poseOf(object)) ?? own.at(-1) ?? null
}

/** Gives back the land from before, but for what was changed since. */
function takeOut(document: MapDocument, { cells }: Laid) {
  for (const { grid, rect, data: before, after } of cells) {
    const { res, channels, data } = document.grids[grid]
    const width = rect.x1 - rect.x0 + 1
    const count = before.length / channels
    for (let k = 0; k < count; k++) {
      const i = (rect.z0 + Math.floor(k / width)) * res + rect.x0 + (k % width)
      let isSame = true
      let isOther = false
      for (let c = 0; c < channels && isSame; c++) {
        isSame = data[c * res * res + i] === after[c * count + k]
        isOther ||= before[c * count + k] !== after[c * count + k]
      }
      if (isSame && isOther) for (let c = 0; c < channels; c++) data[c * res * res + i] = before[c * count + k]
    }
  }
}

/** Metres the ground may be off and still be the monument's own. */
const SLACK = 1.5
/** What only belongs to the monument. */
const OWN = T.Monument | T.Building | T.Road | T.Roadside | T.Rail | T.Railside

/**
 * The land under a monument that was there when the map was opened. What it covered is made up from what is around it.
 * Null when the land there isn't the monument's own, as then it's none of its business.
 */
export function guessUnder(document: MapDocument, { object, stamp }: Standing): Laid | null {
  const { height, blend, splat0, splat1, topology, alpha, biome, size, extents, offset, fade } = stamp
  if (!height) return null
  const { grids, size: world } = document
  const [x, y, z] = object.position
  const radius = stamp.radius || extents[0]
  const angle = (object.rotation[1] * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const middle = [x + cos * offset[0] + sin * offset[2], z - sin * offset[0] + cos * offset[2]]

  /** Every cell of a grid around it, with where that is on the monument's pictures. */
  const look = (grid: GridName) => {
    const rect = cellsUnder(grids[grid], world, x, z, reachOfLand(stamp))
    if (!rect) return null
    const { res } = grids[grid]
    const width = rect.x1 - rect.x0 + 1
    const rows = rect.z1 - rect.z0 + 1
    const at = (cell: number) => (grid === 'height' ? cell / (res - 1) : (cell + 0.5) / res) * world - world / 2
    const after = copyCells(grids[grid], rect)
    return {
      cells: { grid, rect, data: after.slice(), after },
      width,
      rows,
      each(run: (k: number, u: number, v: number, far: number) => void) {
        for (let k = 0; k < width * rows; k++) {
          const dx = at(rect.x0 + (k % width)) - middle[0]
          const dz = at(rect.z0 + Math.floor(k / width)) - middle[1]
          const [lx, lz] = [cos * dx - sin * dz, sin * dx + cos * dz]
          run(k, (lx + extents[0]) / size[0], (lz + extents[2]) / size[2], Math.hypot(lx, lz))
        }
      },
    }
  }

  const out: Laid['cells'] = []
  const land = look('height')
  if (!land) return null
  const heights = new HalfReader(height)
  const strength = blend && new VectorReader(blend)
  const values = Float32Array.from(land.cells.after, heightOf)
  const known = new Uint8Array(values.length).fill(1)
  let covered = 0
  let own = 0
  land.each((k, u, v, far) => {
    const amount = strength ? (u < 0 || v < 0 || u > 1 || v > 1 ? 0 : strength.at(u, v, 3)) : between(radius, radius - fade, far)
    if (amount <= 0) return
    const share = amount * amount * (3 - 2 * amount)
    const wanted = y + offset[1] + heights.at(u, v) * size[1]
    if (share <= 0.5) return void (values[k] = (values[k] - wanted * share) / (1 - share))
    const isOwn = Math.abs(values[k] - wanted) < SLACK + (1 - share) * 40
    if (share > 0.95) {
      covered++
      if (isOwn) own++
    }
    if (isOwn) known[k] = 0
  })
  if (own < covered * 0.6 || own < 12) return null
  fillGaps(values, known, land.width, land.rows)
  values.forEach((value, k) => (land.cells.data[k] = shortOf(value)))
  out.push(land.cells)

  const mixed = (grid: 'splat' | 'biome', covers: (u: number, v: number) => number) => {
    const part = look(grid)
    if (!part) return
    const { channels } = grids[grid]
    const { data } = part.cells
    const count = data.length / channels
    const isKnown = new Uint8Array(count).fill(1)
    part.each((k, u, v, far) => {
      if (between(radius, radius - fade, far) * covers(u, v) > 0.2) isKnown[k] = 0
    })
    if (!isKnown.includes(1)) return
    const layers = Array.from({ length: channels }, (_, c) => {
      const layer = Float32Array.from(data.subarray(c * count, (c + 1) * count))
      fillGaps(layer, isKnown, part.width, part.rows, 3)
      return layer
    })
    for (let k = 0; k < count; k++) {
      if (isKnown[k]) continue
      let sum = 0
      let most = 0
      for (let c = 0; c < channels; c++) {
        sum += data[c * count + k] = Math.floor(layers[c][k])
        if (layers[c][k] > layers[most][k]) most = c
      }
      data[most * count + k] += 255 - sum
    }
    out.push(part.cells)
  }
  if (splat0 && splat1 && stamp.splatMask & 255) {
    const pictures = [new VectorReader(splat0), new VectorReader(splat1)]
    mixed('splat', (u, v) => {
      let sum = 0
      for (let c = 0; c < 8; c++) if (stamp.splatMask & (1 << c)) sum += pictures[c >> 2].at(u, v, c & 3)
      return Math.min(1, sum)
    })
  }
  if (biome && stamp.biomeMask & 31) mixed('biome', () => 1)

  const marks = topology && look('topology')
  if (marks) {
    const bits = new VectorReader(topology)
    const { data } = marks.cells
    const isKnown = new Uint8Array(data.length).fill(1)
    marks.each((k, u, v) => {
      const part = u < 0 || v < 0 || u > 1 || v > 1 ? 0 : bits.bitsAt(u, v) & stamp.topologyMask
      if (part && (data[k] & part) === part) isKnown[k] = 0
    })
    if (isKnown.includes(1)) {
      const from = closestKnown(isKnown, marks.width, marks.rows)
      isKnown.forEach((x, k) => {
        if (!x) data[k] = marks.cells.after[from[k]] & ~OWN
      })
      out.push(marks.cells)
    }
  }
  const holes = alpha && look('alpha')
  if (holes) {
    const picture = new VectorReader(alpha)
    holes.each((k, u, v, far) => {
      if (far < radius && picture.at(u, v, 3) < 0.9) holes.cells.data[k] = 255
    })
    out.push(holes.cells)
  }
  return { key: object.key ?? 0, pose: poseOf(object), cells: out }
}

// ---------- Seeing it before it is done ----------

const NO_PAINT = { splat0: undefined, splat1: undefined, cliffSplat: false, biome: undefined, topology: undefined, alpha: undefined }

/** Land as it would be with monuments somewhere else. The map itself only has it for moments nobody else can look. */
export class LandTrial {
  private readonly ground: Ground
  private shown: Cells[] = []
  /** The land without the monuments, until the map changes. */
  private cleared: Cells[] | null = null

  /** `old` is what the monuments leave behind. */
  constructor(private readonly document: MapDocument, private readonly old: Laid[] = []) {
    this.ground = new Ground(document.grids, document.size)
  }

  get rects(): { grid: GridName; rect: Rect }[] {
    return this.shown
  }

  /** The map changed, so it can't go by what it knows. */
  forget() {
    this.cleared = null
  }

  private clear(isQuick = false) {
    const { document, old } = this
    if (!this.cleared) {
      const cells = old.flatMap((x) => x.cells)
      const now = copy(document, cells)
      for (const x of old) takeOut(document, x)
      this.cleared = copy(document, cells)
      put(document, now)
    }
    put(document, isQuick ? this.cleared.filter((x) => x.grid === 'height') : this.cleared)
  }

  /** `isQuick` only does the heights, and leaves the rest the way it was shown last. */
  show(list: Standing[], isQuick = false) {
    const { document, old } = this
    const all = [...old.flatMap((x) => x.cells), ...list.flatMap((x) => rectsOf(document, x))]
    const rects = isQuick ? all.filter((x) => x.grid === 'height') : all
    const now = copy(document, rects)
    try {
      this.clear(isQuick)
      for (const { object: { position: [x, y, z], rotation }, stamp } of list) this.ground.stamp(isQuick ? { ...stamp, ...NO_PAINT } : stamp, x, y, z, rotation[1])
      this.shown = [...(isQuick ? this.shown.filter((x) => x.grid !== 'height') : []), ...copy(document, rects)]
    } finally {
      put(document, now)
    }
  }

  /** Runs something with the heights the land has without the monuments. */
  without<X>(run: () => X): X {
    const { document, old } = this
    if (!old.length) return run()
    const now = copy(document, old.flatMap((x) => x.cells).filter((x) => x.grid === 'height'))
    try {
      this.clear(true)
      return run()
    } finally {
      put(document, now)
    }
  }

  /** Runs something as if it were done. */
  within(run: () => void) {
    const now = copy(this.document, this.shown)
    try {
      put(this.document, this.shown)
      run()
    } finally {
      put(this.document, now)
    }
  }
}

// ---------- Doing it ----------

/** Rows of cells that are kept for undoing in one go: as many as the squares that undoing works with. */
const BAND = 64
export const bandsOf = (rect: Rect | null) => (!rect ? [] : Array.from({ length: (rect.z1 >> 6) - (rect.z0 >> 6) + 1 }, (_, i): Rect => ({ ...rect, z0: Math.max(rect.z0, ((rect.z0 >> 6) + i) * BAND), z1: Math.min(rect.z1, ((rect.z0 >> 6) + i + 1) * BAND - 1) })))

/** Everything that stands on the land there, with how high over it, to go along when it moves. Other monuments stay where they are. */
export function standingAround(document: MapDocument, areas: { x: number; z: number; reach: number }[], without: ReadonlySet<number | undefined>) {
  const out: { key: number; over: number }[] = []
  for (const { key, position: [x, y, z], category } of document.objects.values()) {
    if (category === 'Monument' || without.has(key) || !areas.some((a) => Math.abs(x - a.x) <= a.reach && Math.abs(z - a.z) <= a.reach)) continue
    const over = y - document.heightAt(x, z)
    // What hangs in the air or is deep under the ground isn't standing on it.
    if (Math.abs(over) < 6) out.push({ key, over })
  }
  return out
}

/** Puts them back on the land. */
export function standAgain(document: MapDocument, around: { key: number; over: number }[]) {
  const moved = around.flatMap(({ key, over }): MapObject[] => {
    const object = document.objects.get(key)
    if (!object) return []
    const [x, y, z] = object.position
    const next = document.heightAt(x, z) + over
    return Math.abs(next - y) > 0.02 ? [{ ...object, position: [x, next, z] }] : []
  })
  if (moved.length) document.change('objects', moved)
}

/**
 * Puts the land that comes with each monument under it, and gives back what was where it stood before.
 * For a step that is done slowly. `without` are objects that have their place already.
 */
export function* layLand(document: MapDocument, list: Standing[], old: (Laid | null)[], without: Iterable<number> = []) {
  const ground = new Ground(document.grids, document.size)
  const gone = old.filter((x) => x !== null)
  const areas = list.map(({ object: { position: [x, , z] }, stamp }) => ({ x, z, reach: reachOfLand(stamp) }))
  for (const { cells } of gone) {
    const rect = cells.find((x) => x.grid === 'height')?.rect
    if (!rect) continue
    const { res } = document.grids.height
    const [x0, x1, z0, z1] = [rect.x0, rect.x1, rect.z0, rect.z1].map((x) => document.coordinate(x, res))
    areas.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, reach: Math.max(x1 - x0, z1 - z0) / 2 })
  }
  const around = standingAround(document, areas, new Set([...without, ...list.map((x) => x.object.key)]))
  for (const { grid, rect } of [...gone.flatMap((x) => x.cells), ...list.flatMap((x) => rectsOf(document, x))]) {
    for (const band of bandsOf(rect)) {
      document.touch(grid, band)
      yield
    }
  }
  // At once, as half of it would look odd to whoever reads the land in between.
  for (const x of gone) takeOut(document, x)
  yield
  const laid = memories.get(document) ?? []
  memories.set(document, laid)
  const fresh: Laid[] = []
  for (const x of list) {
    const { object: { position: [px, py, pz], rotation, key }, stamp } = x
    const before = copy(document, rectsOf(document, x))
    yield* ground.stamping(stamp, px, py, pz, rotation[1])
    if (key === undefined) continue
    const own = { key, pose: poseOf(x.object), cells: before.map((cells) => ({ ...cells, after: copyCells(document.grids[cells.grid], cells.rect) })) }
    laid.push(own)
    fresh.push(own)
    if (laid.length > MOST_LAID) laid.shift()
    yield
  }
  if (!list.length || list.some((x) => x.stamp.topology)) {
    // The new coast belongs to what the monuments did, else taking them away would leave their marks there.
    const marks = fresh.flatMap((x) => x.cells.filter((cells) => cells.grid === 'topology')).map((cells) => ({ cells, now: copyCells(document.grids.topology, cells.rect) }))
    for (const { x, z, reach } of areas) moveCoast(document, { x0: x - reach, z0: z - reach, x1: x + reach, z1: z + reach }, true)
    for (const { cells, now } of marks) {
      const next = copyCells(document.grids.topology, cells.rect)
      for (let k = 0; k < next.length; k++) if (cells.after[k] === now[k]) cells.after[k] = next[k]
    }
  }
  standAgain(document, around)
}
