import type { AssetDatabase, StreamingInfo } from './asset-database'

/** Decoded mesh, in Unity's own (left-handed) space: the viewer mirrors the whole world once instead. */
export interface MeshData {
  name: string
  vertexCount: number
  positions: Float32Array
  normals: Float32Array | null
  tangents: Float32Array | null
  colors: Float32Array | null
  /** Vertex colours as normalized bytes (white where the mesh has none), packed by the asset worker. */
  colors8?: Uint8Array
  uv0: Float32Array | null
  uv1: Float32Array | null
  indices: Uint16Array | Uint32Array
  /** Index ranges per submesh, in indices (not bytes). */
  submeshes: { start: number; count: number }[]
  boundsCenter: [number, number, number]
  boundsExtent: [number, number, number]
  /** Only for meshes made to follow a skeleton. */
  skin?: MeshSkin
}

/** Whether a column-major 4x4 mirrors what it places. That turns its triangles around, so their backs would show. */
export function isMirrored(m: ArrayLike<number>) {
  return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0
}

/** Turns every triangle from `start` on around, in place: what a mirrored copy needs to look right. */
export function turnAround<T extends Uint16Array | Uint32Array>(indices: T, start = 0, end = indices.length): T {
  for (let i = start; i + 2 < end; i += 3) {
    const second = indices[i + 1]
    indices[i + 1] = indices[i + 2]
    indices[i + 2] = second
  }
  return indices
}

export interface MeshSkin {
  /** A third UV set. Heads have one for beards. */
  uv2: Float32Array | null
  /** One column-major 4x4 per bone: mesh space to the bone's own space, in the pose the mesh was made in. */
  bindPoses: Float32Array
  /** Four bones per vertex, and how much each one pulls. */
  indices: Uint16Array
  weights: Float32Array
}

const enum VertexFormat {
  Float32 = 0,
  Float16 = 1,
  UNorm8 = 2,
  SNorm8 = 3,
  UNorm16 = 4,
  SNorm16 = 5,
  UInt8 = 6,
  SInt8 = 7,
  UInt16 = 8,
  SInt16 = 9,
  UInt32 = 10,
  SInt32 = 11,
}

const FORMAT_SIZE = [4, 2, 1, 1, 2, 2, 1, 1, 2, 2, 4, 4]

const CHANNEL_POSITION = 0
const CHANNEL_NORMAL = 1
const CHANNEL_TANGENT = 2
const CHANNEL_COLOR = 3
const CHANNEL_UV0 = 4
const CHANNEL_UV1 = 5
const CHANNEL_UV2 = 6
const CHANNEL_BLEND_WEIGHT = 12
const CHANNEL_BLEND_INDICES = 13

interface Channel {
  stream: number
  offset: number
  format: number
  dimension: number
}

function halfToFloat(h: number): number {
  const s = (h & 0x8000) >> 15
  const e = (h & 0x7c00) >> 10
  const f = h & 0x03ff
  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024)
  }
  if (e === 0x1f) {
    return f ? NaN : (s ? -1 : 1) * Infinity
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024)
}

function findBytes(vertexData: any): Uint8Array {
  // The typeless vertex blob's field name differs between Unity versions ("m_DataSize" / "_typelessdata").
  for (const key in vertexData) {
    if (vertexData[key] instanceof Uint8Array) {
      return vertexData[key]
    }
  }
  return new Uint8Array(0)
}

