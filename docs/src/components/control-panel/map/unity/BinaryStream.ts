const utf8 = new TextDecoder('utf-8')

export function decodeUtf8(bytes: Uint8Array): string {
  return utf8.decode(bytes)
}

/** Sequential reader over a byte buffer, with switchable endianness (Unity headers are big-endian). */
export class BinaryStream {
  readonly bytes: Uint8Array
  readonly view: DataView
  position: number
  littleEndian: boolean

  constructor(bytes: Uint8Array, littleEndian = true, position = 0) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.littleEndian = littleEndian
    this.position = position
  }

  get remaining() {
    return this.bytes.length - this.position
  }

  u8() {
    return this.bytes[this.position++]
  }

  i8() {
    return this.view.getInt8(this.position++)
  }

  bool() {
    return this.bytes[this.position++] !== 0
  }

  u16() {
    const v = this.view.getUint16(this.position, this.littleEndian)
    this.position += 2
    return v
  }

  i16() {
    const v = this.view.getInt16(this.position, this.littleEndian)
    this.position += 2
    return v
  }

  u32() {
    const v = this.view.getUint32(this.position, this.littleEndian)
    this.position += 4
    return v
  }

  i32() {
    const v = this.view.getInt32(this.position, this.littleEndian)
    this.position += 4
    return v
  }

  f32() {
    const v = this.view.getFloat32(this.position, this.littleEndian)
    this.position += 4
    return v
  }

  f64() {
    const v = this.view.getFloat64(this.position, this.littleEndian)
    this.position += 8
    return v
  }

  i64() {
    const v = this.view.getBigInt64(this.position, this.littleEndian)
    this.position += 8
    return v
  }

  u64() {
    const v = this.view.getBigUint64(this.position, this.littleEndian)
    this.position += 8
    return v
  }

  /** 64-bit integer as a JS number — fine for file offsets and sizes (exact up to 2^53). */
  i64n() {
    return Number(this.i64())
  }

  read(length: number) {
    const v = this.bytes.subarray(this.position, this.position + length)
    this.position += length
    return v
  }

  skip(length: number) {
    this.position += length
  }

  align(alignment = 4) {
    const mod = this.position % alignment
    if (mod !== 0) {
      this.position += alignment - mod
    }
  }

  cstring() {
    const start = this.position
    const bytes = this.bytes
    let end = start
    while (end < bytes.length && bytes[end] !== 0) {
      end++
    }
    this.position = end + 1
    return utf8.decode(bytes.subarray(start, end))
  }
}

/** Reads a null-terminated string at a fixed offset without moving any stream. */
export function cstringAt(bytes: Uint8Array, offset: number): string {
  let end = offset
  while (end < bytes.length && bytes[end] !== 0) {
    end++
  }
  return utf8.decode(bytes.subarray(offset, end))
}
