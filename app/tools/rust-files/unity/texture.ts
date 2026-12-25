import type { AssetDatabase, StreamingInfo } from './asset-database'
import { unpackCrunch } from './crunch'

/** Pixel formats the viewer can upload (block-compressed ones go straight to the GPU). */
export type PixelFormat = 'DXT1' | 'DXT5' | 'BC4' | 'BC5' | 'BC7' | 'RGBA8' | 'RGB8' | 'R8' | 'RG8' | 'BGRA8' | 'ARGB8'

export interface TextureData {
  name: string
  format: PixelFormat
  srgb: boolean
  width: number
  height: number
  /** The size of its largest level, which may have been left out. */
  fullWidth: number
  fullHeight: number
  /** 1 for plain textures, the layer count for texture arrays. */
  depth: number
  /** Mip levels, largest first. For arrays each level holds every layer back to back. */
  mips: Uint8Array[]
  wrapU: number
  wrapV: number
}

// UnityEngine.TextureFormat (Texture2D.m_TextureFormat)
const TEXTURE_FORMATS: Record<number, PixelFormat> = {
  1: 'R8', // Alpha8, sampled as red
  3: 'RGB8',
  4: 'RGBA8',
  5: 'ARGB8',
  10: 'DXT1',
  12: 'DXT5',
  14: 'BGRA8',
  25: 'BC7',
  26: 'BC4',
  27: 'BC5',
  62: 'RG8',
  63: 'R8',
}
/** DXT1Crunched and DXT5Crunched. */
const CRUNCHED = [28, 29]

// UnityEngine.Experimental.Rendering.GraphicsFormat (Texture2DArray.m_Format) → [format, sRGB]
const GRAPHICS_FORMATS: Record<number, [PixelFormat, boolean]> = {
  4: ['RGBA8', true],
  8: ['RGBA8', false],
  96: ['DXT1', true],
  97: ['DXT1', false],
  100: ['DXT5', true],
  101: ['DXT5', false],
  102: ['BC4', false],
  104: ['BC5', false],
  108: ['BC7', true],
  109: ['BC7', false],
}

export function isBlockCompressed(format: PixelFormat) {
  return format === 'DXT1' || format === 'DXT5' || format === 'BC4' || format === 'BC5' || format === 'BC7'
}

/** Bytes for one mip level of one layer. */
export function mipByteSize(format: PixelFormat, width: number, height: number): number {
  switch (format) {
    case 'DXT1':
    case 'BC4':
      return Math.ceil(width / 4) * Math.ceil(height / 4) * 8
    case 'DXT5':
    case 'BC5':
    case 'BC7':
      return Math.ceil(width / 4) * Math.ceil(height / 4) * 16
    case 'RGBA8':
    case 'BGRA8':
    case 'ARGB8':
      return width * height * 4
    case 'RGB8':
      return width * height * 3
    case 'RG8':
      return width * height * 2
    case 'R8':
      return width * height
  }
}

function chainSize(format: PixelFormat, width: number, height: number, mipCount: number) {
  let total = 0
  for (let m = 0; m < mipCount; m++) {
    total += mipByteSize(format, Math.max(1, width >> m), Math.max(1, height >> m))
  }
  return total
}

interface Layout {
  format: PixelFormat
  srgb: boolean
  width: number
  height: number
  depth: number
  mipCount: number
  inline: Uint8Array
  stream: StreamingInfo | undefined
}

function layoutOf(texture: any): Layout | null {
  if ('m_TextureFormat' in texture) {
    const format = TEXTURE_FORMATS[texture.m_TextureFormat]
    if (!format) {
      return null
    }
    return {
      format,
      srgb: texture.m_ColorSpace === 1,
      width: texture.m_Width,
      height: texture.m_Height,
      depth: Math.max(1, texture.m_ImageCount ?? 1),
      mipCount: Math.max(1, texture.m_MipCount),
      inline: texture['image data'] ?? new Uint8Array(0),
      stream: texture.m_StreamData,
    }
  }
  if ('m_Format' in texture && 'm_Depth' in texture) {
    const entry = GRAPHICS_FORMATS[texture.m_Format]
    if (!entry) {
      return null
    }
    return {
      format: entry[0],
      srgb: entry[1],
      width: texture.m_Width,
      height: texture.m_Height,
      depth: texture.m_Depth,
      mipCount: Math.max(1, texture.m_MipCount),
      inline: texture['image data'] ?? new Uint8Array(0),
      stream: texture.m_StreamData,
    }
  }
  return null
}

