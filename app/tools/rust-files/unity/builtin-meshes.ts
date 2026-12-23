import type { AssetFile } from '../asset-source'
import type { AssetKey } from './asset-database'
import type { MeshData } from './mesh'
import type { PPtr } from './serialized-file'

/**
 * The shapes that come with Unity itself. Prefabs point at them (all of the cubes for map makers do), but
 * the game's files don't hold them, so they are made here with the sizes and UVs Unity gives them.
 */
const FILE = 'unity default resources'
/** What Ferrite's files call that file. */
const FILE_GUID = /^0+e0+$/

const CUBE = 10202
const CYLINDER = 10206
const SPHERE = 10207
const CAPSULE = 10208
const PLANE = 10209
const QUAD = 10210
const SHAPES = new Set([CUBE, CYLINDER, SPHERE, CAPSULE, PLANE, QUAD])

/** The key of the built-in shape a mesh reference leads to, or null when it leads to something else. */
export function builtinMeshKey(file: AssetFile, pptr: PPtr | null | undefined): AssetKey | null {
  if (!pptr || pptr.m_FileID === 0 || !SHAPES.has(Number(pptr.m_PathID))) {
    return null
  }
  const { externals, guidOf } = file as { externals?: string[]; guidOf?: (fileID: number) => string }
  const isBuiltin = externals ? !!externals[pptr.m_FileID - 1]?.toLowerCase().endsWith(FILE) : !!guidOf && FILE_GUID.test(guidOf.call(file, pptr.m_FileID))
  return isBuiltin ? `${FILE}:${pptr.m_PathID}` : null
}

/**
 * Cubes for map makers repeat their texture by how large the cube is, which goes by the way a side faces.
 * The second UVs say so: this much added to u for each axis (0: along z, 1: along x, 2: up). Whole
 * numbers, so a texture that uses them looks the same.
 */
export const SIDE_STEP = 4096

class Shape {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly uvs: number[] = []
  private readonly sides: number[] = []
  private readonly indices: number[] = []

  /** A grid of columns × rows cells. `at` gives position and normal for u and v from 0 to 1. */
  grid(columns: number, rows: number, at: (u: number, v: number) => [number[], number[]], side = 0) {
    const first = this.positions.length / 3
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= columns; x++) {
        const [position, normal] = at(x / columns, y / rows)
        this.positions.push(...position)
        this.normals.push(...normal)
        this.uvs.push(x / columns, y / rows)
        this.sides.push(x / columns + side * SIDE_STEP, y / rows)
      }
    }
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const a = first + y * (columns + 1) + x
        const b = a + columns + 1
        this.triangle(a, b, a + 1)
        this.triangle(a + 1, b, b + 1)
      }
    }
    return this
  }

  /** Turned so that it faces the way its normals point. */
  private triangle(a: number, b: number, c: number) {
    const p = (i: number, k: number) => this.positions[i * 3 + k]
    const e = [0, 1, 2].map((k) => p(b, k) - p(a, k))
    const f = [0, 1, 2].map((k) => p(c, k) - p(a, k))
    const face = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    if (Math.hypot(...face) < 1e-9) {
      return
    }
    const facing = face.reduce((sum, x, k) => sum + x * (this.normals[a * 3 + k] + this.normals[b * 3 + k] + this.normals[c * 3 + k]), 0)
    this.indices.push(a, ...(facing > 0 ? [b, c] : [c, b]))
  }

  done(name: string, boundsExtent: [number, number, number]): MeshData {
    return {
      name,
      vertexCount: this.positions.length / 3,
      positions: Float32Array.from(this.positions),
      normals: Float32Array.from(this.normals),
      tangents: null,
      colors: null,
      uv0: Float32Array.from(this.uvs),
      uv1: Float32Array.from(this.sides),
      indices: Uint16Array.from(this.indices),
      submeshes: [{ start: 0, count: this.indices.length }],
      boundsCenter: [0, 0, 0],
      boundsExtent,
    }
  }
}

/** Upright round shapes: a ball, or a ball pulled apart by `half` above and below its middle. */
function round(half: number) {
  return (u: number, v: number): [number[], number[]] => {
    const around = u * Math.PI * 2
    const up = (v - 0.5) * Math.PI
    const normal = [Math.cos(around) * Math.cos(up), Math.sin(up), Math.sin(around) * Math.cos(up)]
    return [[normal[0] * 0.5, normal[1] * 0.5 + (v < 0.5 ? -half : half), normal[2] * 0.5], normal]
  }
}

/** Null for a key that isn't one of the shapes. */
export function builtinMesh(key: AssetKey): MeshData | null {
  if (!key.startsWith(`${FILE}:`)) {
    return null
  }
  const shape = new Shape()
  switch (Number(key.slice(FILE.length + 1))) {
    case CUBE:
      for (const side of [1, -1]) {
        shape.grid(1, 1, (u, v) => [[(0.5 - u) * side, v - 0.5, side / 2], [0, 0, side]])
        shape.grid(1, 1, (u, v) => [[side / 2, v - 0.5, (u - 0.5) * side], [side, 0, 0]], 1)
        shape.grid(1, 1, (u, v) => [[u - 0.5, side / 2, (v - 0.5) * side], [0, side, 0]], 2)
      }
      return shape.done('Cube', [0.5, 0.5, 0.5])
    case CYLINDER:
      shape.grid(20, 1, (u, v) => {
        const [x, z] = [Math.cos(u * Math.PI * 2), Math.sin(u * Math.PI * 2)]
        return [[x / 2, v * 2 - 1, z / 2], [x, 0, z]]
      })
      for (const side of [1, -1]) {
        shape.grid(20, 1, (u, v) => [[(Math.cos(u * Math.PI * 2) * v) / 2, side, (Math.sin(u * Math.PI * 2) * v) / 2], [0, side, 0]])
      }
      return shape.done('Cylinder', [0.5, 1, 0.5])
    case SPHERE:
      return shape.grid(24, 16, round(0)).done('Sphere', [0.5, 0.5, 0.5])
    case CAPSULE:
      return shape.grid(24, 17, round(0.5)).done('Capsule', [0.5, 1, 0.5])
    case PLANE:
      return shape.grid(10, 10, (u, v) => [[5 - u * 10, 0, 5 - v * 10], [0, 1, 0]]).done('Plane', [5, 0, 5])
    case QUAD:
      return shape.grid(1, 1, (u, v) => [[u - 0.5, v - 0.5, 0], [0, 0, -1]]).done('Quad', [0.5, 0.5, 0])
    default:
      return null
  }
}