export async function decodeMesh(mesh: any, db: AssetDatabase): Promise<MeshData | null> {
  if (mesh.m_MeshCompression && mesh.m_MeshCompression !== 0) {
    return null // Compressed meshes aren't used by Rust's world content.
  }
  const vertexData = mesh.m_VertexData
  const vertexCount: number = vertexData.m_VertexCount
  if (!vertexCount) {
    return null
  }

  let data = findBytes(vertexData)
  const stream = mesh.m_StreamData as StreamingInfo | undefined
  if (data.length === 0 && stream && stream.size > 0) {
    data = (await db.readStream(stream)) ?? new Uint8Array(0)
  }
  if (data.length === 0) {
    return null
  }

  const channels: Channel[] = vertexData.m_Channels
  // Each stream holds the channels pointing at it, interleaved; streams follow each other, 16-byte aligned.
  const streamStrides: number[] = []
  for (const c of channels) {
    if (c.dimension === 0) {
      continue
    }
    const end = c.offset + FORMAT_SIZE[c.format] * (c.dimension & 0xf)
    streamStrides[c.stream] = Math.max(streamStrides[c.stream] ?? 0, end)
  }
  const streamOffsets: number[] = []
  let offset = 0
  for (let s = 0; s < streamStrides.length; s++) {
    streamOffsets[s] = offset
    offset += (streamStrides[s] ?? 0) * vertexCount
    offset = Math.ceil(offset / 16) * 16
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const readChannel = (index: number, outDimension: number): Float32Array | null => {
    const c = channels[index]
    if (!c || c.dimension === 0) {
      return null
    }
    const dimension = c.dimension & 0xf
    const stride = streamStrides[c.stream]
    const base = streamOffsets[c.stream] + c.offset
    const size = FORMAT_SIZE[c.format]
    const out = new Float32Array(vertexCount * outDimension)
    if (base + stride * (vertexCount - 1) + size * dimension > data.length) {
      return null
    }
    for (let v = 0; v < vertexCount; v++) {
      let p = base + v * stride
      for (let d = 0; d < outDimension; d++) {
        let value = 0
        if (d < dimension) {
          switch (c.format) {
            case VertexFormat.Float32:
              value = view.getFloat32(p, true)
              break
            case VertexFormat.Float16:
              value = halfToFloat(view.getUint16(p, true))
              break
            case VertexFormat.UNorm8:
              value = data[p] / 255
              break
            case VertexFormat.SNorm8:
              value = Math.max(view.getInt8(p) / 127, -1)
              break
            case VertexFormat.UNorm16:
              value = view.getUint16(p, true) / 65535
              break
            case VertexFormat.SNorm16:
              value = Math.max(view.getInt16(p, true) / 32767, -1)
              break
            case VertexFormat.UInt8:
              value = data[p]
              break
            case VertexFormat.SInt8:
              value = view.getInt8(p)
              break
            case VertexFormat.UInt16:
              value = view.getUint16(p, true)
              break
            case VertexFormat.SInt16:
              value = view.getInt16(p, true)
              break
            case VertexFormat.UInt32:
              value = view.getUint32(p, true)
              break
            case VertexFormat.SInt32:
              value = view.getInt32(p, true)
              break
          }
          p += size
        } else if (d === 3 && index < CHANNEL_BLEND_WEIGHT) {
          value = 1
        }
        out[v * outDimension + d] = value
      }
    }
    return out
  }

  const positions = readChannel(CHANNEL_POSITION, 3)
  if (!positions) {
    return null
  }

  // Index buffer: 16- or 32-bit; submesh base vertices are folded into the indices.
  const indexBytes: Uint8Array = mesh.m_IndexBuffer
  const use32 = mesh.m_IndexFormat === 1
  const indexSize = use32 ? 4 : 2
  const totalIndices = Math.floor(indexBytes.length / indexSize)
  const ib = new DataView(indexBytes.buffer, indexBytes.byteOffset, indexBytes.byteLength)
  const submeshes: { start: number; count: number }[] = []
  const needs32 = use32 || mesh.m_SubMeshes.some((s: any) => s.baseVertex > 0 && s.baseVertex + s.vertexCount > 65535) || vertexCount > 65535
  const indices = needs32 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices)
  for (let i = 0; i < totalIndices; i++) {
    indices[i] = use32 ? ib.getUint32(i * 4, true) : ib.getUint16(i * 2, true)
  }
  for (const s of mesh.m_SubMeshes) {
    const start = Math.floor(s.firstByte / indexSize)
    const count = s.topology === 0 ? s.indexCount : 0 // only triangle lists
    if (s.baseVertex) {
      for (let i = start; i < start + s.indexCount; i++) {
        indices[i] += s.baseVertex
      }
    }
    submeshes.push({ start, count })
  }

  const aabb = mesh.m_LocalAABB
  const skin = readSkin(mesh.m_BindPose ?? [], readChannel(CHANNEL_BLEND_INDICES, 4), readChannel(CHANNEL_BLEND_WEIGHT, 4), vertexCount)
  if (skin) {
    skin.uv2 = readChannel(CHANNEL_UV2, 2)
  }
  return {
    ...(skin ? { skin } : {}),
    name: mesh.m_Name,
    vertexCount,
    positions,
    normals: readChannel(CHANNEL_NORMAL, 3),
    tangents: readChannel(CHANNEL_TANGENT, 4),
    colors: readChannel(CHANNEL_COLOR, 4),
    uv0: readChannel(CHANNEL_UV0, 2),
    uv1: readChannel(CHANNEL_UV1, 2),
    indices,
    submeshes,
    boundsCenter: [aabb.m_Center.x, aabb.m_Center.y, aabb.m_Center.z],
    boundsExtent: [aabb.m_Extent.x, aabb.m_Extent.y, aabb.m_Extent.z],
  }
}

function readSkin(poses: any[], indices: Float32Array | null, weights: Float32Array | null, vertexCount: number): MeshSkin | null {
  if (poses.length === 0 || !indices) {
    return null
  }
  const bindPoses = new Float32Array(poses.length * 16)
  poses.forEach((pose, i) => {
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        bindPoses[i * 16 + c * 4 + r] = pose[`e${r}${c}`]
      }
    }
  })
  if (!weights) {
    // Meshes where every vertex follows a single bone don't store that it does so fully.
    weights = new Float32Array(vertexCount * 4)
    for (let v = 0; v < vertexCount; v++) {
      weights[v * 4] = 1
    }
  }
  return { uv2: null, bindPoses, indices: Uint16Array.from(indices), weights }
}

/** Vertex colours as normalized RGBA bytes, white when the mesh has none. */
export function packColors(mesh: MeshData): Uint8Array {
  const out = new Uint8Array(mesh.vertexCount * 4)
  const c = mesh.colors
  if (!c) {
    out.fill(255)
    return out
  }
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round(Math.min(1, Math.max(0, c[i])) * 255)
  }
  return out
}