/**
 * Decodes a Texture2D / Texture2DArray, skipping mips above `maxSize` so only the bytes actually
 * uploaded are read from disk. Unity stores rows bottom-up, which matches GL texture space as-is.
 */
export async function decodeTexture(texture: any, db: AssetDatabase, maxSize = 1024): Promise<TextureData | null> {
  if (CRUNCHED.includes(texture.m_TextureFormat)) {
    return decodeCrunched(texture, db, maxSize)
  }
  const layout = layoutOf(texture)
  if (!layout || layout.width <= 0 || layout.height <= 0) {
    return null
  }
  const { format, width, height, depth, mipCount } = layout

  // Block-compressed uploads need every level to stay a multiple of 4 (or be the 1-2px tail).
  let first = 0
  while (first < mipCount - 1 && Math.max(width >> first, height >> first) > maxSize) {
    first++
  }
  const fullSlice = chainSize(format, width, height, mipCount)
  const skipBytes = chainSize(format, width, height, first)
  const keptSlice = fullSlice - skipBytes

  const readSlice = async (layer: number): Promise<Uint8Array | null> => {
    const start = layer * fullSlice + skipBytes
    if (layout.inline.length >= fullSlice * depth) {
      return layout.inline.subarray(start, start + keptSlice)
    }
    if (layout.stream && layout.stream.size >= fullSlice * depth) {
      return db.readStream(layout.stream, start, keptSlice)
    }
    return null
  }

  const slices: Uint8Array[] = []
  if (depth === 1) {
    const s = await readSlice(0)
    if (!s) {
      return null
    }
    slices.push(s)
  } else if (layout.inline.length === 0 && layout.stream) {
    // Arrays: one read covering every layer, then split.
    const all = await db.readStream(layout.stream, 0, fullSlice * depth)
    if (!all) {
      return null
    }
    for (let l = 0; l < depth; l++) {
      slices.push(all.subarray(l * fullSlice + skipBytes, (l + 1) * fullSlice))
    }
  } else {
    for (let l = 0; l < depth; l++) {
      const s = await readSlice(l)
      if (!s) {
        return null
      }
      slices.push(s)
    }
  }

  const mips: Uint8Array[] = []
  let sliceOffset = 0
  for (let m = first; m < mipCount; m++) {
    const w = Math.max(1, width >> m)
    const h = Math.max(1, height >> m)
    if (isBlockCompressed(format) && m > first && (w % 4 !== 0 || h % 4 !== 0)) {
      break // WebGL rejects partial blocks below the first level for some drivers: stop the chain here.
    }
    const size = mipByteSize(format, w, h)
    const level = new Uint8Array(size * depth)
    for (let l = 0; l < depth; l++) {
      level.set(slices[l].subarray(sliceOffset, sliceOffset + size), l * size)
    }
    mips.push(level)
    sliceOffset += size
  }

  return {
    name: texture.m_Name ?? '',
    format,
    srgb: layout.srgb,
    width: Math.max(1, width >> first),
    height: Math.max(1, height >> first),
    fullWidth: width,
    fullHeight: height,
    depth,
    mips,
    wrapU: texture.m_TextureSettings?.m_WrapU ?? 0,
    wrapV: texture.m_TextureSettings?.m_WrapV ?? 0,
  }
}

