const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** Reads the message format of map files. */
export class ProtoReader {
  private readonly view: DataView

  constructor(
    readonly bytes: Uint8Array,
    public at = 0,
    public end = bytes.length
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get hasMore() {
    return this.at < this.end
  }

  varint(): number {
    let value = 0
    for (let shift = 0; shift < 70; shift += 7) {
      if (this.at >= this.end) throw new Error('The file is cut off.')
      const byte = this.bytes[this.at++]
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    throw new Error('The file is damaged: a number in it is too long.')
  }

  /** Whole numbers are written as 64 bits, negative ones too. */
  int32() {
    const start = this.at
    let value = 0
    let shift = 0
    for (;;) {
      if (this.at >= this.end || this.at - start > 9) throw new Error('The file is damaged: a number in it is too long.')
      const byte = this.bytes[this.at++]
      if (shift < 32) value |= (byte & 127) << shift
      shift += 7
      if (byte < 128) return value
    }
  }

  bool() {
    return this.varint() !== 0
  }

  float() {
    const value = this.view.getFloat32(this.at, true)
    this.at += 4
    return value
  }

  data() {
    const length = this.varint()
    const start = this.at
    if (start + length > this.end) throw new Error('The file is cut off.')
    this.at = start + length
    return this.bytes.subarray(start, this.at)
  }

  string() {
    return decoder.decode(this.data())
  }

  /** Reads what is inside a nested message, then goes on after it. */
  message(read: (tag: number) => void) {
    const length = this.varint()
    const outer = this.end
    this.end = this.at + length
    if (this.end > outer) throw new Error('The file is cut off.')
    while (this.at < this.end) read(this.varint())
    this.end = outer
  }

  /** Skips a field this editor doesn't know. */
  skip(tag: number) {
    const type = tag & 7
    if (type === 0) this.varint()
    else if (type === 1) this.at += 8
    else if (type === 2) this.data()
    else if (type === 5) this.at += 4
    else throw new Error('The file is damaged: a field in it makes no sense.')
  }
}

/** Writes the same. */
export class ProtoWriter {
  private bytes = new Uint8Array(4096)
  private view = new DataView(this.bytes.buffer)
  private at = 0

  get length() {
    return this.at
  }

  private need(count: number) {
    if (this.at + count <= this.bytes.length) return
    const next = new Uint8Array(Math.max(this.bytes.length * 2, this.at + count))
    next.set(this.bytes.subarray(0, this.at))
    this.bytes = next
    this.view = new DataView(next.buffer)
  }

  varint(value: number) {
    this.need(10)
    for (; value > 127; value = Math.floor(value / 128)) this.bytes[this.at++] = (value % 128) | 128
    this.bytes[this.at++] = value
  }

  private int32(value: number) {
    if (value >= 0) return this.varint(value)
    this.need(10)
    for (let i = 0; i < 4; i++) {
      this.bytes[this.at++] = (value & 127) | 128
      value >>= 7
    }
    // The sign fills the rest of the 64 bits.
    this.bytes[this.at++] = (value & 127) | 128
    for (let i = 0; i < 4; i++) this.bytes[this.at++] = 255
    this.bytes[this.at++] = 1
  }

  /** Values that are zero are left out, like the game does it. */
  int32UnlessZero(tag: number, value: number) {
    if (value === 0) return
    this.varint(tag)
    this.int32(value)
  }

  floatUnlessZero(tag: number, value: number) {
    if (value === 0) return
    this.varint(tag)
    this.need(4)
    this.view.setFloat32(this.at, value, true)
    this.at += 4
  }

  /** The game leaves out those that aren't so as well. */
  bool(tag: number, value: boolean) {
    if (!value) return
    this.varint(tag)
    this.varint(1)
  }

  string(tag: number, value: string) {
    this.varint(tag)
    this.data(encoder.encode(value))
  }

  data(value: Uint8Array) {
    this.varint(value.length)
    this.need(value.length)
    this.bytes.set(value, this.at)
    this.at += value.length
  }

  message(tag: number, inner: ProtoWriter) {
    this.varint(tag)
    this.data(inner.take())
  }

  /** What was written since the last time. Only good until something else is written. */
  take() {
    const bytes = this.bytes.subarray(0, this.at)
    this.at = 0
    return bytes
  }
}
