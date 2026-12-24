import type { AssetClient } from '../../rust-files/client'
import type { MapDocument } from '../model/document'
import type { MapObject } from '../model/objects'
import type { Prefabs } from '../model/prefabs'
import { flatDistance, routeKind } from '../model/routes'
import { matrixOf } from '../model/transform'

/** Grows or stands where it does by itself, so nobody puts it in the way on purpose. Bushes are left out: anything drives through them. */
const TRUNKS = /\/autospawn\/resource\/(?!loot|logs_|driftwood|wood_log|v3_bushes)|\/content\/nature\/(ores\/|trees(prefabs|source)\/(?!bush|_base))/
const ROCKS = /\/autospawn\/(decor\/(cliff_|hill_cliffs|coastal_rocks|iceberg|v3_[a-z_]*(rock|ice))|resource\/(logs_|driftwood|wood_log))|\/content\/nature\/(rock_formations|rocks\/|log_piles|driftwood)/

/** Side of a cell stretches of road are looked up by (m). */
const CELL = 48
const cellOf = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)
/** No rock reaches further than this from its middle, at its own size (m). */
const LARGEST = 110
/** Where wheels and bumpers go: how far to the sides, as a part of the way to the edge, and how high (m). */
const LANES = [-0.6, 0, 0.6]
const HEIGHTS = [0.7, 1.7]

interface Stretch {
  a: number[]
  b: number[]
  half: number
  isRail: boolean
}

/** What is solid of a prefab, as the corners of its triangles, with the box around them and how far they reach from the prefab's middle. */
interface Solid {
  corners: Float32Array
  min: number[]
  max: number[]
  reach: number
  /** Which triangles are above each square of a small grid, so only those near a line get looked at. */
  squares: number[][]
}

/** Squares along each side of the grid of a solid. */
const SIDE = 24

const CUBE = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5].flatMap((i) => [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]][i])

async function solidOf(client: AssetClient, path: string, breathe: () => Promise<void> | undefined): Promise<Solid | null> {
  const { colliders } = (await client.prefab(path)) ?? { colliders: [] }
  const parts: Float32Array[] = []
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let reach = 0
  for (const { kind, matrix: m, mesh } of colliders) {
    if (kind === 'opening' || kind === 'ladder') continue
    const shape = mesh ? await client.mesh(mesh) : null
    if (kind === 'mesh' && !shape) continue
    const count = shape ? shape.indices.length : CUBE.length / 3
    const corners = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      if (!(i & 8191)) await breathe()
      const at = (shape ? shape.indices[i] : i) * 3
      const from = shape ? shape.positions : CUBE
      const [x, y, z] = [from[at], from[at + 1], from[at + 2]]
      for (let row = 0; row < 3; row++) {
        const value = (corners[i * 3 + row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row])
        min[row] = Math.min(min[row], value)
        max[row] = Math.max(max[row], value)
      }
      reach = Math.max(reach, Math.hypot(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]))
    }
    parts.push(corners)
  }
  if (!parts.length) return null
  const corners = new Float32Array(parts.reduce((sum, x) => sum + x.length, 0))
  let at = 0
  for (const part of parts) {
    corners.set(part, at)
    at += part.length
  }
  return { corners, min, max, reach, squares: await squaresOf(corners, min, max, breathe) }
}

const squareOf = (value: number, min: number, max: number) => Math.min(SIDE - 1, Math.max(0, Math.floor(((value - min) / (max - min || 1)) * SIDE)))

