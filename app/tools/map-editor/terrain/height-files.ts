/** Heights as a picture or a plain list of numbers, the way other programs read and write them. 0 is the lowest, 1 the highest. */
export interface HeightPicture {
  width: number
  height: number
  /** Rows from the top of the picture down. */
  values: Float32Array
  /** 8 bit pictures only know 256 heights, which shows as steps. */
  isCoarse: boolean
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const pipe = async (parts: BlobPart[], stream: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer())

/** Browsers only give 8 of the 16 bits a picture can have, so PNG files are read here. */
export async function readPicture(file: Blob): Promise<HeightPicture> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const png = SIGNATURE.every((x, i) => bytes[i] === x) ? await readPng(bytes) : null
  if (png) return png
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { colorSpaceConversion: 'none' })
  } catch {
    throw new Error('This isn’t a picture the browser can read.')
  }
  const { width, height } = bitmap
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  const values = new Float32Array(width * height)
  for (let i = 0; i < values.length; i++) values[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 765
  return { width, height, values, isCoarse: true }
}

/** Null for the few kinds of PNG that are left to the browser. */
async function readPng(bytes: Uint8Array): Promise<HeightPicture | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const packed: BlobPart[] = []
  let width = 0
  let height = 0
  let depth = 0
  let kind = 0
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const start = at + 8
    if (start + length > bytes.length) throw new Error('This picture is cut off.')
    if (name === 'IHDR') {
      width = view.getUint32(start)
      height = view.getUint32(start + 4)
      depth = bytes[start + 8]
      kind = bytes[start + 9]
      const isInterlaced = bytes[start + 12] !== 0
      if (isInterlaced || kind === 3 || depth < 8) return null
    } else if (name === 'IDAT') packed.push(bytes.subarray(start, start + length) as Uint8Array<ArrayBuffer>)
    else if (name === 'IEND') break
    at = start + length + 4
  }
  if (!width || !height || width * height > 16385 * 16385) throw new Error('This picture is too large.')
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[kind]
  const size = depth / 8
  const step = channels * size
  const line = width * step
  const raw = await pipe(packed, new DecompressionStream('deflate'))
  if (raw.length < (line + 1) * height) throw new Error('This picture is cut off.')
  const values = new Float32Array(width * height)
  const colors = channels >= 3 ? 3 : 1
  const most = (depth === 16 ? 65535 : 255) * colors
  let isGray = true
  for (let row = 0; row < height; row++) {
    const from = row * (line + 1)
    unfilter(raw, from, line, step, row > 0)
    for (let x = 0; x < width; x++) {
      const at = from + 1 + x * step
      let sum = 0
      for (let c = 0; c < colors; c++) sum += size === 2 ? (raw[at + c * 2] << 8) | raw[at + c * 2 + 1] : raw[at + c]
      values[row * width + x] = sum / most
      if (isGray && size === 2 && colors === 1 && raw[at] !== raw[at + 1]) isGray = false
    }
  }
  // Some programs save 8 bits twice as 16.
  return { width, height, values, isCoarse: size === 1 || (colors === 1 && isGray) }
}

/** Every row of a PNG is written as the difference from what is around it. */
function unfilter(raw: Uint8Array, from: number, line: number, step: number, hasAbove: boolean) {
  const kind = raw[from]
  if (!kind) return
  const start = from + 1
  const above = start - line - 1
  for (let i = 0; i < line; i++) {
    const left = i >= step ? raw[start + i - step] : 0
    const up = hasAbove ? raw[above + i] : 0
    let guess = 0
    if (kind === 1) guess = left
    else if (kind === 2) guess = up
    else if (kind === 3) guess = (left + up) >> 1
    else if (kind === 4) {
      const corner = i >= step && hasAbove ? raw[above + i - step] : 0
      const p = left + up - corner
      const a = Math.abs(p - left)
      const b = Math.abs(p - up)
      const c = Math.abs(p - corner)
      guess = a <= b && a <= c ? left : b <= c ? up : corner
    }
    raw[start + i] = (raw[start + i] + guess) & 255
  }
}

let crcs: Uint32Array | null = null
function crc(bytes: Uint8Array) {
  crcs ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c
  })
  let value = 0xffffffff
  for (let i = 0; i < bytes.length; i++) value = crcs[(value ^ bytes[i]) & 255] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

function chunk(name: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)))
  return out
}

/** A gray picture with 16 bits. `values` are whole numbers up to 65535, from the top down. */
export async function writePng(values: Uint16Array, width: number, height: number): Promise<Blob> {
  const raw = new Uint8Array((width * 2 + 1) * height)
  for (let row = 0; row < height; row++) {
    const at = row * (width * 2 + 1)
    raw[at] = 1
    // Each as the difference from the one before, which packs far better.
    let before = 0
    for (let x = 0; x < width; x++) {
      const value = values[row * width + x]
      raw[at + 1 + x * 2] = (value >> 8) - (before >> 8)
      raw[at + 2 + x * 2] = value - before
      before = value
    }
  }
  const head = new Uint8Array(13)
  const view = new DataView(head.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  head[8] = 16
  const packed = await pipe([raw], new CompressionStream('deflate'))
  return new Blob([new Uint8Array(SIGNATURE), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))], { type: 'image/png' })
}

/** Plain 16 bit numbers in a square, the low half first, as nearly every program writes them. */
export function readRaw(bytes: Uint8Array): HeightPicture {
  const side = Math.round(Math.sqrt(bytes.length / 2))
  if (side < 2 || side * side * 2 !== bytes.length) throw new Error('This RAW file isn’t a square of 16 bit numbers.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const values = new Float32Array(side * side)
  for (let i = 0; i < values.length; i++) values[i] = view.getUint16(i * 2, true) / 65535
  return { width: side, height: side, values, isCoarse: false }
}

/** Evens out steps of an 8 bit picture: blurs, but only as far as a step goes. */
export function easeSteps({ width, height, values }: HeightPicture) {
  const most = 0.9 / 255
  let from = values
  for (let n = 0; n < 6; n++) {
    const out = new Float32Array(from.length)
    const reach = 1 + (n % 3)
    for (let y = 0; y < height; y++) {
      const up = Math.max(0, y - reach) * width
      const down = Math.min(height - 1, y + reach) * width
      for (let x = 0; x < width; x++) {
        const left = Math.max(0, x - reach)
        const right = Math.min(width - 1, x + reach)
        const line = y * width
        const even = (from[line + left] + from[line + right] + from[up + x] + from[down + x] + from[line + x] * 2 + (from[up + left] + from[up + right] + from[down + left] + from[down + right]) * 0.5) / 8
        const was = values[line + x]
        out[line + x] = Math.min(was + most, Math.max(was - most, even))
      }
    }
    from = out
  }
  return from
}
