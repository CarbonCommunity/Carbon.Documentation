import type { MeshData, MeshSkin } from '../unity/mesh'
import { Records } from './binary'

const RENDER_MAGIC = 0x534d5246 // "FRMS"
const RENDER_VERSION = 5
const PLAIN_MAGIC = 0x48534d46
const PLAIN_VERSION = 2
const INDEX_32 = 1
/** A made-up level of detail that uses another mesh's vertices. The ones drawn here never are. */
const SHARED_VERTICES = 8
const SKIN_WEIGHTS = 4

const enum Attribute {
  Position = 0,
  Normal = 1,
  Tangent = 2,
  Color = 3,
  UV0 = 4,
  UV1 = 5,
  UV2 = 6,
  BlendWeight = 12,
  BlendIndices = 13,
}

const enum Encoding {
  Plain = 0,
  Octahedral = 1,
  /** Steps in a box. */
  Grid = 2,
}

interface Stream {
  attribute: number
  format: number
  dimension: number
  encoding: number
  stride: number
  offset: number
  origin: number[]
  scale: number[]
}

const FORMAT_SIZE = [4, 2, 1, 1, 2, 2, 1, 1, 2, 2, 4, 4]

function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 0x1f
  const f = h & 0x3ff
  if (e === 0) return sign * 2 ** -14 * (f / 1024)
  if (e === 0x1f) return f ? NaN : sign * Infinity
  return sign * 2 ** (e - 15) * (1 + f / 1024)
}

function component(r: Records, format: number, at: number): number {
  const v = r.view
  switch (format) {
    case 0:
      return v.getFloat32(at, true)
    case 1:
      return halfToFloat(v.getUint16(at, true))
    case 2:
      return v.getUint8(at) / 255
    case 3:
      return Math.max(v.getInt8(at) / 127, -1)
    case 4:
      return v.getUint16(at, true) / 65535
    case 5:
      return Math.max(v.getInt16(at, true) / 32767, -1)
    case 6:
      return v.getUint8(at)
    case 7:
      return v.getInt8(at)
    case 8:
      return v.getUint16(at, true)
    case 9:
      return v.getInt16(at, true)
    case 10:
      return v.getUint32(at, true)
    default:
      return v.getInt32(at, true)
  }
}

/** Reads one attribute of every vertex. What a mesh leaves out is 0, or 1 for a fourth number. */
function attribute(r: Records, streams: Stream[], which: Attribute, size: number, count: number): Float32Array | null {
  const s = streams.find((x) => x.attribute === which)
  if (!s) {
    return null
  }
  const out = new Float32Array(count * size)
  const step = FORMAT_SIZE[s.format]
  for (let v = 0; v < count; v++) {
    const at = s.offset + v * s.stride
    if (s.encoding === Encoding.Octahedral) {
      let x = Math.max(r.view.getInt16(at, true) / 32767, -1)
      let y = Math.max(r.view.getInt16(at + 2, true) / 32767, -1)
      const z = 1 - Math.abs(x) - Math.abs(y)
      const fold = Math.max(-z, 0)
      x += x >= 0 ? -fold : fold
      y += y >= 0 ? -fold : fold
      const length = Math.hypot(x, y, z)
      out[v * size] = x / length
      out[v * size + 1] = y / length
      out[v * size + 2] = z / length
      if (size > 3) out[v * size + 3] = 1
      continue
    }
    for (let i = 0; i < size; i++) {
      if (i >= s.dimension) {
        out[v * size + i] = i === 3 && which !== Attribute.BlendWeight && which !== Attribute.BlendIndices ? 1 : 0
      } else if (s.encoding === Encoding.Grid) {
        out[v * size + i] = s.origin[i] + r.u16(at + i * 2) * s.scale[i]
      } else {
        out[v * size + i] = component(r, s.format, at + i * step)
      }
    }
  }
  return out
}

const vector = (r: Records, at: number): [number, number, number] => [r.f32(at), r.f32(at + 4), r.f32(at + 8)]

