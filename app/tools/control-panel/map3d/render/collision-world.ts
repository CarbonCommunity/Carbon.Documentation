import type { MeshData } from '../../../rust-files/unity/mesh'
import type { ColliderData } from '../../../rust-files/unity/scene-extract'

/** Prefab colliders around a point, each with the placement matrix that takes it to world space. */
export interface CollisionSource {
  collisionSources(x: number, z: number, radius: number): { matrix: ArrayLike<number>; colliders: ColliderData[] }[]
  collisionMesh(key: string): Promise<MeshData | null>
}

/** Triangles are gathered this far around the walker, and re-gathered once it strays half as far. */
const GATHER_RADIUS = 60
const REGATHER_DISTANCE = 25
/** Grid cell size of the triangle index (m). */
const CELL = 2
/** Triangles bigger than this many cells a side go in a list every query checks instead. */
const MAX_CELL_SPAN = 24
/** Mesh colliders not used by this many gathers are dropped from the cache. */
const MESH_KEEP_GATHERS = 4

// Unit cube triangles (12), as corner indices into BOX_CORNERS.
const BOX_CORNERS = [
  [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5],
]
const BOX_TRIS = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]

/** A built triangle set: positions (9 floats a triangle) and a uniform grid over them, in Unity space. */
class TriangleGrid {
  readonly cells = new Map<number, number[]>()
  readonly large: number[] = []
  private stamp: Uint32Array
  private stampId = 0

  constructor(readonly tris: Float32Array, readonly count: number) {
    this.stamp = new Uint32Array(count)
  }

  static key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768)
  }

  insert(t: number) {
    const v = this.tris
    const o = t * 9
    const minX = Math.min(v[o], v[o + 3], v[o + 6])
    const maxX = Math.max(v[o], v[o + 3], v[o + 6])
    const minZ = Math.min(v[o + 2], v[o + 5], v[o + 8])
    const maxZ = Math.max(v[o + 2], v[o + 5], v[o + 8])
    const x0 = Math.floor(minX / CELL)
    const x1 = Math.floor(maxX / CELL)
    const z0 = Math.floor(minZ / CELL)
    const z1 = Math.floor(maxZ / CELL)
    if (x1 - x0 > MAX_CELL_SPAN || z1 - z0 > MAX_CELL_SPAN) {
      this.large.push(t)
      return
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = TriangleGrid.key(cx, cz)
        let list = this.cells.get(k)
        if (!list) {
          list = []
          this.cells.set(k, list)
        }
        list.push(t)
      }
    }
  }

  /** Calls fn once for each triangle whose cells overlap the XZ box. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, fn: (t: number) => void) {
    this.stampId = (this.stampId + 1) >>> 0
    if (this.stampId === 0) {
      this.stamp.fill(0)
      this.stampId = 1
    }
    const id = this.stampId
    const stamp = this.stamp
    for (const t of this.large) {
      fn(t)
    }
    const x0 = Math.floor(minX / CELL)
    const x1 = Math.floor(maxX / CELL)
    const z0 = Math.floor(minZ / CELL)
    const z1 = Math.floor(maxZ / CELL)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(TriangleGrid.key(cx, cz))
        if (!list) continue
        for (const t of list) {
          if (stamp[t] === id) continue
          stamp[t] = id
          fn(t)
        }
      }
    }
  }
}

const closest = new Float64Array(3)

/** Closest point on triangle (a, b, c) to p, into `closest` (Ericson, Real-Time Collision Detection 5.1.5). */
function closestPointOnTriangle(v: Float32Array, o: number, px: number, py: number, pz: number) {
  const ax = v[o], ay = v[o + 1], az = v[o + 2]
  const abx = v[o + 3] - ax, aby = v[o + 4] - ay, abz = v[o + 5] - az
  const acx = v[o + 6] - ax, acy = v[o + 7] - ay, acz = v[o + 8] - az
  const apx = px - ax, apy = py - ay, apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  if (d1 <= 0 && d2 <= 0) return set(ax, ay, az)
  const bpx = px - v[o + 3], bpy = py - v[o + 4], bpz = pz - v[o + 5]
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return set(v[o + 3], v[o + 4], v[o + 5])
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const t = d1 / (d1 - d3)
    return set(ax + abx * t, ay + aby * t, az + abz * t)
  }
  const cpx = px - v[o + 6], cpy = py - v[o + 7], cpz = pz - v[o + 8]
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return set(v[o + 6], v[o + 7], v[o + 8])
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const t = d2 / (d2 - d6)
    return set(ax + acx * t, ay + acy * t, az + acz * t)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return set(v[o + 3] + (v[o + 6] - v[o + 3]) * t, v[o + 4] + (v[o + 7] - v[o + 4]) * t, v[o + 5] + (v[o + 8] - v[o + 5]) * t)
  }
  const denom = 1 / (va + vb + vc)
  const s = vb * denom
  const t = vc * denom
  return set(ax + abx * s + acx * t, ay + aby * s + acy * t, az + abz * s + acz * t)
}

