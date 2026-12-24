import type { PackCrew } from './pack-crew'

/** The block format LZ4 streams of a map file are made of. */
const MIN_MATCH = 4
const LAST_LITERALS = 5
const MATCH_LIMIT = 12
const MAX_DISTANCE = 65535
const HASH_BITS = 16

/** Unpacks one block into `out` from `at`. Returns how many bytes that made. */
export function unpackBlock(source: Uint8Array, out: Uint8Array, at: number): number {
  const start = at
  let i = 0
  while (i < source.length) {
    const token = source[i++]
    let literals = token >> 4
    if (literals === 15) {
      let more = 255
      while (more === 255) {
        more = source[i++]
        literals += more
      }
    }
    if (literals > 0) {
      if (i + literals > source.length || at + literals > out.length) throw new Error('The file is damaged: a packed part is cut off.')
      if (literals < 24) for (let k = 0; k < literals; k++) out[at + k] = source[i + k]
      else out.set(source.subarray(i, i + literals), at)
      i += literals
      at += literals
    }
    if (i >= source.length) break
    const distance = source[i] | (source[i + 1] << 8)
    i += 2
    let length = (token & 15) + MIN_MATCH
    if (length === 15 + MIN_MATCH) {
      let more = 255
      while (more === 255) {
        more = source[i++]
        length += more
      }
    }
    let from = at - distance
    if (distance === 0 || from < start || at + length > out.length) throw new Error('The file is damaged: a packed part points outside itself.')
    if (distance >= length && length >= 32) {
      out.copyWithin(at, from, from + length)
      at += length
    } else if (distance === 1 && length >= 32) {
      out.fill(out[from], at, at + length)
      at += length
    } else {
      for (const end = at + length; at < end; ) out[at++] = out[from++]
    }
  }
  return at - start
}

const table = new Int32Array(1 << HASH_BITS)

/** Packs a block of at most 1 GB. Null when that would not make it smaller. */
export function packBlock(source: Uint8Array): Uint8Array | null {
  const size = source.length
  const out = new Uint8Array(size)
  const hashEnd = size - MATCH_LIMIT
  let at = 0
  let anchor = 0
  let i = 0
  table.fill(-1)

  const read = (p: number) => source[p] | (source[p + 1] << 8) | (source[p + 2] << 16) | (source[p + 3] << 24)
  const writeLength = (length: number) => {
    for (; length >= 255; length -= 255) out[at++] = 255
    out[at++] = length
  }
  /** Room left for the longest this sequence can be. */
  const fits = (literals: number, match: number) => at + literals + literals / 255 + match / 255 + 8 < size

  let misses = 0
  while (i < hashEnd) {
    const value = read(i)
    const hash = Math.imul(value, 0x9e3779b1) >>> (32 - HASH_BITS)
    const candidate = table[hash]
    table[hash] = i
    if (candidate < 0 || i - candidate > MAX_DISTANCE || read(candidate) !== value) {
      // Skips ahead faster the longer nothing repeats.
      i += 1 + (misses++ >> 6)
      continue
    }
    misses = 0
    let from = candidate
    while (i > anchor && from > 0 && source[i - 1] === source[from - 1]) {
      i--
      from--
    }
    let length = MIN_MATCH
    const longest = size - LAST_LITERALS - i
    while (length < longest && source[i + length] === source[from + length]) length++
    const literals = i - anchor
    if (!fits(literals, length)) return null
    const extra = length - MIN_MATCH
    out[at++] = (Math.min(15, literals) << 4) | Math.min(15, extra)
    if (literals >= 15) writeLength(literals - 15)
    out.set(source.subarray(anchor, i), at)
    at += literals
    const distance = i - from
    out[at++] = distance & 255
    out[at++] = distance >> 8
    if (extra >= 15) writeLength(extra - 15)
    i += length
    anchor = i
    if (i < hashEnd) table[Math.imul(read(i - 2), 0x9e3779b1) >>> (32 - HASH_BITS)] = i - 2
  }
  const literals = size - anchor
  if (!fits(literals, 0)) return null
  out[at++] = Math.min(15, literals) << 4
  if (literals >= 15) writeLength(literals - 15)
  out.set(source.subarray(anchor), at)
  at += literals
  return out.subarray(0, at)
}