/** The mesh Ferrite draws: small groups of triangles, each with its own short list of vertices. */
export function decodeRenderMesh(bytes: Uint8Array): MeshData | null {
  const r = new Records(bytes)
  if (r.u32(0) !== RENDER_MAGIC || r.u16(4) !== RENDER_VERSION) {
    throw new Error('This Ferrite client stores its meshes in a way that can’t be read here')
  }
  const flags = r.u32(8)
  const vertexCount = r.i32(48)
  if (!vertexCount || flags & SHARED_VERTICES) {
    return null
  }
  const section = r.section(120)
  const streams = Array.from({ length: section.count }, (_, i): Stream => {
    const at = section.offset + i * 48
    const four = (from: number) => [0, 4, 8, 12].map((x) => r.f32(from + x))
    return { attribute: r.u8(at), format: r.u8(at + 1), dimension: r.u8(at + 2), encoding: r.u8(at + 3), stride: r.i32(at + 4), offset: Number(r.i64(at + 8)), origin: four(at + 16), scale: four(at + 32) }
  })
  const positions = attribute(r, streams, Attribute.Position, 3, vertexCount)
  if (!positions) {
    return null
  }

  const is32 = (flags & INDEX_32) !== 0
  const groups = r.section(152)
  const vertices = r.section(168).offset
  const triangles = r.section(184).offset
  const indices = vertexCount > 65535 ? new Uint32Array(r.i32(52) * 3) : new Uint16Array(r.i32(52) * 3)
  for (let g = 0; g < groups.count; g++) {
    const at = groups.offset + g * 64
    const firstVertex = r.u32(at + 48)
    const firstTriangle = triangles + r.u32(at + 52)
    const firstIndex = r.u32(at + 56)
    const count = r.u8(at + 61) * 3
    for (let i = 0; i < count; i++) {
      const vertex = firstVertex + r.u8(firstTriangle + i)
      indices[firstIndex + i] = is32 ? r.u32(vertices + vertex * 4) : r.u16(vertices + vertex * 2)
    }
  }
  const parts = r.section(136)
  const submeshes = Array.from({ length: parts.count }, (_, i) => ({ start: r.i32(parts.offset + i * 56), count: r.i32(parts.offset + i * 56 + 4) }))

  const name = r.section(232)
  const read = (which: Attribute, size: number) => attribute(r, streams, which, size, vertexCount)
  const skin = flags & SKIN_WEIGHTS ? readSkin(r, read) : null
  return {
    ...(skin ? { skin } : {}),
    name: r.text(name.offset, name.offset + name.count),
    vertexCount,
    positions,
    normals: read(Attribute.Normal, 3),
    tangents: null,
    colors: read(Attribute.Color, 4),
    uv0: read(Attribute.UV0, 2),
    uv1: read(Attribute.UV1, 2),
    indices,
    submeshes,
    boundsCenter: vector(r, 80),
    boundsExtent: vector(r, 92),
  }
}

function readSkin(r: Records, read: (which: Attribute, size: number) => Float32Array | null): MeshSkin | null {
  const { offset, count } = r.section(248)
  const indices = read(Attribute.BlendIndices, 4)
  if (!count || !indices) {
    return null
  }
  const bindPoses = new Float32Array(count * 16)
  for (let b = 0; b < count; b++) {
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 4; column++) {
        bindPoses[b * 16 + column * 4 + row] = r.f32(offset + b * 64 + row * 16 + column * 4)
      }
    }
    bindPoses[b * 16 + 15] = 1
  }
  let weights = read(Attribute.BlendWeight, 4)
  if (!weights) {
    weights = new Float32Array(indices.length)
    for (let v = 0; v < weights.length; v += 4) {
      weights[v] = 1
    }
  }
  return { uv2: read(Attribute.UV2, 2), bindPoses, indices: Uint16Array.from(indices), weights }
}

/** A mesh that is only bumped into, and never drawn. */
export function decodePlainMesh(bytes: Uint8Array): MeshData | null {
  const r = new Records(bytes)
  if (r.u32(0) !== PLAIN_MAGIC || r.u16(4) !== PLAIN_VERSION) {
    throw new Error('This Ferrite client stores its meshes in a way that can’t be read here')
  }
  const vertexCount = r.i32(24)
  const section = r.section(56)
  const streams = Array.from({ length: section.count }, (_, i): Stream => {
    const at = section.offset + i * 16
    return { attribute: r.u8(at), format: r.u8(at + 1), dimension: r.u8(at + 2), encoding: Encoding.Plain, stride: r.i32(at + 4), offset: Number(r.i64(at + 8)), origin: [], scale: [] }
  })
  const positions = vertexCount ? attribute(r, streams, Attribute.Position, 3, vertexCount) : null
  if (!positions) {
    return null
  }
  const is32 = (r.u32(8) & INDEX_32) !== 0
  const list = r.section(88)
  const indices = vertexCount > 65535 ? new Uint32Array(list.count) : new Uint16Array(list.count)
  for (let i = 0; i < list.count; i++) {
    indices[i] = is32 ? r.u32(list.offset + i * 4) : r.u16(list.offset + i * 2)
  }
  const parts = r.section(72)
  const submeshes = Array.from({ length: parts.count }, (_, i) => {
    const at = parts.offset + i * 48
    const start = r.i32(at)
    const count = r.i32(at + 4)
    const base = r.i32(at + 8)
    for (let x = start; base && x < start + count; x++) {
      indices[x] += base
    }
    return { start, count: r.i32(at + 12) === 0 ? count : 0 }
  })
  const name = r.section(120)
  return {
    name: r.text(name.offset, name.offset + name.count),
    vertexCount,
    positions,
    normals: attribute(r, streams, Attribute.Normal, 3, vertexCount),
    tangents: null,
    colors: attribute(r, streams, Attribute.Color, 4, vertexCount),
    uv0: attribute(r, streams, Attribute.UV0, 2, vertexCount),
    uv1: attribute(r, streams, Attribute.UV1, 2, vertexCount),
    indices,
    submeshes,
    boundsCenter: vector(r, 32),
    boundsExtent: vector(r, 44),
  }
}
