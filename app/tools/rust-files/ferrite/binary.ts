const decoder = new TextDecoder()

/** Reads the little-endian records Ferrite's content is made of. A section is an offset and a count. */
export class Records {
  readonly view: DataView

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  u8(at: number) {
    return this.view.getUint8(at)
  }

  u16(at: number) {
    return this.view.getUint16(at, true)
  }

  i32(at: number) {
    return this.view.getInt32(at, true)
  }

  u32(at: number) {
    return this.view.getUint32(at, true)
  }

  f32(at: number) {
    return this.view.getFloat32(at, true)
  }

  i64(at: number) {
    return this.view.getBigInt64(at, true)
  }

  u64(at: number) {
    return this.view.getBigUint64(at, true)
  }

  section(at: number) {
    return { offset: Number(this.i64(at)), count: Number(this.i64(at + 8)) }
  }

  text(start: number, end: number) {
    return decoder.decode(this.bytes.subarray(start, end))
  }

  /** The GUID the way Unity writes it. */
  guid(at: number) {
    return this.u64(at).toString(16).padStart(16, '0') + this.u64(at + 8).toString(16).padStart(16, '0')
  }

  /** A string out of a table of offsets into text. Empty for none. */
  string(offsets: number, data: number, index: number) {
    return index < 0 ? '' : this.text(data + this.i32(offsets + index * 4), data + this.i32(offsets + index * 4 + 4))
  }
}
