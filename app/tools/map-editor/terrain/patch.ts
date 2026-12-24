import type { MapDocument } from '../model/document'
import { FLOOR, HEIGHT, heightOf, type Rect, shortOf } from '../model/grids'
import { S, T } from '../model/layers'
import { type Brush, cellsUnder, type FineLand, weightAt } from './brush'
import type { Stamp, StampMode } from './landforms'
import { smooth } from './noise'
import { mixed, settle } from './paint'

/** A change of the land that can be looked at before it is made. */
export interface LandPatch {
  rect: Rect
  /** Changes heights in place, which are those of the map to begin with. */
  draw(heights: Float32Array, res: number): void
}

/** Makes the change, as part of the step that is open. */
export function applyPatch(document: MapDocument, { heights, res }: FineLand, { rect, draw }: LandPatch, changed: (rect: Rect) => void) {
  const { data } = document.grids.height
  document.touch('height', rect)
  for (let z = rect.z0; z <= rect.z1; z++) for (let i = z * res + rect.x0; i <= z * res + rect.x1; i++) heights[i] = heightOf(data[i])
  draw(heights, res)
  for (let z = rect.z0; z <= rect.z1; z++) for (let i = z * res + rect.x0; i <= z * res + rect.x1; i++) data[i] = shortOf((heights[i] = Math.min(FLOOR + HEIGHT, Math.max(FLOOR, heights[i]))))
  changed(rect)
}

/** A slope from one place to another, as wide as the brush. */
export function rampPatch(document: MapDocument, brush: Brush, from: [x: number, z: number], to: [x: number, z: number]): LandPatch | null {
  const grid = document.grids.height
  const { size } = document
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (length < 1) return null
  const start = document.heightAt(...from)
  const end = document.heightAt(...to)
  const { radius } = brush
  const cell = size / (grid.res - 1)
  const at = (v: number) => Math.min(grid.res - 1, Math.max(0, Math.round((v + size / 2) / cell)))
  const rect = { x0: at(Math.min(from[0], to[0]) - radius), z0: at(Math.min(from[1], to[1]) - radius), x1: at(Math.max(from[0], to[0]) + radius), z1: at(Math.max(from[1], to[1]) + radius) }
  const dx = (to[0] - from[0]) / length
  const dz = (to[1] - from[1]) / length
  const round = { ...brush, isSquare: false }
  return {
    rect,
    draw(heights, res) {
      for (let cz = rect.z0; cz <= rect.z1; cz++) {
        const z = cz * cell - size / 2 - from[1]
        for (let cx = rect.x0; cx <= rect.x1; cx++) {
          const x = cx * cell - size / 2 - from[0]
          const along = Math.min(length, Math.max(0, x * dx + z * dz))
          const far = Math.hypot(x - along * dx, z - along * dz) / radius
          if (far >= 1) continue
          const i = cz * res + cx
          heights[i] += (start + (end - start) * (along / length) - heights[i]) * weightAt(round, far, 0)
        }
      }
    },
  }
}

export interface StampPlace {
  x: number
  z: number
  radius: number
  /** Metres that 1 stands for in the stamp. */
  height: number
  /** Degrees. */
  turn: number
  mode: StampMode
  /** 0 to 1: how much of it fades into the land around. */
  fade: number
  /** Metres above the sea it stands on. Null for the ground around it. */
  base: number | null
}

/** How high the ground is around a stamp: what it stands on, or for a lake the lowest place the water could run out. */
export function groundAround(document: MapDocument, { x, z, radius }: Pick<StampPlace, 'x' | 'z' | 'radius'>, isLowest = false) {
  let sum = 0
  let low = Infinity
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2
    const height = document.heightAt(x + Math.cos(angle) * radius * 0.86, z + Math.sin(angle) * radius * 0.86)
    sum += height
    low = Math.min(low, height)
  }
  return isLowest ? low : sum / 48
}

/** Where a place is in a stamp, from -1 to 1 along both sides. */
const turned = ({ radius, turn }: StampPlace) => ({ cos: Math.cos((turn * Math.PI) / 180) / radius, sin: Math.sin((turn * Math.PI) / 180) / radius })

