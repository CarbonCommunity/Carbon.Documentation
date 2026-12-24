import type { PrefabStamp } from '../../rust-files/world-rules'
import { digsAsFarAs, Ground, HalfReader, VectorReader } from '../generate/ground'
import type { MapDocument } from '../model/document'
import { GRID_NAMES, type GridName, type Rect } from '../model/grids'
import { T } from '../model/layers'
import type { MapObject } from '../model/objects'
import { cellsUnder } from '../terrain/brush'

/** Places looked at along each side of a monument. */
const SIDE = 16

/**
 * How the land lies under a monument, compared to the land that comes with it.
 * `by` is how much higher it is than it should be, `height` where its own ground is, and `isMarked` whether the game knows of it.
 */
export function footingOf(stamp: PrefabStamp, { position: [x, y, z], rotation, scale }: MapObject, document: MapDocument) {
  const { height, blend, topology, size, extents, offset } = stamp
  if (!height || scale.some((v) => Math.abs(v - 1) > 0.01)) return null
  const angle = (rotation[1] * Math.PI) / 180
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  const heights = new HalfReader(height)
  const strength = blend && new VectorReader(blend)
  const bits = topology && stamp.topologyMask & T.Monument ? new VectorReader(topology) : null
  const { res, data } = document.grids.topology
  const radius = (stamp.radius || extents[0]) - stamp.fade
  const off: number[] = []
  const own: number[] = []
  let wanted = 0
  let marked = 0
  for (let j = 0; j < SIDE; j++) {
    for (let i = 0; i < SIDE; i++) {
      const u = (i + 0.5) / SIDE
      const v = (j + 0.5) / SIDE
      const lx = u * size[0] - extents[0]
      const lz = v * size[2] - extents[2]
      const px = x + cos * (lx + offset[0]) + sin * (lz + offset[2])
      const pz = z - sin * (lx + offset[0]) + cos * (lz + offset[2])
      if (Math.abs(px) > document.size / 2 || Math.abs(pz) > document.size / 2) continue
      if (bits && bits.bitsAt(u, v) & T.Monument) {
        wanted++
        if (data[Math.floor((pz / document.size + 0.5) * res) * res + Math.floor((px / document.size + 0.5) * res)] & T.Monument) marked++
      }
      if (strength ? strength.at(u, v, 3) < 0.9 : Math.hypot(lx, lz) > radius) continue
      const should = y + offset[1] + heights.at(u, v) * size[1]
      own.push(should)
      off.push(document.heightAt(px, pz) - should)
    }
  }
  if (off.length < 6) return null
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]
  return { by: middle(off), height: middle(own), isMarked: wanted > 4 ? marked > wanted * 0.25 : undefined }
}

export type Standing = { object: Pick<MapObject, 'position' | 'rotation'>; stamp: PrefabStamp }

function* laying(document: MapDocument, list: Standing[], grids: GridName[], only: (stamp: PrefabStamp) => PrefabStamp) {
  const ground = new Ground(document.grids, document.size)
  for (const { object: { position: [x, y, z], rotation }, stamp } of list) {
    const { extents, offset, radius } = stamp
    const reach = Math.max(digsAsFarAs(stamp), Math.hypot(extents[0], extents[2], radius) + Math.hypot(offset[0], offset[2]), radius * Math.SQRT2) + 4
    for (const grid of grids) {
      for (const rect of bandsOf(cellsUnder(document.grids[grid], document.size, x, z, reach))) {
        document.touch(grid, rect)
        yield
      }
    }
    const around = grids.includes('height') ? standingAround(document, x, z, reach) : []
    yield* ground.stamping(only(stamp), x, y, z, rotation[1])
    const moved = around.flatMap(({ object, over }): MapObject[] => {
      const { position: [ox, oy, oz] } = object
      const next = document.heightAt(ox, oz) + over
      return Math.abs(next - oy) > 0.02 ? [{ ...object, position: [ox, next, oz] }] : []
    })
    if (moved.length) document.change('objects', moved)
    yield
  }
}

/** Everything that stands on the land there, with how high over it, to go along when it moves. Other monuments stay where they are. */
function standingAround(document: MapDocument, x: number, z: number, reach: number) {
  const out: { object: MapObject; over: number }[] = []
  for (const object of document.objects.values()) {
    const [ox, oy, oz] = object.position
    if (Math.abs(ox - x) > reach || Math.abs(oz - z) > reach || object.category === 'Monument' || (ox === x && oz === z)) continue
    const over = oy - document.heightAt(ox, oz)
    // What hangs in the air or is deep under the ground isn't standing on it.
    if (Math.abs(over) < 6) out.push({ object, over })
  }
  return out
}

/** Rows of cells that are kept for undoing in one go: as many as the squares that undoing works with. */
const BAND = 64
const bandsOf = (rect: Rect | null) => (!rect ? [] : Array.from({ length: (rect.z1 >> 6) - (rect.z0 >> 6) + 1 }, (_, i): Rect => ({ ...rect, z0: Math.max(rect.z0, ((rect.z0 >> 6) + i) * BAND), z1: Math.min(rect.z1, ((rect.z0 >> 6) + i + 1) * BAND - 1) })))

/** Puts the land that comes with each monument under it. */
export const shaping = (document: MapDocument, list: Standing[]) => laying(document, list, GRID_NAMES.filter((x) => x !== 'water'), (x) => x)
export const shapeLand = (document: MapDocument, list: Standing[]) => document.editSlowly('Shape the land', () => shaping(document, list))

/** Only tells the game that they are there. */
export const layTopology = (document: MapDocument, list: Standing[]) =>
  document.editSlowly('Mark monuments', () => laying(document, list, ['topology'], (x) => ({ ...x, height: undefined, blend: undefined, splat0: undefined, splat1: undefined, alpha: undefined, biome: undefined, cliffSplat: false })))
