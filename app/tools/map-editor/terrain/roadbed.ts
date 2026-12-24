import type { FilePath } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { FLOOR, type Grid, HEIGHT, heightOf, type Rect, shortOf } from '../model/grids'
import { T } from '../model/layers'
import { bankAt, depthAt, distance, radiusAt, routeKind, widestOf } from '../model/routes'
import { cellsUnder } from './brush'
import { smooth } from './noise'

/** The strip next to each kind, where the game spawns what belongs along it. */
const SIDES: [on: number, side: number, width: number][] = [
  [T.Road, T.Roadside, 6],
  [T.Rail, T.Railside, 6],
  [T.River, T.Riverside, 8],
]
/** What can't be where a road is. */
const CLEARED = T.Forest | T.Forestside | T.Cliff | T.Cliffside | T.Field | T.Beach | T.Beachside

export interface RoadbedOptions {
  shape: boolean
  ground: boolean
  topology: boolean
}

/** The land a path goes over: an open map, or one that is being made. */
export type Roadland = Pick<MapDocument, 'grids' | 'size' | 'touch' | 'touched'>

interface Near {
  far: Float32Array
  height: Float32Array
  radius: Float32Array
  /** How far along the line that is. */
  along: Float32Array
  /** The number of the point that the closest stretch ends at. */
  segment: Int32Array
}

/** As far from its line as a path can change anything. */
export const reachOf = (path: FilePath) => Math.max(path.width * 2, widestOf(path)) + path.outerPadding + path.outerFade + 10

/** How much of the land at a place is the path's, 0 to 1. */
export function shareOf(path: FilePath, radius: number, far: number) {
  const edge = radius + path.outerPadding
  return 1 - smooth(edge, edge + path.outerFade, far)
}

/**
 * How deep a river's bed is below its line, like PathList.AdjustTerrainHeight: nothing at its edge, and deeper and
 * deeper towards the middle.
 */
function riverDepth(path: FilePath, far: number, radius: number, along: number) {
  const bank = bankAt(along)
  const edge = radius - path.innerPadding * bank
  return depthAt(path, along) * (1 - smooth(edge - path.innerFade * bank, edge, far))
}

/** What the land becomes there. Next to a river it has to hold the water, but there are no dams in the sea. */
export function bedHeight(path: FilePath, now: number, height: number, far: number, radius: number, along: number) {
  const isRiver = routeKind(path) === 'river'
  const edge = radius + path.outerPadding
  const wanted = height + (isRiver ? riverDepth(path, far, radius, along) : path.terrainOffset)
  const most = wanted + Math.max(0, far - edge) * 0.35
  const dug = isRiver ? Math.min(now, most) : wanted
  const next = isRiver && dug < wanted ? dug + (wanted - dug) * smooth(0.5, 1.5, height) : dug
  return now + (next - now) * shareOf(path, radius, far)
}

export const sideOf = (path: FilePath) => SIDES.find(([bit]) => path.topology & bit)
export const layerOf = (path: FilePath) => (path.splat ? 31 - Math.clz32(path.splat & -path.splat) : -1)

export function paintBed({ data, res, channels }: Pick<Grid, 'data' | 'res' | 'channels'>, path: FilePath, i: number, far: number, radius: number) {
  const layer = layerOf(path)
  const amount = 1 - smooth(radius - path.innerPadding, radius + path.outerPadding + 1, far)
  if (amount <= 0 || layer < 0) return
  let sum = 0
  for (let c = 0; c < channels; c++) {
    const o = c * res * res + i
    if (c !== layer) sum += data[o] = Math.floor(data[o] * (1 - amount))
  }
  data[layer * res * res + i] = 255 - sum
}

export function markBed(bits: Grid['data'], path: FilePath, i: number, far: number, radius: number) {
  const side = sideOf(path)
  if (far < radius + 0.5) bits[i] = (bits[i] & ~CLEARED & ~(side?.[1] ?? 0)) | path.topology
  else if (side && far < radius + side[2] && !(bits[i] & side[0])) bits[i] = (bits[i] & ~T.Forest) | side[1]
}

