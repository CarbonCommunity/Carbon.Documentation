import type { Reader, Writer } from './types'

/** Every message starts with a channel and the ID of the call. Carbon's panel only answers this channel. */
const RPC_CHANNEL = 0

const decoder = new TextDecoder()
const encoder = new TextEncoder()

export class BinaryReader implements Reader {
  private readonly view: DataView
  private offset = 0

  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }

  get remaining() {
    return this.data.byteLength - this.offset
  }

  private take(length: number) {
    const start = this.offset
    if (length < 0 || start + length > this.data.byteLength) throw new RangeError('The message ended too early')
    this.offset = start + length
    return start
  }

  bool() {
    return this.view.getUint8(this.take(1)) !== 0
  }

  int32() {
    return this.view.getInt32(this.take(4), true)
  }

  uint32() {
    return this.view.getUint32(this.take(4), true)
  }

  int64() {
    return this.view.getBigInt64(this.take(8), true)
  }

  uint64() {
    return this.view.getBigUint64(this.take(8), true)
  }

  float() {
    return this.view.getFloat32(this.take(4), true)
  }

  string() {
    return decoder.decode(this.bytes(this.uint32()))
  }

  vec3() {
    return { x: this.float(), y: this.float(), z: this.float() }
  }

  /** A view on the message, not a copy. */
  bytes(length: number) {
    const start = this.take(length)
    return this.data.subarray(start, start + length)
  }
}

export class BinaryWriter implements Writer {
  private data = new Uint8Array(256)
  private view = new DataView(this.data.buffer)
  private length = 0

  /** Makes room and says where it starts. Growing replaces `data` and `view`, so call it before using them. */
  private grow(by: number) {
    const start = this.length
    this.length += by
    if (this.length > this.data.length) {
      const larger = new Uint8Array(Math.max(this.length, this.data.length * 2))
      larger.set(this.data)
      this.data = larger
      this.view = new DataView(larger.buffer)
    }
    return start
  }

  bool(value: boolean) {
    const at = this.grow(1)
    this.view.setUint8(at, value ? 1 : 0)
  }

  int32(value: number) {
    const at = this.grow(4)
    this.view.setInt32(at, value, true)
  }

  uint32(value: number) {
    const at = this.grow(4)
    this.view.setUint32(at, value, true)
  }

  int64(value: bigint) {
    const at = this.grow(8)
    this.view.setBigInt64(at, value, true)
  }

  uint64(value: bigint) {
    const at = this.grow(8)
    this.view.setBigUint64(at, value, true)
  }

  float(value: number) {
    const at = this.grow(4)
    this.view.setFloat32(at, value, true)
  }

  string(value: string) {
    const bytes = encoder.encode(value)
    this.uint32(bytes.length)
    this.bytes(bytes)
  }

  bytes(value: Uint8Array) {
    const at = this.grow(value.length)
    this.data.set(value, at)
  }

  finish() {
    return this.data.slice(0, this.length)
  }
}

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0)

/** The first four bytes of an MD5 hash as a little-endian number, which is how Carbon numbers its calls and Rust its prefabs. */
function hash(text: string) {
  const bytes = encoder.encode(text)
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, bytes.length * 8, true)

  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let block = 0; block < padded.length; block += 64) {
    let [a, b, c, d] = state
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]
      const word = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16
      const sum = (a + mix + SINES[i] + view.getUint32(block + word * 4, true)) | 0
      const shift = SHIFTS[round * 4 + (i % 4)]
      ;[a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0]
    }
    state[0] = (state[0] + a) | 0
    state[1] = (state[1] + b) | 0
    state[2] = (state[2] + c) | 0
    state[3] = (state[3] + d) | 0
  }
  return state[0] >>> 0
}

/** The number Rust gives a prefab. */
export const prefabId = (path: string) => hash(path.toLowerCase())

const ids = new Map<string, number>()

export function rpcId(name: string) {
  let id = ids.get(name)
  if (id === undefined) ids.set(name, (id = hash(`RPC_${name}`)))
  return id
}

export function encodeCall(name: string, write?: (writer: Writer) => void) {
  const writer = new BinaryWriter()
  writer.int32(RPC_CHANNEL)
  writer.uint32(rpcId(name))
  write?.(writer)
  return writer.finish()
}

/** Splits a message into the ID of its call and the rest. Null for channels the panel doesn't use. */
export function decodeMessage(message: Uint8Array) {
  if (message.length < 8) return null
  const reader = new BinaryReader(message)
  if (reader.int32() !== RPC_CHANNEL) return null
  return { id: reader.uint32(), body: message.subarray(8) }
}