async function squaresOf(corners: Float32Array, min: number[], max: number[], breathe: () => Promise<void> | undefined) {
  const squares = Array.from({ length: SIDE * SIDE }, (): number[] => [])
  for (let i = 0; i < corners.length; i += 9) {
    if (!(i % 36_864)) await breathe()
    const x0 = squareOf(Math.min(corners[i], corners[i + 3], corners[i + 6]), min[0], max[0])
    const x1 = squareOf(Math.max(corners[i], corners[i + 3], corners[i + 6]), min[0], max[0])
    const z0 = squareOf(Math.min(corners[i + 2], corners[i + 5], corners[i + 8]), min[2], max[2])
    const z1 = squareOf(Math.max(corners[i + 2], corners[i + 5], corners[i + 8]), min[2], max[2])
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) squares[z * SIDE + x].push(i)
  }
  return squares
}

/** Whether the way from one place to another goes into any of the triangles from outside. */
function isHit({ corners, min, max, squares }: Solid, ox: number, oy: number, oz: number, ex: number, ey: number, ez: number) {
  if (Math.max(ox, ex) < min[0] || Math.max(oy, ey) < min[1] || Math.max(oz, ez) < min[2] || Math.min(ox, ex) > max[0] || Math.min(oy, ey) > max[1] || Math.min(oz, ez) > max[2]) return false
  const x1 = squareOf(Math.max(ox, ex), min[0], max[0])
  const z1 = squareOf(Math.max(oz, ez), min[2], max[2])
  for (let z = squareOf(Math.min(oz, ez), min[2], max[2]); z <= z1; z++) {
    for (let x = squareOf(Math.min(ox, ex), min[0], max[0]); x <= x1; x++) {
      for (const i of squares[z * SIDE + x]) if (isThrough(corners, i, ox, oy, oz, ex - ox, ey - oy, ez - oz)) return true
    }
  }
  return false
}

function isThrough(corners: Float32Array, i: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
  const ax = corners[i]
  const ay = corners[i + 1]
  const az = corners[i + 2]
  const ux = corners[i + 3] - ax
  const uy = corners[i + 4] - ay
  const uz = corners[i + 5] - az
  const vx = corners[i + 6] - ax
  const vy = corners[i + 7] - ay
  const vz = corners[i + 8] - az
  const px = dy * vz - dz * vy
  const py = dz * vx - dx * vz
  const pz = dx * vy - dy * vx
  const det = ux * px + uy * py + uz * pz
  // Out of the back of one doesn't count: that is the inside of a rock with a tunnel in it.
  if (det < 1e-9) return false
  const tx = ox - ax
  const ty = oy - ay
  const tz = oz - az
  const u = (tx * px + ty * py + tz * pz) / det
  if (u < 0 || u > 1) return false
  const qx = ty * uz - tz * uy
  const qy = tz * ux - tx * uz
  const qz = tx * uy - ty * ux
  const v = (dx * qx + dy * qy + dz * qz) / det
  if (v < 0 || u + v > 1) return false
  const t = (vx * qx + vy * qy + vz * qz) / det
  return t >= 0 && t <= 1
}

/** How far a stretch is from a place seen from above, how high it is there, and how far along. */
function besideOf({ a, b }: Stretch, x: number, z: number) {
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)))
  return { far: Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z), y: a[1] + (b[1] - a[1]) * t }
}

function stretchesOf(document: MapDocument) {
  const cells = new Map<number, Stretch[]>()
  for (const path of document.paths.values()) {
    const kind = routeKind(path)
    if (kind !== 'ring' && kind !== 'road' && kind !== 'trail' && kind !== 'rail') continue
    for (let i = 1; i < path.nodes.length; i++) {
      const [a, b] = [path.nodes[i - 1], path.nodes[i]]
      if (flatDistance(a, b) < 0.01) continue
      const stretch = { a, b, half: path.width / 2, isRail: kind === 'rail' }
      for (const cell of new Set([cellOf(a[0], a[2]), cellOf(b[0], b[2])])) {
        const list = cells.get(cell)
        if (list) list.push(stretch)
        else cells.set(cell, [stretch])
      }
    }
  }
  return cells
}

