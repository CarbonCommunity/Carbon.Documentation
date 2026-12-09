/** Decompresses a raw LZ4 block (no frame header), as used by UnityFS chunk compression. */
export function lz4Decompress(src: Uint8Array, uncompressedSize: number): Uint8Array {
  const dst = new Uint8Array(uncompressedSize)
  let si = 0
  let di = 0
  while (si < src.length) {
    const token = src[si++]
    let literalLength = token >> 4
    if (literalLength === 15) {
      let b: number
      do {
        b = src[si++]
        literalLength += b
      } while (b === 255)
    }
    dst.set(src.subarray(si, si + literalLength), di)
    si += literalLength
    di += literalLength
    if (si >= src.length) {
      break
    }
    const offset = src[si] | (src[si + 1] << 8)
    si += 2
    let matchLength = token & 15
    if (matchLength === 15) {
      let b: number
      do {
        b = src[si++]
        matchLength += b
      } while (b === 255)
    }
    matchLength += 4
    let mi = di - offset
    if (offset >= matchLength) {
      dst.copyWithin(di, mi, mi + matchLength)
      di += matchLength
    } else {
      for (let k = 0; k < matchLength; k++) {
        dst[di++] = dst[mi++]
      }
    }
  }
  return dst
}