const CHUNK = 1024 * 1024

/** Unpacks a stream of blocks, each with how it is packed and its sizes in front. */
export async function unpackStream(source: Uint8Array, start: number, crew: PackCrew, onProgress?: (part: number) => void): Promise<Uint8Array> {
  let i = start
  const varint = () => {
    let value = 0
    for (let shift = 0; shift < 35; shift += 7) {
      if (i >= source.length) throw new Error('The file is cut off.')
      const byte = source[i++]
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    throw new Error('The file is damaged: a length in it makes no sense.')
  }
  const blocks: { from: number; packed: number; size: number; isPacked: boolean }[] = []
  let total = 0
  while (i < source.length) {
    const flags = varint()
    if (flags >> 2 !== 0) throw new Error('The file is packed in a way this editor doesn’t know.')
    const size = varint()
    const isPacked = (flags & 1) !== 0
    const packed = isPacked ? varint() : size
    if (i + packed > source.length) throw new Error('The file is cut off.')
    blocks.push({ from: i, packed, size, isPacked })
    total += size
    i += packed
  }
  const out = new Uint8Array(total)
  let at = 0
  let done = 0
  const waiting: Promise<void>[] = []
  for (const { from, packed, size, isPacked } of blocks) {
    const bytes = source.subarray(from, from + packed)
    const to = at
    at += size
    if (!isPacked) {
      out.set(bytes, to)
      done += size
      continue
    }
    const part = crew.unpack(bytes, size).then((bytes) => {
      out.set(bytes, to)
      onProgress?.((done += size) / total)
    })
    // Whoever waits for it hears of it. Until then it isn't lost.
    part.catch(() => {})
    waiting.push(part)
    // The next ones are copies already, so not all of them at once.
    if (waiting.length > crew.depth) await waiting.shift()
  }
  await Promise.all(waiting)
  return out
}

/** Packs data given in parts, without ever joining them, and hands the packed parts on in order. */
export class StreamPacker {
  private block = new Uint8Array(CHUNK)
  private filled = 0
  private last: Promise<void> = Promise.resolve()
  private readonly waiting: Promise<void>[] = []

  constructor(
    private readonly crew: PackCrew,
    /** Gets the packed parts, and how many bytes they were before. */
    private readonly take: (parts: Uint8Array[], size: number) => Promise<void> | void
  ) {}

  async write(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; ) {
      const count = Math.min(CHUNK - this.filled, bytes.length - i)
      this.block.set(bytes.subarray(i, i + count), this.filled)
      this.filled += count
      i += count
      if (this.filled === CHUNK) await this.pack()
    }
  }

  private async pack() {
    const size = this.filled
    const packing = this.crew.pack(size < CHUNK ? this.block.slice(0, size) : this.block)
    packing.catch(() => {})
    this.block = new Uint8Array(CHUNK)
    this.filled = 0
    this.last = this.last.then(async () => {
      const { bytes, isPacked } = await packing
      const head: number[] = [isPacked ? 1 : 0]
      const varint = (value: number) => {
        for (; value > 127; value = Math.floor(value / 128)) head.push((value & 127) | 128)
        head.push(value)
      }
      varint(size)
      if (isPacked) varint(bytes.length)
      await this.take([new Uint8Array(head), bytes], size)
    })
    this.last.catch(() => {})
    this.waiting.push(this.last)
    if (this.waiting.length > this.crew.depth) await this.waiting.shift()
  }

  async finish() {
    if (this.filled) await this.pack()
    await this.last
  }
}