async function decodeCrunched(texture: any, db: AssetDatabase, maxSize: number): Promise<TextureData | null> {
  const { m_Width: width, m_Height: height, m_MipCount: mipCount, m_TextureSettings: settings } = texture
  const inline: Uint8Array | undefined = texture['image data']
  const bytes = inline?.length ? inline : texture.m_StreamData && (await db.readStream(texture.m_StreamData))
  let first = 0
  while (first < mipCount - 1 && Math.max(width >> first, height >> first) > maxSize) {
    first++
  }
  const unpacked = bytes ? unpackCrunch(bytes, first) : null
  if (!unpacked?.levels.length) {
    return null
  }
  // The same levels are left out as of other compressed pictures.
  const isWhole = (size: number) => size > 0 && size % 4 === 0
  const partial = unpacked.levels.findIndex((_, i) => i > 0 && !(isWhole(width >> (first + i)) && isWhole(height >> (first + i))))
  return {
    name: texture.m_Name ?? '',
    format: unpacked.format,
    srgb: texture.m_ColorSpace === 1,
    width: Math.max(1, width >> first),
    height: Math.max(1, height >> first),
    fullWidth: width,
    fullHeight: height,
    depth: 1,
    mips: partial < 0 ? unpacked.levels : unpacked.levels.slice(0, partial),
    wrapU: settings?.m_WrapU ?? 0,
    wrapV: settings?.m_WrapV ?? 0,
  }
}

const BYTES: Record<PixelFormat, number> = { DXT1: 8, BC4: 8, DXT5: 16, BC5: 16, BC7: 16, RGBA8: 4, BGRA8: 4, ARGB8: 4, RGB8: 3, RG8: 2, R8: 1 }

/** A piece of the first level, given in pixels of the largest one. Compressed pictures are cut between their blocks. */
export function cutTexture(data: TextureData, rect: { x: number; y: number; width: number; height: number }): TextureData | null {
  const { format, width, height, fullWidth, mips } = data
  const scale = width / fullWidth
  const unit = isBlockCompressed(format) ? 4 : 1
  const size = BYTES[format]
  const columns = Math.ceil(width / unit)
  const left = Math.floor((rect.x * scale) / unit)
  const bottom = Math.floor((rect.y * scale) / unit)
  const across = Math.min(columns, Math.ceil(((rect.x + rect.width) * scale) / unit)) - left
  const up = Math.min(Math.ceil(height / unit), Math.ceil(((rect.y + rect.height) * scale) / unit)) - bottom
  if (across <= 0 || up <= 0) {
    return null
  }
  const out = new Uint8Array(across * up * size)
  for (let row = 0; row < up; row++) {
    const from = ((bottom + row) * columns + left) * size
    out.set(mips[0].subarray(from, from + across * size), row * across * size)
  }
  return { ...data, width: across * unit, height: up * unit, depth: 1, mips: [out] }
}

/** Uncompressed formats WebGL2 can't take directly (RGB8, ARGB, BGRA) become RGBA8, in place of the data's mips. */
export function expandToRgba(data: TextureData): TextureData {
  const format = data.format
  if (format !== 'RGB8' && format !== 'ARGB8' && format !== 'BGRA8') {
    return data
  }
  data.mips = data.mips.map((src) => {
    const pixels = format === 'RGB8' ? src.length / 3 : src.length / 4
    const out = new Uint8Array(pixels * 4)
    for (let i = 0; i < pixels; i++) {
      const o = i * 4
      if (format === 'RGB8') {
        out[o] = src[i * 3]
        out[o + 1] = src[i * 3 + 1]
        out[o + 2] = src[i * 3 + 2]
        out[o + 3] = 255
      } else if (format === 'ARGB8') {
        out[o] = src[o + 1]
        out[o + 1] = src[o + 2]
        out[o + 2] = src[o + 3]
        out[o + 3] = src[o]
      } else {
        out[o] = src[o + 2]
        out[o + 1] = src[o + 1]
        out[o + 2] = src[o]
        out[o + 3] = src[o + 3]
      }
    }
    return out
  })
  data.format = 'RGBA8'
  return data
}