function set(x: number, y: number, z: number) {
  closest[0] = x
  closest[1] = y
  closest[2] = z
}

/**
 * Prefab collision for walking: the box and mesh colliders of the loaded prefabs around the walker,
 * as triangles in a grid (Unity space). Gathering runs in the background; until the first gather
 * is in, queries find nothing and the walker stands on the terrain only.
 */
export class CollisionWorld {
  private grid: TriangleGrid | null = null
  private readonly gatherCenter = { x: Infinity, z: Infinity }
  private gathering = false
  private gatherCount = 0
  private disposed = false
  private readonly meshCache = new Map<string, { mesh: Promise<MeshData | null>; used: number }>()

  constructor(private readonly source: CollisionSource) {}

  get ready() {
    return this.grid !== null
  }

  /** Re-gathers once the walker has moved far enough from the last gather. */
  update(x: number, z: number) {
    if (this.gathering || Math.hypot(x - this.gatherCenter.x, z - this.gatherCenter.z) < REGATHER_DISTANCE) {
      return
    }
    this.gathering = true
    this.gather(x, z)
      // The walker then keeps to the terrain, and the next move tries again.
      .catch(() => {})
      .finally(() => {
        this.gathering = false
      })
  }

  /** Forgets what was gathered (e.g. after new content streamed in) so the next update re-gathers. */
  invalidate() {
    this.gatherCenter.x = Infinity
  }

  private mesh(key: string) {
    let entry = this.meshCache.get(key)
    if (!entry) {
      entry = { mesh: this.source.collisionMesh(key), used: 0 }
      this.meshCache.set(key, entry)
    }
    entry.used = this.gatherCount
    return entry.mesh
  }

