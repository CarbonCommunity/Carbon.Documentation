import { shortOf } from '../model/grids'
import type { HeightPicture } from './height-files'
import { STAMP, type Stamp } from './landforms'

/** How the numbers of a picture become heights. */
export interface HeightRange {
  /** Metres above the sea that black and white stand for. */
  low: number
  high: number
  /** The first row is the south, as in files from Unity. */
  isFlipped: boolean
}

/** Reads between the cells of a picture, evenly enough that a small one leaves no edges on a large map. */
function reader({ width, height, values }: HeightPicture) {
  const cell = (x: number, y: number) => values[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]
  const curve = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  return (x: number, y: number) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const tx = x - ix
    const ty = y - iy
    if (!tx && !ty) return cell(ix, iy)
    const row = (k: number) => curve(cell(ix - 1, k), cell(ix, k), cell(ix + 1, k), cell(ix + 2, k), tx)
    return Math.min(1, Math.max(0, curve(row(iy - 1), row(iy), row(iy + 1), row(iy + 2), ty)))
  }
}

/** The heights of a whole map from a picture, in the file's own steps. North is up in the picture, and last on the map. */
export function heightsOf(picture: HeightPicture, res: number, { low, high, isFlipped }: HeightRange) {
  const at = reader(picture)
  const out = new Int16Array(res * res)
  const scaleX = (picture.width - 1) / (res - 1)
  const scaleY = (picture.height - 1) / (res - 1)
  for (let z = 0; z < res; z++) {
    const y = (isFlipped ? z : res - 1 - z) * scaleY
    for (let x = 0; x < res; x++) out[z * res + x] = shortOf(low + at(x * scaleX, y) * (high - low))
  }
  return out
}

/** All that a map can hold, from its lowest to its highest, in 16 bits. Read again it gives exactly the same land. */
export function levelsOf(data: Int16Array, res: number, isFlipped: boolean) {
  const out = new Uint16Array(res * res)
  for (let z = 0; z < res; z++) {
    const row = (isFlipped ? z : res - 1 - z) * res
    for (let x = 0; x < res; x++) out[row + x] = Math.round((Math.min(32766, Math.max(0, data[z * res + x])) * 65535) / 32766)
  }
  return out
}

/** A stamp from a picture. Its darkest place is the ground it stands on. */
export function stampOf(picture: HeightPicture, name: string): Stamp {
  const { values, width, height } = picture
  let low = Infinity
  let high = -Infinity
  for (const value of values) {
    if (value < low) low = value
    if (value > high) high = value
  }
  if (high - low < 1e-5) throw new Error('This picture is the same everywhere, so there are no heights in it.')
  const at = reader(picture)
  const res = Math.min(STAMP, Math.max(64, width, height))
  const heights = new Float32Array(res * res)
  // The longer side fills the square, the rest around it is flat.
  const side = Math.max(width, height)
  for (let z = 0; z < res; z++) {
    const y = (1 - z / (res - 1)) * (side - 1) - (side - height) / 2
    for (let x = 0; x < res; x++) {
      const px = (x / (res - 1)) * (side - 1) - (side - width) / 2
      if (px >= 0 && y >= 0 && px <= width - 1 && y <= height - 1) heights[z * res + x] = (at(px, y) - low) / (high - low)
    }
  }
  return { id: `picture-${Date.now()}`, name, res, heights, isSquare: true }
}