export function stampPatch(document: MapDocument, stamp: Stamp, place: StampPlace): LandPatch | null {
  const { x, z, radius, height, mode, fade } = place
  const { size } = document
  // Turned pictures stick out at their corners.
  const reach = stamp.isSquare ? radius * (Math.abs(Math.cos((place.turn * Math.PI) / 180)) + Math.abs(Math.sin((place.turn * Math.PI) / 180))) : radius
  const rect = cellsUnder(document.grids.height, size, x, z, reach)
  if (!rect) return null
  const base = place.base ?? (mode === 'add' ? 0 : groundAround(document, place, mode === 'lowest'))
  return {
    rect,
    draw(heights, res) {
      const cell = size / (res - 1)
      const { cos, sin } = turned(place)
      const { res: side, heights: shape, isSquare } = stamp
      const scale = (side - 1) / 2
      const from = 1 - Math.max(0.001, fade)
      const least = isSquare ? 0 : 0.002
      for (let cz = rect.z0; cz <= rect.z1; cz++) {
        const dz = cz * cell - size / 2 - z
        for (let cx = rect.x0; cx <= rect.x1; cx++) {
          const dx = cx * cell - size / 2 - x
          const u = dx * cos + dz * sin
          const v = dz * cos - dx * sin
          const far = isSquare ? Math.max(Math.abs(u), Math.abs(v)) : Math.sqrt(u * u + v * v)
          if (far >= 1) continue
          let share = 1
          if (far > from) {
            const t = (1 - far) / (1 - from)
            share = t * t * (3 - 2 * t)
          }
          // Between nine cells, so a stamp much larger than its own cells has no edges in it.
          const px = (u + 1) * scale
          const pz = (v + 1) * scale
          const ix = Math.min(side - 2, Math.max(1, Math.round(px)))
          const iz = Math.min(side - 2, Math.max(1, Math.round(pz)))
          const fx = px - ix
          const fz = pz - iz
          const ax = 0.5 * (0.5 - fx) * (0.5 - fx)
          const bx = 0.75 - fx * fx
          const cx2 = 0.5 * (0.5 + fx) * (0.5 + fx)
          const az = 0.5 * (0.5 - fz) * (0.5 - fz)
          const bz = 0.75 - fz * fz
          const cz2 = 0.5 * (0.5 + fz) * (0.5 + fz)
          const k = iz * side + ix
          const value =
            (shape[k - side - 1] * ax + shape[k - side] * bx + shape[k - side + 1] * cx2) * az +
            (shape[k - 1] * ax + shape[k] * bx + shape[k + 1] * cx2) * bz +
            (shape[k + side - 1] * ax + shape[k + side] * bx + shape[k + side + 1] * cx2) * cz2
          const i = cz * res + cx
          const now = heights[i]
          if (mode === 'add') {
            heights[i] = now + value * height * share
            continue
          }
          if (mode === 'lowest' && value > -least) continue
          const to = base + value * height
          if (mode === 'replace' || (mode === 'highest' ? to > now : to < now)) heights[i] = now + (to - now) * share
        }
      }
    },
  }
}

/** Fills a stamped bowl with water up to a little below its rim, and tells the game it's a lake. */
export function fillLake(document: MapDocument, place: StampPlace) {
  const { x, z, radius } = place
  const { size } = document
  const level = groundAround(document, place, true) - Math.max(0.6, place.height * 0.1)
  const { water, topology } = document.grids
  const rect = cellsUnder(water, size, x, z, radius)
  if (rect) {
    document.touch('water', rect)
    const cell = size / (water.res - 1)
    const surface = shortOf(level)
    for (let cz = rect.z0; cz <= rect.z1; cz++) {
      for (let cx = rect.x0; cx <= rect.x1; cx++) {
        const px = cx * cell - size / 2
        const pz = cz * cell - size / 2
        // A little under the shore as well, so no gap shows between them.
        if (Math.hypot(px - x, pz - z) < radius * 0.93 && document.heightAt(px, pz) < level + 1.2) water.data[cz * water.res + cx] = Math.max(water.data[cz * water.res + cx], surface)
      }
    }
    document.touched('water', rect)
  }
  const cells = cellsUnder(topology, size, x, z, radius)
  if (!cells) return
  document.touch('topology', cells)
  const cell = size / topology.res
  for (let cz = cells.z0; cz <= cells.z1; cz++) {
    for (let cx = cells.x0; cx <= cells.x1; cx++) {
      const px = (cx + 0.5) * cell - size / 2
      const pz = (cz + 0.5) * cell - size / 2
      const far = Math.hypot(px - x, pz - z) / radius
      if (far >= 1) continue
      const above = document.heightAt(px, pz) - level
      const i = cz * topology.res + cx
      if (above < 0 && far < 0.93) topology.data[i] = (topology.data[i] & ~(T.Field | T.Forest | T.Forestside | T.Cliff | T.Beach | T.Beachside | T.Lakeside)) | T.Lake
      else if (above < 2.5) topology.data[i] = (topology.data[i] & ~T.Forest) | T.Lakeside
    }
  }
  document.touched('topology', cells)
}

const FIXED = T.Road | T.Rail | T.Monument | T.Building | T.River

