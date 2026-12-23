import { isBlockCompressed, mipByteSize, type PixelFormat, type TextureData } from '../unity/texture'
import { Records } from './binary'

const MAGIC = 0x58544746 // "FGTX"
const HEADER_SIZE = 144
/** Enough for the header and the list of levels, however many there are. */
const HEAD_BYTES = 1024
const SRGB = 1
const CUBE = 0x100
const VOLUME = 0x200

const FORMATS: Record<number, PixelFormat | undefined> = { 1: 'DXT1', 3: 'DXT5', 4: 'BC4', 5: 'BC5', 7: 'BC7', 8: 'RGBA8' }

/** Where a channel comes from: 0 is itself, then nothing, full, and the red to alpha of the pixels. */
const enum Swizzle {
  Zero = 1,
  One = 2,
  Red = 3,
}

/**
 * Reads a texture through `read`, only from the first level that fits `maxSize`. Levels are stored
 * smallest first, so that is one piece of the file.
 */
export async function decodeTexture(read: (offset: number, length: number) => Promise<Uint8Array>, maxSize: number): Promise<TextureData | null> {
  const r = new Records(await read(0, HEAD_BYTES))
  if (r.u32(0) !== MAGIC || (r.u16(4) !== 1 && r.u16(4) !== 2)) {
    throw new Error('This Ferrite client stores its textures in a way that can’t be read here')
  }
  const flags = r.u32(8)
  const format = FORMATS[r.u8(60)]
  if (!format || flags & (CUBE | VOLUME)) {
    return null
  }
  const width = r.i32(48)
  const height = r.i32(52)
  const depth = Math.max(1, r.i32(92))
  const table = r.section(96)
  const levels = Array.from({ length: Math.min(r.i32(56), Math.floor((HEAD_BYTES - HEADER_SIZE) / 24)) }, (_, i) => {
    const at = table.offset + i * 24
    const level = { width: r.i32(at), height: r.i32(at + 4), offset: Number(r.i64(at + 8)), size: Number(r.i64(at + 16)) }
    // Large levels can be packed with Zstandard, which browsers can't undo. The smaller ones never are.
    return { ...level, isPacked: level.size !== mipByteSize(format, level.width, level.height) * depth }
  })
  let first = 0
  while (first < levels.length - 1 && (levels[first].isPacked || Math.max(levels[first].width, levels[first].height) > maxSize)) {
    first++
  }
  if (levels[first].isPacked) {
    return null
  }
  const kept = levels.slice(first)
  // A chain has to stop before blocks are only partly used: some drivers refuse those.
  const end = isBlockCompressed(format) ? kept.findIndex((x, i) => i > 0 && (x.width % 4 !== 0 || x.height % 4 !== 0)) : -1
  const used = end < 0 ? kept : kept.slice(0, end)
  const from = Math.min(...used.map((x) => x.offset))
  const bytes = await read(from, Math.max(...used.map((x) => x.offset + x.size)) - from)
  const name = r.section(128)
  const data: TextureData = {
    name: new TextDecoder().decode(await read(name.offset, name.count)),
    format,
    srgb: (flags & SRGB) !== 0,
    width: used[0].width,
    height: used[0].height,
    fullWidth: width,
    fullHeight: height,
    depth,
    mips: used.map((x) => bytes.slice(x.offset - from, x.offset - from + x.size)),
    wrapU: r.u8(65),
    wrapV: r.u8(66),
  }
  return arrange(data, [r.u8(61), r.u8(62), r.u8(63), r.u8(64)])
}

