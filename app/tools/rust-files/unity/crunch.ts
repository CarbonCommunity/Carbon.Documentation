/**
 * Crunch, which Unity packs block-compressed pictures in once more to make them smaller. This is the kind of it that
 * Unity has had since 2017.3, and only what it keeps DXT1 and DXT5 as. What comes out are the blocks a graphics card takes.
 */

const SIGNATURE = 0x4878
/** Where the header of a picture has the start of each of its levels. */
const LEVEL_OFFSETS = 70
const DXT1 = 0
const DXT5 = 2

/** The lengths of codes are written with codes themselves, whose own lengths come in this order. */
const LENGTH_ORDER = [17, 18, 19, 20, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15, 16]
const LONGEST = 16
/** Codes up to this long are looked up at once. */
const QUICK = 10
/** The order alphas have in a DXT5 block, by how far they are from the first to the second. */
const ALPHA_ORDER = [0, 2, 3, 4, 5, 6, 7, 1]

/** Huffman codes, made from how long each symbol's is. */
class Codes {
  /** By the next bits: the symbol and how long its code is, or 0 when it is longer than what is looked up. */
  private readonly quick = new Uint32Array(1 << QUICK)
  private readonly sorted: Uint16Array
  /** For each length: the first code after those that long, up against the left of 16 bits, and what to add to get to its symbol. */
  private readonly ends = new Uint32Array(LONGEST + 1)
  private readonly shifts = new Int32Array(LONGEST + 1)

  constructor(lengths: Uint8Array) {
    const counts = new Uint32Array(LONGEST + 1)
    for (const x of lengths) if (x) counts[x]++
    const starts = new Uint32Array(LONGEST + 2)
    for (let i = 1, code = 0; i <= LONGEST; i++) {
      starts[i + 1] = starts[i] + counts[i]
      this.shifts[i] = starts[i] - code
      code += counts[i]
      this.ends[i] = code << (LONGEST - i)
      code <<= 1
    }
    this.sorted = new Uint16Array(starts[LONGEST + 1])
    const next = starts.slice()
    lengths.forEach((length, symbol) => {
      if (!length) return
      const at = next[length]++
      this.sorted[at] = symbol
      if (length > QUICK) return
      const first = (at - this.shifts[length]) << (QUICK - length)
      this.quick.fill((symbol << 5) | length, first, first + (1 << (QUICK - length)))
    })
  }

  read(bits: Bits): number {
    const ahead = bits.peek()
    const quick = this.quick[ahead >>> (LONGEST - QUICK)]
    if (quick) {
      bits.skip(quick & 31)
      return quick >>> 5
    }
    let length = QUICK + 1
    while (length <= LONGEST && ahead >= this.ends[length]) length++
    if (length > LONGEST) throw new Error('This picture is damaged')
    bits.skip(length)
    return this.sorted[(ahead >>> (LONGEST - length)) + this.shifts[length]]
  }
}

/** Reads bits, the highest of each byte first. */
class Bits {
  private held = 0
  private count = 0

  constructor(private readonly bytes: Uint8Array, private at: number, private readonly end: number) {}

  /** The next 16 bits, which stay. Zeros after the end. */
  peek() {
    while (this.count < LONGEST) {
      this.held = ((this.held << 8) | (this.at < this.end ? this.bytes[this.at] : 0)) & 0xffffff
      this.at++
      this.count += 8
    }
    return (this.held >>> (this.count - LONGEST)) & 0xffff
  }

  skip(count: number) {
    this.count -= count
  }

  read(count: number) {
    const value = this.peek() >>> (LONGEST - count)
    this.skip(count)
    return value
  }

  codes(): Codes {
    const total = this.read(14)
    const lengths = new Uint8Array(total)
    if (!total) return new Codes(lengths)
    const known = this.read(5)
    const own = new Uint8Array(LENGTH_ORDER.length)
    for (let i = 0; i < known; i++) own[LENGTH_ORDER[i]] = this.read(3)
    const codes = new Codes(own)
    for (let i = 0; i < total; ) {
      const code = codes.read(this)
      if (code <= 16) lengths[i++] = code
      else if (code === 17) i += this.read(3) + 3
      else if (code === 18) i += this.read(7) + 11
      else {
        const times = code === 19 ? this.read(2) + 3 : this.read(6) + 7
        lengths.fill(lengths[i - 1], i, i + times)
        i += times
      }
    }
    return new Codes(lengths)
  }
}

