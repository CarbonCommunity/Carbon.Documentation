import { SIDE_STEP } from '../unity/builtin-meshes'
import { isMirrored, type MeshData, turnAround } from '../unity/mesh'

/**
 * Bakes one-off content (monuments, hand-built level cells) into world-space buffers, merged per
 * material, LOD band, HLOD band, size class and cell. Pure and dependency-free, so it runs in a
 * worker: on the main thread the per-vertex work of a big monument stalls frames.
 */

/** Static (merged) batches are split into cells this big, so LOD and culling stay local. */
export const STATIC_CELL = 48
/** The coarsest detail level (lodMax Infinity) in bigger ones: it has few triangles, and every group is a draw. */
export const COARSE_CELL = 96

export interface MergeItem {
  /** Index into MergeInput.meshes. */
  mesh: number
  matrix: number[]
  lodCenter: [number, number, number]
  lodMin: number
  lodMax: number
  castShadows: boolean
  isShadowOnly?: boolean
  materials: (string | null)[]
  hlodMax?: number
  hlodCenter?: [number, number, number]
}

export interface MergeInput {
  items: MergeItem[]
  meshes: (MeshData | null)[]
  /** Column-major 4x4 per placement. */
  placements: Float32Array
  /** placements × items: 1 where the item shows for that placement (BiomeVisuals). */
  visible: Uint8Array
  /** Materials that resolved; submeshes with any other are skipped. */
  materials: string[]
  /** Those that repeat by the size of what they are on, which merging would lose (MaterialEntry.tiled). */
  tiled: string[]
}

/** What the render thread sends: mesh keys instead of meshes, which the worker decodes itself. */
export interface MergeRequest extends Omit<MergeInput, 'meshes'> {
  meshKeys: string[]
}

export interface MergeResult {
  groups: MergedGroup[]
  /** Bounding radius per mesh key at unit scale, -1 where the mesh failed to load. */
  radii: number[]
}

export interface MergedGroup {
  material: string
  /** The item that opened the group: its LOD band, shadows and HLOD limit apply to all of it. */
  item: number
  /** Placement whose transform places the item's HLOD centre. */
  placement: number
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  uv1s: Float32Array
  colors: Uint8Array
  indices: Uint16Array | Uint32Array
  center: [number, number, number]
  radius: number
  /** Bounding sphere of the merged vertices (x, y, z, r), so the render thread never scans them. */
  sphere: [number, number, number, number]
  /** The STATIC_CELL it is in (staticCellKey), or COARSE_CELL. */
  cell: number
  /** Its highest point. */
  top: number
  /** Its least x, y, z and most x, y, z. */
  box: number[]
}

/** One number per cell, from a world position. */
export function staticCellKey(x: number, z: number, size = STATIC_CELL) {
  return (Math.floor(x / size) + 1024) * 2048 + Math.floor(z / size) + 1024
}

function bounds(positions: Float32Array): { sphere: [number, number, number, number]; top: number; box: number[] } {
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2
  let r2 = 0
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - cx, dy = positions[i + 1] - cy, dz = positions[i + 2] - cz
    r2 = Math.max(r2, dx * dx + dy * dy + dz * dz)
  }
  return { sphere: [cx, cy, cz, Math.sqrt(r2)], top: maxY, box: [minX, minY, minZ, maxX, maxY, maxZ] }
}

class Grow<T extends Float32Array | Uint8Array | Uint32Array> {
  length = 0
  constructor(
    public array: T,
    private readonly make: (n: number) => T
  ) {}
  reserve(extra: number) {
    if (this.length + extra <= this.array.length) {
      return
    }
    let size = Math.max(64, this.array.length * 2)
    while (size < this.length + extra) {
      size *= 2
    }
    const next = this.make(size)
    next.set(this.array.subarray(0, this.length))
    this.array = next
  }
  done(): T {
    return this.array.slice(0, this.length) as T
  }
}

const f32 = (n: number) => new Float32Array(n)

class Builder {
  positions = new Grow(f32(0), f32)
  normals = new Grow(f32(0), f32)
  uvs = new Grow(f32(0), f32)
  uv1s = new Grow(f32(0), f32)
  colors = new Grow(new Uint8Array(0), (n) => new Uint8Array(n))
  indices = new Grow(new Uint32Array(0), (n) => new Uint32Array(n))
  vertices = 0
  cx = 0
  cy = 0
  cz = 0
  items = 0
  radius = 0
  constructor(
    readonly material: string,
    readonly item: number,
    readonly placement: number,
    readonly cell: number
  ) {}
}

function multiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array) {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
}

/** Inverse transpose of the upper 3x3, row-major into out[0..8]. */
function normalMatrix(m: Float64Array, out: Float64Array) {
  const a = m[0], b = m[1], c = m[2]
  const d = m[4], e = m[5], f = m[6]
  const g = m[8], h = m[9], i = m[10]
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  const inv = det !== 0 ? 1 / det : 0
  // Cofactor matrix / det = inverse transpose; maps n' = M^-T n with n in column form.
  out[0] = A * inv
  out[1] = B * inv
  out[2] = C * inv
  out[3] = -(b * i - c * h) * inv
  out[4] = (a * i - c * g) * inv
  out[5] = -(a * h - b * g) * inv
  out[6] = (b * f - c * e) * inv
  out[7] = -(a * f - c * d) * inv
  out[8] = (a * e - b * d) * inv
}

function maxScale(m: Float64Array) {
  return Math.sqrt(Math.max(m[0] * m[0] + m[1] * m[1] + m[2] * m[2], m[4] * m[4] + m[5] * m[5] + m[6] * m[6], m[8] * m[8] + m[9] * m[9] + m[10] * m[10]))
}

export function mergeStatic(input: MergeInput): MergedGroup[] {
  const { items, meshes, placements, visible } = input
  const valid = new Set(input.materials)
  const tiled = new Set(input.tiled)
  const placementCount = placements.length / 16
  const builders = new Map<string, Builder>()
  const world = new Float64Array(16)
  const nm = new Float64Array(9)
  // Vertex remap per submesh, reset by bumping a stamp instead of clearing.
  let remap = new Int32Array(65536)
  let remapStamp = new Int32Array(remap.length)
  let stamp = 0

  for (let p = 0; p < placementCount; p++) {
    const placement = placements.subarray(p * 16, p * 16 + 16)
    for (let it = 0; it < items.length; it++) {
      if (!visible[p * items.length + it]) {
        continue
      }
      const item = items[it]
      const mesh = meshes[item.mesh]
      if (!mesh) {
        continue
      }
      multiply(placement, item.matrix, world)
      normalMatrix(world, nm)
      const isTurned = isMirrored(world)
      const lc = item.lodCenter
      const cx = placement[0] * lc[0] + placement[4] * lc[1] + placement[8] * lc[2] + placement[12]
      const cy = placement[1] * lc[0] + placement[5] * lc[1] + placement[9] * lc[2] + placement[13]
      const cz = placement[2] * lc[0] + placement[6] * lc[1] + placement[10] * lc[2] + placement[14]
      const radius = Math.hypot(...mesh.boundsExtent) * maxScale(world)
      // Draw distances go by size, so what is merged is within a factor of four.
      const sizeClass = Math.max(-1, Math.min(3, Math.floor(Math.log2(Math.max(radius, 0.01)) / 2)))
      const cell = staticCellKey(cx, cz, item.lodMax === Infinity ? COARSE_CELL : STATIC_CELL)
      const hlod = item.hlodMax !== undefined && item.hlodCenter ? `${item.hlodMax}|${item.hlodCenter.join(',')}|${p}` : '-'
      const pos = mesh.positions
      const nrm = mesh.normals
      const uv0 = mesh.uv0
      const uv1 = mesh.uv1 ?? mesh.uv0
      const col = mesh.colors
      if (mesh.vertexCount > remap.length) {
        remap = new Int32Array(mesh.vertexCount)
        remapStamp = new Int32Array(mesh.vertexCount)
        stamp = 0
      }
      const table = remap
      for (let s = 0; s < mesh.submeshes.length; s++) {
        const materialKey = item.materials[Math.min(s, item.materials.length - 1)]
        if (!materialKey || !valid.has(materialKey)) {
          continue
        }
        const key = `${materialKey}|${item.lodMin}|${item.lodMax}|${sizeClass}|${cell}|${item.castShadows}|${!!item.isShadowOnly}|${hlod}`
        let b = builders.get(key)
        if (!b) {
          b = new Builder(materialKey, it, p, cell)
          builders.set(key, b)
        }
        b.cx += cx
        b.cy += cy
        b.cz += cz
        b.items++
        b.radius = Math.max(b.radius, radius)
        const sub = mesh.submeshes[s]
        const isTiled = tiled.has(materialKey)
        stamp++
        b.indices.reserve(sub.count)
        const firstIndex = b.indices.length
        // Only the vertices this submesh uses are baked.
        for (let k = 0; k < sub.count; k++) {
          const v = mesh.indices[sub.start + k]
          let mapped: number
          if (remapStamp[v] === stamp) {
            mapped = table[v]
          } else {
            remapStamp[v] = stamp
            mapped = b.vertices++
            table[v] = mapped
            b.positions.reserve(3)
            b.normals.reserve(3)
            b.uvs.reserve(2)
            b.uv1s.reserve(2)
            b.colors.reserve(4)
            const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]
            const P = b.positions
            P.array[P.length++] = world[0] * x + world[4] * y + world[8] * z + world[12]
            P.array[P.length++] = world[1] * x + world[5] * y + world[9] * z + world[13]
            P.array[P.length++] = world[2] * x + world[6] * y + world[10] * z + world[14]
            const N = b.normals
            if (nrm) {
              const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2]
              // nm holds the cofactor rows; n' = cof * n.
              let ox = nm[0] * nx + nm[3] * ny + nm[6] * nz
              let oy = nm[1] * nx + nm[4] * ny + nm[7] * nz
              let oz = nm[2] * nx + nm[5] * ny + nm[8] * nz
              const len = Math.hypot(ox, oy, oz) || 1
              ox /= len
              oy /= len
              oz /= len
              N.array[N.length++] = ox
              N.array[N.length++] = oy
              N.array[N.length++] = oz
            } else {
              N.array[N.length++] = 0
              N.array[N.length++] = 1
              N.array[N.length++] = 0
            }
            const U = b.uvs
            U.array[U.length++] = uv0 ? uv0[v * 2] : 0
            U.array[U.length++] = uv0 ? uv0[v * 2 + 1] : 0
            const U1 = b.uv1s
            if (isTiled && uv1) {
              const side = Math.floor(uv1[v * 2] / SIDE_STEP + 1e-3)
              const across = side === 1 ? 8 : 0
              const up = side === 2 ? 8 : 4
              U1.array[U1.length++] = side * SIDE_STEP + (uv1[v * 2] - side * SIDE_STEP) * Math.hypot(world[across], world[across + 1], world[across + 2])
              U1.array[U1.length++] = uv1[v * 2 + 1] * Math.hypot(world[up], world[up + 1], world[up + 2])
            } else {
              U1.array[U1.length++] = uv1 ? uv1[v * 2] : 0
              U1.array[U1.length++] = uv1 ? uv1[v * 2 + 1] : 0
            }
            const C = b.colors
            if (col) {
              for (let c = 0; c < 4; c++) {
                C.array[C.length++] = Math.round(Math.min(1, Math.max(0, col[v * 4 + c])) * 255)
              }
            } else {
              C.array[C.length++] = 255
              C.array[C.length++] = 255
              C.array[C.length++] = 255
              C.array[C.length++] = 255
            }
          }
          b.indices.array[b.indices.length++] = mapped
        }
        if (isTurned) {
          turnAround(b.indices.array, firstIndex, b.indices.length)
        }
      }
    }
  }

  const out: MergedGroup[] = []
  for (const b of builders.values()) {
    if (b.indices.length === 0) {
      continue
    }
    const indices32 = b.indices.done()
    const positions = b.positions.done()
    out.push({
      material: b.material,
      item: b.item,
      placement: b.placement,
      positions,
      normals: b.normals.done(),
      uvs: b.uvs.done(),
      uv1s: b.uv1s.done(),
      colors: b.colors.done(),
      indices: b.vertices > 65535 ? indices32 : Uint16Array.from(indices32),
      center: [b.cx / b.items, b.cy / b.items, b.cz / b.items],
      radius: b.radius,
      ...bounds(positions),
      cell: b.cell,
    })
  }
  return out
}

/** Every buffer a merge result holds, for transferring it out of the worker. */
export function mergeTransferables(groups: MergedGroup[]): ArrayBuffer[] {
  const out: ArrayBuffer[] = []
  for (const g of groups) {
    out.push(g.positions.buffer as ArrayBuffer, g.normals.buffer as ArrayBuffer, g.uvs.buffer as ArrayBuffer, g.uv1s.buffer as ArrayBuffer, g.colors.buffer as ArrayBuffer, g.indices.buffer as ArrayBuffer)
  }
  return out
}

export const mergedBytes = (groups: MergedGroup[]) => mergeTransferables(groups).reduce((sum, buffer) => sum + buffer.byteLength, 0)