/** Rocks, trees, logs and ore that are really in the way of whoever drives along a road or a track, by the shape they have for the game. */
export async function findInTheWay(document: MapDocument, prefabs: Prefabs, client: AssetClient, breathe: () => Promise<void> | undefined) {
  const cells = stretchesOf(document)
  const found = { road: [] as number[], rail: [] as number[] }
  if (!cells.size) return found
  const kinds = new Map<number, 'trunk' | 'rock' | null>()
  /** Rocks with a road around, by prefab. Only what these are made of gets read. */
  const rocks = new Map<number, { object: MapObject; size: number; near: Set<Stretch> }[]>()
  let count = 0
  for (const object of document.objects.values()) {
    if (!(++count & 255)) await breathe()
    let kind = kinds.get(object.prefab)
    if (kind === undefined) {
      const path = prefabs.pathOf(object.prefab)
      kinds.set(object.prefab, (kind = !path ? null : TRUNKS.test(path) ? 'trunk' : ROCKS.test(path) ? 'rock' : null))
    }
    if (!kind) continue
    const [x, , z] = object.position
    if (kind === 'trunk') {
      const under = cells.get(cellOf(x, z))?.find((stretch) => isRootedOn(stretch, object))
      if (under) found[under.isRail ? 'rail' : 'road'].push(object.key)
      continue
    }
    const size = Math.max(...object.scale.map(Math.abs))
    const reach = Math.min(LARGEST * size, document.size)
    const around = Math.ceil(reach / CELL)
    const near = new Set<Stretch>()
    for (let i = -around; i <= around; i++) for (let j = -around; j <= around; j++) for (const stretch of cells.get(cellOf(x + i * CELL, z + j * CELL)) ?? []) if (besideOf(stretch, x, z).far < reach + stretch.half) near.add(stretch)
    if (!near.size) continue
    const list = rocks.get(object.prefab)
    if (list) list.push({ object, size, near })
    else rocks.set(object.prefab, [{ object, size, near }])
  }
  await Promise.all([...rocks].map(async ([prefab, list]) => {
    const solid = await solidOf(client, prefabs.pathOf(prefab)!, breathe).catch(() => null)
    if (!solid) return
    for (const { object, size, near } of list) {
      const [x, , z] = object.position
      for (const stretch of near) {
        if (besideOf(stretch, x, z).far > solid.reach * size + stretch.half) continue
        await breathe()
        if (!isAcross(stretch, object, solid)) continue
        found[stretch.isRail ? 'rail' : 'road'].push(object.key)
        break
      }
    }
  }))
  return found
}

function isRootedOn(stretch: Stretch, { position: [x, y, z] }: MapObject) {
  const { far, y: height } = besideOf(stretch, x, z)
  return far < stretch.half * LANES[2] && y > height - 3 && y < height + 1.5
}

function isAcross({ a, b, half }: Stretch, object: MapObject, solid: Solid) {
  const m = matrixOf(object).invert().elements
  const long = flatDistance(a as [number, number, number], b as [number, number, number])
  const [sx, sz] = [-(b[2] - a[2]) / long, (b[0] - a[0]) / long]
  // What only reaches a wheel or a mirror is often there on purpose, such as a wall of rock along the road.
  return LANES.some((lane) =>
    HEIGHTS.every((high) => {
      const [ax, ay, az] = [a[0] + sx * lane * half, a[1] + high, a[2] + sz * lane * half]
      const [bx, by, bz] = [b[0] + sx * lane * half, b[1] + high, b[2] + sz * lane * half]
      return isHit(solid, m[0] * ax + m[4] * ay + m[8] * az + m[12], m[1] * ax + m[5] * ay + m[9] * az + m[13], m[2] * ax + m[6] * ay + m[10] * az + m[14], m[0] * bx + m[4] * by + m[8] * bz + m[12], m[1] * bx + m[5] * by + m[9] * bz + m[13], m[2] * bx + m[6] * by + m[10] * bz + m[14])
    })
  )
}