/** Puts the channels where the shaders look for them. WebGL can't do that while it draws. */
function arrange(data: TextureData, swizzle: number[]): TextureData {
  if (data.format === 'BC4') {
    // Read as is, a single channel is red, with nothing in green and blue.
    const isPlain = swizzle[0] === Swizzle.Red && swizzle[1] !== Swizzle.Red && swizzle[3] !== Swizzle.Red
    if (!isPlain && swizzle.some((x) => x)) {
      data.format = 'BC7'
      data.mips = data.mips.map((x) => spreadChannel(x, swizzle))
    }
  } else if (data.format === 'RGBA8' && swizzle.some((x) => x)) {
    for (const mip of data.mips) {
      for (let p = 0; p < mip.length; p += 4) {
        const pixel = [mip[p], mip[p + 1], mip[p + 2], mip[p + 3]]
        swizzle.forEach((from, c) => {
          mip[p + c] = from === Swizzle.Zero ? 0 : from === Swizzle.One ? 255 : from ? pixel[from - Swizzle.Red] : pixel[c]
        })
      }
    }
  }
  return data
}

/** How far each index of a BC7 block goes from its first colour to its second, in 64ths. */
const WEIGHTS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]
/** The nearest of those for every step of a BC4 block that has eight. */
const EIGHTHS = [0, 15, 2, 4, 6, 9, 11, 13]

/**
 * Turns BC4 blocks into BC7 ones with the channel in more places. Both go from one value to another in
 * steps, so next to nothing is lost, and it stays compressed.
 */
export function spreadChannel(source: Uint8Array, swizzle: number[]): Uint8Array {
  const blocks = source.length / 8
  const out = new Uint8Array(blocks * 16)
  const indices = new Uint8Array(16)
  for (let b = 0; b < blocks; b++) {
    const at = b * 8
    let low = source[at]
    let high = source[at + 1]
    const hasEight = low > high
    // Three bits for each of the 16 pixels.
    const codeAt = (i: number) => {
      const bit = i * 3
      const word = source[at + 2 + (bit >> 3)] | ((source[at + 3 + (bit >> 3)] ?? 0) << 8)
      return (word >> (bit & 7)) & 7
    }
    if (hasEight) {
      for (let i = 0; i < 16; i++) {
        indices[i] = EIGHTHS[codeAt(i)]
      }
    } else {
      // Six steps, and two codes for nothing and full.
      const steps = [low, high, 0, 0, 0, 0, 0, 255]
      for (let s = 2; s < 6; s++) {
        steps[s] = ((6 - s) * low + (s - 1) * high) / 5
      }
      const used = Array.from({ length: 16 }, (_, i) => steps[codeAt(i)])
      low = Math.round(Math.min(...used))
      high = Math.round(Math.max(...used))
      for (let i = 0; i < 16; i++) {
        const part = high > low ? ((used[i] - low) / (high - low)) * 64 : 0
        let best = 0
        for (let w = 1; w < 16; w++) {
          if (Math.abs(WEIGHTS[w] - part) < Math.abs(WEIGHTS[best] - part)) best = w
        }
        indices[i] = best
      }
    }
    // The first pixel's index has a bit less, so it has to be in the lower half.
    if (indices[0] > 7) {
      ;[low, high] = [high, low]
      for (let i = 0; i < 16; i++) {
        indices[i] = 15 - indices[i]
      }
    }
    writeBlock(out, b * 16, swizzle, low, high, indices)
  }
  return out
}

/** A BC7 block of mode 6: two colours of 7 bits a channel and one shared, and 4 bits a pixel. */
function writeBlock(out: Uint8Array, start: number, swizzle: number[], low: number, high: number, indices: Uint8Array) {
  let bit = 0
  const put = (value: number, count: number) => {
    for (let i = 0; i < count; i++, bit++) {
      out[start + (bit >> 3)] |= ((value >> i) & 1) << (bit & 7)
    }
  }
  put(1 << 6, 7)
  for (const from of swizzle) {
    for (const value of [low, high]) {
      put((from === Swizzle.Zero ? 0 : from === Swizzle.One ? 255 : value) >> 1, 7)
    }
  }
  put(low & 1, 1)
  put(high & 1, 1)
  for (let i = 0; i < 16; i++) {
    put(indices[i], i === 0 ? 3 : 4)
  }
}