/** Paints what a stamp made: its own ground if it brought any, or rock and loose stones where it is steep now and sand at the sea. */
export function dress(document: MapDocument, stamp: Stamp, place: StampPlace) {
  const { splat, topology } = document.grids
  const { size } = document
  const { x, z, radius, fade } = place
  const rect = cellsUnder(splat, size, x, z, stamp.isSquare ? radius * 1.42 : radius)
  if (!rect) return
  const { res, data } = splat
  const cells = res * res
  const cell = size / res
  const { cos, sin } = turned(place)
  const hasTopology = topology.res === res
  document.touch('splat', rect)
  if (hasTopology) document.touch('topology', rect)
  const side = stamp.ground ? Math.round(Math.sqrt(stamp.ground.length / 8)) : 0
  const metre = size / (document.grids.height.res - 1)
  const spread = Math.max(metre, cell) * 0.75
  for (let cz = rect.z0; cz <= rect.z1; cz++) {
    const pz = (cz + 0.5) * cell - size / 2
    for (let cx = rect.x0; cx <= rect.x1; cx++) {
      const px = (cx + 0.5) * cell - size / 2
      const u = (px - x) * cos + (pz - z) * sin
      const v = (pz - z) * cos - (px - x) * sin
      const far = stamp.isSquare ? Math.max(Math.abs(u), Math.abs(v)) : Math.hypot(u, v)
      const i = cz * res + cx
      if (far >= 1 || (hasTopology && topology.data[i] & FIXED)) continue
      const share = smooth(1, 1 - Math.max(0.08, fade), far)
      if (stamp.ground) {
        const k = Math.min(side - 1, Math.floor(((v + 1) / 2) * side)) * side + Math.min(side - 1, Math.floor(((u + 1) / 2) * side))
        for (let c = 0; c < 8; c++) mixed[c] = data[c * cells + i] * (1 - share) + stamp.ground[c * side * side + k] * share
        settle(data as Uint8Array, i, cells, 8)
        continue
      }
      const height = document.heightAt(px, pz)
      const slope = Math.hypot(document.heightAt(px + spread, pz) - document.heightAt(px - spread, pz), document.heightAt(px, pz + spread) - document.heightAt(px, pz - spread)) / (2 * spread)
      const sand = height < 5 && slope < 0.5 ? smooth(4.6, 2.2, height) : 0
      const rock = smooth(0.55, 0.95, slope)
      const loose = smooth(0.38, 0.6, slope) * (1 - rock)
      const all = Math.min(1, sand + rock + loose) * share
      if (all > 0.004) {
        const sum = sand + rock + loose
        for (let c = 0; c < 8; c++) mixed[c] = data[c * cells + i] * (1 - all)
        mixed[S.Rock] += (255 * all * rock) / sum
        mixed[S.Stones] += (255 * all * loose * 0.5) / sum
        mixed[S.Dirt] += (255 * all * loose * 0.5) / sum
        mixed[S.Sand] += (255 * all * sand) / sum
        settle(data as Uint8Array, i, cells, 8)
      }
      if (!hasTopology || share < 0.5) continue
      let bits = topology.data[i]
      if (height > 0) bits &= ~(T.Ocean | T.Offshore)
      if (slope > 0.95) bits = (bits & ~(T.Field | T.Forest | T.Forestside | T.Beach | T.Beachside)) | T.Cliff
      else if (sand > 0.5 && height > 0) bits = (bits & ~(T.Field | T.Forest | T.Forestside | T.Cliff)) | T.Beach | T.Oceanside
      else bits &= ~T.Cliff
      topology.data[i] = bits
    }
  }
  document.touched('splat', rect)
  if (hasTopology) document.touched('topology', rect)
}

/** Takes the land in a circle along, to be put down somewhere else. */
export function copyLand(document: MapDocument, x: number, z: number, radius: number, res: number, name: string): { stamp: Stamp; height: number } {
  const base = groundAround(document, { x, z, radius })
  const heights = new Float32Array(res * res)
  let most = 0.5
  for (let row = 0; row < res; row++) {
    for (let k = 0; k < res; k++) {
      const u = (k / (res - 1)) * 2 - 1
      const v = (row / (res - 1)) * 2 - 1
      if (Math.hypot(u, v) > 1.02) continue
      const by = document.heightAt(x + u * radius, z + v * radius) - base
      heights[row * res + k] = by
      most = Math.max(most, Math.abs(by))
    }
  }
  for (let i = 0; i < heights.length; i++) heights[i] /= most
  const { data, res: from } = document.grids.splat
  const side = Math.min(256, Math.max(16, Math.ceil((radius * 2 * from) / document.size)))
  const ground = new Uint8Array(side * side * 8)
  const at = (value: number) => Math.min(from - 1, Math.max(0, Math.floor((value / document.size + 0.5) * from)))
  for (let row = 0; row < side; row++) {
    for (let k = 0; k < side; k++) {
      const i = at(z + (((row + 0.5) / side) * 2 - 1) * radius) * from + at(x + (((k + 0.5) / side) * 2 - 1) * radius)
      for (let c = 0; c < 8; c++) ground[c * side * side + row * side + k] = data[c * from * from + i]
    }
  }
  return { stamp: { id: `land-${Date.now()}`, name, res, heights, isSquare: false, ground }, height: Math.round(most * 10) / 10 }
}
