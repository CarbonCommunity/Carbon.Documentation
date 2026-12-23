/** The polynomial of Ogg's checksums, which isn't the one of zip files. */
const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i << 24
  for (let bit = 0; bit < 8; bit++) {
    value = value & 0x80000000 ? (value << 1) ^ 0x04c11db7 : value << 1
  }
  return value >>> 0
})
const FIRST = 2
const LAST = 4

function checksum(bytes: Uint8Array) {
  let value = 0
  for (const byte of bytes) {
    value = (value << 8) ^ TABLE[((value >>> 24) ^ byte) & 0xff]
  }
  return value >>> 0
}

export interface Packet {
  data: Uint8Array
  /** Samples of the sound that are done once this packet is decoded. */
  position: number
}

/** An Ogg file with every packet on a page of its own. */
export function writeOgg(packets: Packet[]): Uint8Array {
  const pages = packets.map(({ data, position }, i) => {
    // A packet ends with the first length below 255, which can be an empty one.
    const lengths = Math.floor(data.length / 255) + 1
    const page = new Uint8Array(27 + lengths + data.length)
    const view = new DataView(page.buffer)
    page.set([0x4f, 0x67, 0x67, 0x53, 0, (i === 0 ? FIRST : 0) | (i === packets.length - 1 ? LAST : 0)])
    view.setBigInt64(6, BigInt(position), true)
    view.setUint32(14, 1, true)
    view.setUint32(18, i, true)
    page[26] = lengths
    page.fill(255, 27, 27 + lengths - 1)
    page[27 + lengths - 1] = data.length % 255
    page.set(data, 27 + lengths)
    view.setUint32(22, checksum(page), true)
    return page
  })
  return join(pages)
}

export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, x) => sum + x.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