  private async gather(x: number, z: number) {
    this.gatherCount++
    const sources = this.source.collisionSources(x, z, GATHER_RADIUS)
    const meshes = new Map<string, MeshData | null>()
    const wanted = new Set<string>()
    for (const s of sources) {
      for (const c of s.colliders) {
        if (c.kind === 'mesh' && c.mesh) wanted.add(c.mesh)
      }
    }
    await Promise.all([...wanted].map(async (key) => meshes.set(key, await this.mesh(key))))
    if (this.disposed) return
    for (const [key, entry] of this.meshCache) {
      if (this.gatherCount - entry.used > MESH_KEEP_GATHERS) this.meshCache.delete(key)
    }

    const minX = x - GATHER_RADIUS
    const maxX = x + GATHER_RADIUS
    const minZ = z - GATHER_RADIUS
    const maxZ = z + GATHER_RADIUS
    let tris = new Float32Array(9 * 4096)
    let count = 0
    const m = new Float64Array(16)
    const corner = new Float64Array(24)
    const p = new Float64Array(9)
    const push = () => {
      const tMinX = Math.min(p[0], p[3], p[6])
      const tMaxX = Math.max(p[0], p[3], p[6])
      const tMinZ = Math.min(p[2], p[5], p[8])
      const tMaxZ = Math.max(p[2], p[5], p[8])
      if (tMaxX < minX || tMinX > maxX || tMaxZ < minZ || tMinZ > maxZ) return
      if (count * 9 + 9 > tris.length) {
        const grown = new Float32Array(tris.length * 2)
        grown.set(tris)
        tris = grown
      }
      tris.set(p, count * 9)
      count++
    }
    let work = 0
    for (const s of sources) {
      for (const c of s.colliders) {
        multiply(s.matrix, c.matrix, m)
        if (c.kind === 'box') {
          for (let i = 0; i < 8; i++) {
            const [cx, cy, cz] = BOX_CORNERS[i]
            corner[i * 3] = m[0] * cx + m[4] * cy + m[8] * cz + m[12]
            corner[i * 3 + 1] = m[1] * cx + m[5] * cy + m[9] * cz + m[13]
            corner[i * 3 + 2] = m[2] * cx + m[6] * cy + m[10] * cz + m[14]
          }
          for (let t = 0; t < 36; t += 3) {
            for (let k = 0; k < 3; k++) {
              const ci = BOX_TRIS[t + k] * 3
              p[k * 3] = corner[ci]
              p[k * 3 + 1] = corner[ci + 1]
              p[k * 3 + 2] = corner[ci + 2]
            }
            push()
          }
          continue
        }
        const mesh = c.mesh ? meshes.get(c.mesh) : null
        if (!mesh) continue
        const pos = mesh.positions
        const idx = mesh.indices
        for (let i = 0; i + 2 < idx.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            const vi = idx[i + k] * 3
            const vx = pos[vi], vy = pos[vi + 1], vz = pos[vi + 2]
            p[k * 3] = m[0] * vx + m[4] * vy + m[8] * vz + m[12]
            p[k * 3 + 1] = m[1] * vx + m[5] * vy + m[9] * vz + m[13]
            p[k * 3 + 2] = m[2] * vx + m[6] * vy + m[10] * vz + m[14]
          }
          push()
        }
        // Big monuments carry hundreds of thousands of triangles: let frames through.
        work += idx.length / 3
        if (work > 40000) {
          work = 0
          await new Promise((r) => setTimeout(r, 0))
          if (this.disposed) return
        }
      }
    }
    const grid = new TriangleGrid(tris, count)
    for (let t = 0; t < count; t++) {
      grid.insert(t)
    }
    this.grid = grid
    this.gatherCenter.x = x
    this.gatherCenter.z = z
  }

  /**
   * Pushes a sphere (Unity space) out of every triangle it overlaps. Returns true if it touched any;
   * `out` gets the corrected centre.
   */
  pushSphere(cx: number, cy: number, cz: number, r: number, out: Float64Array) {
    out[0] = cx
    out[1] = cy
    out[2] = cz
    const grid = this.grid
    if (!grid) return false
    let hit = false
    const v = grid.tris
    grid.query(cx - r, cz - r, cx + r, cz + r, (t) => {
      const o = t * 9
      closestPointOnTriangle(v, o, out[0], out[1], out[2])
      const dx = out[0] - closest[0]
      const dy = out[1] - closest[1]
      const dz = out[2] - closest[2]
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 >= r * r) return
      hit = true
      const d = Math.sqrt(d2)
      if (d > 1e-6) {
        const k = (r - d) / d
        out[0] += dx * k
        out[1] += dy * k
        out[2] += dz * k
      } else {
        // Centre exactly on the surface: push along the face normal.
        const ux = v[o + 3] - v[o], uy = v[o + 4] - v[o + 1], uz = v[o + 5] - v[o + 2]
        const wx = v[o + 6] - v[o], wy = v[o + 7] - v[o + 1], wz = v[o + 8] - v[o + 2]
        let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
        const nl = Math.hypot(nx, ny, nz) || 1
        nx /= nl; ny /= nl; nz /= nl
        out[0] += nx * r
        out[1] += ny * r
        out[2] += nz * r
      }
    })
    return hit
  }

  /**
   * Highest surface under (x, z) (Unity space) that lies below `top`, or -Infinity. Casts a few
   * vertical rays across a disc of `radius`, so grates and stair edges still hold the walker up.
   */
  groundBelow(x: number, z: number, top: number, radius: number) {
    const grid = this.grid
    if (!grid) return -Infinity
    let best = -Infinity
    const v = grid.tris
    const r = radius * 0.7
    const rays = [x, z, x + r, z, x - r, z, x, z + r, x, z - r]
    grid.query(x - radius, z - radius, x + radius, z + radius, (t) => {
      const o = t * 9
      for (let i = 0; i < rays.length; i += 2) {
        const h = heightOnTriangle(v, o, rays[i], rays[i + 1])
        if (h !== null && h <= top && h > best) best = h
      }
    })
    return best
  }

  dispose() {
    this.disposed = true
    this.grid = null
    this.meshCache.clear()
  }
}

/** Height of triangle o at (x, z), if (x, z) lies inside its XZ projection. */
function heightOnTriangle(v: Float32Array, o: number, x: number, z: number): number | null {
  const ax = v[o], az = v[o + 2]
  const bx = v[o + 3], bz = v[o + 5]
  const cx = v[o + 6], cz = v[o + 8]
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
  if (Math.abs(det) < 1e-9) return null
  const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det
  const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det
  const l3 = 1 - l1 - l2
  if (l1 < -1e-5 || l2 < -1e-5 || l3 < -1e-5) return null
  return l1 * v[o + 1] + l2 * v[o + 4] + l3 * v[o + 7]
}

function multiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array) {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] = a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1] + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3]
    }
  }
}