/** The levels of a crunched picture as DXT blocks, the largest first. Those before `first` aren't unpacked. Null when it is another kind of file. */
export function unpackCrunch(bytes: Uint8Array, first = 0): { format: 'DXT1' | 'DXT5'; levels: Uint8Array[] } | null {
  const number = (at: number, size: number) => {
    let value = 0
    for (let i = 0; i < size; i++) value = value * 256 + bytes[at + i]
    return value
  }
  if (bytes.length < LEVEL_OFFSETS || number(0, 2) !== SIGNATURE) return null
  const [width, height, levelCount, faces, format] = [number(12, 2), number(14, 2), bytes[16], bytes[17], bytes[18]]
  if (faces !== 1 || (format !== DXT1 && format !== DXT5)) return null
  const hasAlpha = format === DXT5

  const section = (at: number, size: number) => new Bits(bytes, at, at + size)
  /** Every list says where it is, how many bytes it has and how many things are in it. */
  const list = (at: number) => ({ bits: section(number(at, 3), number(at + 3, 3)), count: number(at + 6, 2) })

  const colorEnds = readColorEnds(list(33))
  const colorPicks = readColorPicks(list(41))
  const alphaEnds = hasAlpha ? readAlphaEnds(list(49)) : new Uint16Array(0)
  const alphaPicks = hasAlpha ? readAlphaPicks(list(57)) : new Uint16Array(0)

  const tables = section(number(67, 3), number(65, 2))
  const references = tables.codes()
  const [colorEndCodes, colorPickCodes] = [tables.codes(), tables.codes()]
  const [alphaEndCodes, alphaPickCodes] = hasAlpha ? [tables.codes(), tables.codes()] : []

  const levels: Uint8Array[] = []
  for (let level = first; level < levelCount; level++) {
    const from = number(LEVEL_OFFSETS + level * 4, 4)
    const to = level + 1 < levelCount ? number(LEVEL_OFFSETS + level * 4 + 4, 4) : bytes.length
    const bits = section(from, to - from)
    const across = Math.max(1, ((width >> level) + 3) >> 2)
    const up = Math.max(1, ((height >> level) + 3) >> 2)
    const size = hasAlpha ? 8 : 4
    const out = new Uint16Array(across * up * size)
    // Blocks come in twos by two, also where the picture has only half of them.
    const columns = (across + 1) & ~1
    const rows = (up + 1) & ~1
    const fromBelow = new Uint8Array(columns)
    const colorAbove = new Uint32Array(columns)
    const alphaAbove = new Uint32Array(columns)
    let color = 0
    let alpha = 0
    let group = 0
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        if (!(y & 1) && !(x & 1)) group = references.read(bits)
        let reference = fromBelow[x]
        if (!(y & 1)) {
          reference = group & 3
          fromBelow[x] = (group >> 2) & 3
          group >>= 4
        }
        // The colours are new ones, those of the block before, or those of the block in the row before.
        if (reference === 0) {
          color = (color + colorEndCodes.read(bits)) % (colorEnds.length / 2)
          if (alphaEndCodes) alpha = (alpha + alphaEndCodes.read(bits)) % alphaEnds.length
        } else if (reference !== 1) {
          color = colorAbove[x]
          alpha = alphaAbove[x]
        }
        colorAbove[x] = color
        alphaAbove[x] = alpha
        const colorPick = colorPickCodes.read(bits)
        const alphaPick = alphaPickCodes ? alphaPickCodes.read(bits) : 0
        if (x >= across || y >= up) continue
        let o = (y * across + x) * size
        if (hasAlpha) {
          out[o++] = alphaEnds[alpha]
          for (let i = 0; i < 3; i++) out[o++] = alphaPicks[alphaPick * 3 + i]
        }
        out[o++] = colorEnds[color * 2]
        out[o++] = colorEnds[color * 2 + 1]
        out[o++] = colorPicks[colorPick * 2]
        out[o] = colorPicks[colorPick * 2 + 1]
      }
    }
    levels.push(new Uint8Array(out.buffer))
  }
  return { format: hasAlpha ? 'DXT5' : 'DXT1', levels }
}

interface List {
  bits: Bits
  count: number
}

/** Pairs of colours with 5, 6 and 5 bits, each written as the difference to the one before. */
function readColorEnds({ bits, count }: List) {
  const [five, six] = [bits.codes(), bits.codes()]
  const out = new Uint16Array(count * 2)
  const now = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 6; k++) now[k] = k % 3 === 1 ? (now[k] + six.read(bits)) & 63 : (now[k] + five.read(bits)) & 31
    out[i * 2] = (now[0] << 11) | (now[1] << 5) | now[2]
    out[i * 2 + 1] = (now[3] << 11) | (now[4] << 5) | now[5]
  }
  return out
}

function readColorPicks({ bits, count }: List) {
  const codes = bits.codes()
  const out = new Uint32Array(count)
  for (let i = 0, now = 0; i < count; i++) {
    for (let k = 0; k < 32; k += 4) now ^= codes.read(bits) << k
    // From the order between the two colours to the one DXT has: 0, 2, 3, 1.
    out[i] = ((now ^ (now << 1)) & 0xaaaaaaaa) | ((now >>> 1) & 0x55555555)
  }
  return new Uint16Array(out.buffer)
}

function readAlphaEnds({ bits, count }: List) {
  const codes = bits.codes()
  const out = new Uint16Array(count)
  for (let i = 0, a = 0, b = 0; i < count; i++) {
    a = (a + codes.read(bits)) & 255
    b = (b + codes.read(bits)) & 255
    out[i] = a | (b << 8)
  }
  return out
}

function readAlphaPicks({ bits, count }: List) {
  const codes = bits.codes()
  const out = new Uint16Array(count * 3)
  const now = [0, 0]
  for (let i = 0; i < count; i++) {
    const [low, high] = now.map((_, half) => {
      let picks = 0
      for (let k = 0; k < 24; k += 6) {
        now[half] ^= codes.read(bits) << k
        const two = (now[half] >> k) & 63
        picks |= (ALPHA_ORDER[two & 7] | (ALPHA_ORDER[two >> 3] << 3)) << k
      }
      return picks
    })
    out[i * 3] = low
    out[i * 3 + 1] = (low >> 16) | (high << 8)
    out[i * 3 + 2] = high >> 8
  }
  return out
}