/** Finds how far each cell of a part of a grid is from the line, and how high the line is there. */
export function near(document: Roadland, path: FilePath, name: 'height' | 'splat', reach: number, rect: Rect): Near {
  const grid = document.grids[name]
  const { size } = document
  const width = rect.x1 - rect.x0 + 1
  const count = width * (rect.z1 - rect.z0 + 1)
  const out: Near = { far: new Float32Array(count).fill(4e18), height: new Float32Array(count), radius: new Float32Array(count), along: new Float32Array(count), segment: new Int32Array(count) }
  const isCorner = name === 'height'
  const world = (cell: number) => (isCorner ? (cell / (grid.res - 1) - 0.5) * size : ((cell + 0.5) / grid.res - 0.5) * size)
  const { nodes } = path
  const total = nodes.reduce((sum, x, i) => (i ? sum + distance(nodes[i - 1], x) : 0), 0)
  // On land a river ends where its line does, however wide it is there. In the sea it may as well be round.
  const isWide = routeKind(path) === 'river'
  const end = nodes.at(-1)!
  const endRadius = isWide && end[1] > 1 ? radiusAt(path, total, total) : 0
  const shorter = Math.max(1, endRadius / (path.width || 1)) ** 2 - 1
  const before = nodes.at(-2) ?? end
  const endLength = Math.hypot(end[0] - before[0], end[2] - before[2]) || 1
  const [endX, endZ] = [(end[0] - before[0]) / endLength, (end[2] - before[2]) / endLength]
  let along = 0
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1]
    const b = nodes[i]
    const length = distance(a, b)
    const dx = b[0] - a[0]
    const dz = b[2] - a[2]
    const square = dx * dx + dz * dz
    const part = cellsUnder(grid, size, (a[0] + b[0]) / 2, (a[2] + b[2]) / 2, Math.sqrt(square) / 2 + reach)
    if (part && square > 0) {
      const from = radiusAt(path, along, total)
      const to = radiusAt(path, along + length, total)
      const isAtEnd = shorter > 0 && total - along - length < endRadius * 2
      for (let z = Math.max(rect.z0, part.z0); z <= Math.min(rect.z1, part.z1); z++) {
        for (let x = Math.max(rect.x0, part.x0); x <= Math.min(rect.x1, part.x1); x++) {
          const px = world(x) - a[0]
          const pz = world(z) - a[2]
          const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / square))
          // Squared until the end: there are millions of these.
          let far = (px - dx * t) ** 2 + (pz - dz * t) ** 2
          if (isAtEnd) {
            const beyond = Math.max(0, (px + a[0] - end[0]) * endX + (pz + a[2] - end[2]) * endZ)
            far += beyond * beyond * shorter
          }
          const k = (z - rect.z0) * width + x - rect.x0
          if (far < out.far[k]) {
            out.far[k] = far
            out.height[k] = a[1] + (b[1] - a[1]) * t
            out.radius[k] = from + (to - from) * t
            out.along[k] = along + length * t
            out.segment[k] = i
          }
        }
      }
    }
    along += length
  }
  for (let k = 0; k < count; k++) out.far[k] = Math.sqrt(out.far[k])
  return out
}

/** Makes the land fit a path: evens it out underneath, paints it, and tells the game what is there. */
export function applyRoadbed(document: Roadland, path: FilePath, { shape, ground, topology }: RoadbedOptions) {
  const { grids, size } = document
  const { nodes } = path
  if (nodes.length < 2) return
  const reach = reachOf(path)
  const xs = nodes.map((x) => x[0])
  const zs = nodes.map((x) => x[2])
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  // Long paths cover much of the map, so it goes in squares and leaves out those the path isn't in.
  const square = 256
  for (let z = Math.floor((minZ - reach) / square) * square; z < maxZ + reach; z += square) {
    for (let x = Math.floor((minX - reach) / square) * square; x < maxX + reach; x += square) {
      const cx = x + square / 2
      const cz = z + square / 2
      const far = square * 0.71 + reach
      const first = nodes.findIndex((n) => Math.hypot(n[0] - cx, n[2] - cz) < far + 40)
      if (first < 0) continue
      applySquare(x, z)
    }
  }

  function part(res: number, isCorner: boolean, x: number, z: number): Rect | null {
    const scale = (isCorner ? res - 1 : res) / size
    const offset = isCorner ? 0 : -0.5
    const from = (v: number) => Math.max(0, Math.ceil((v + size / 2) * scale + offset))
    const to = (v: number) => Math.min(res - 1, Math.ceil((v + square + size / 2) * scale + offset) - 1)
    const rect = { x0: from(x), z0: from(z), x1: to(x), z1: to(z) }
    return rect.x0 > rect.x1 || rect.z0 > rect.z1 ? null : rect
  }

  function applySquare(x: number, z: number) {
    const isRiver = routeKind(path) === 'river'
    const rect = shape ? part(grids.height.res, true, x, z) : null
    if (rect) {
      const { far, height, radius, along } = near(document, path, 'height', reach, rect)
      const { res, data } = grids.height
      const water = grids.water
      const hasWater = isRiver && water.res === res
      if (far.some((v) => v < 1e9)) {
        document.touch('height', rect)
        if (hasWater) document.touch('water', rect)
        let k = 0
        for (let cz = rect.z0; cz <= rect.z1; cz++) {
          for (let cx = rect.x0; cx <= rect.x1; cx++, k++) {
            if (far[k] >= 1e9) continue
            if (shareOf(path, radius[k], far[k]) <= 0) continue
            const i = cz * res + cx
            data[i] = shortOf(Math.min(FLOOR + HEIGHT, bedHeight(path, heightOf(data[i]), height[k], far[k], radius[k], along[k])))
            if (hasWater && far[k] < radius[k] + path.outerPadding + 3) water.data[i] = Math.max(water.data[i], shortOf(height[k] + path.meshOffset))
          }
        }
        document.touched('height', rect)
        if (hasWater) document.touched('water', rect)
      }
    }
    const cells = ground || topology ? part(grids.splat.res, false, x, z) : null
    if (!cells) return
    const { far, radius } = near(document, path, 'splat', reach, cells)
    if (!far.some((v) => v < 1e9)) return
    const { res } = grids.splat
    const paints = ground && layerOf(path) >= 0
    const hasTopology = topology && grids.topology.res === res
    if (paints) document.touch('splat', cells)
    if (hasTopology) document.touch('topology', cells)
    let k = 0
    for (let cz = cells.z0; cz <= cells.z1; cz++) {
      for (let cx = cells.x0; cx <= cells.x1; cx++, k++) {
        const i = cz * res + cx
        if (paints) paintBed(grids.splat, path, i, far[k], radius[k])
        if (hasTopology) markBed(grids.topology.data, path, i, far[k], radius[k])
      }
    }
    if (paints) document.touched('splat', cells)
    if (hasTopology) document.touched('topology', cells)
  }
}
