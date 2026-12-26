import type { Pin } from '../render/diorama/life'
import { type LandPicture, pictureOf } from '../terrain/land-picture'
import { emptyGrids } from './grids'
import { S } from './layers'

/** The world as far as Rust has made it. */
export interface LiveWorld {
  picture: LandPicture
  pins: Pin[]
  /** Roads, rails and rivers. */
  lines: Float32Array[]
  objects: number
}

/** Reads what `server-mod/LivePicture.cs` writes. */
export function readLive(file: ArrayBuffer): LiveWorld {
  const long = new DataView(file).getInt32(0, true)
  const { size, cells, objects, pins, lines } = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as { size: number; cells: number; objects: number; pins: Pin[]; lines: number[][] }
  const wide = cells + 1
  // Shorts can't begin at just any byte.
  const rest = file.slice(4 + long)
  const heights = new Int16Array(rest, 0, wide * wide)
  const land = new Uint8Array(rest, wide * wide * 2)
  const count = cells * cells
  const grids = emptyGrids(size, wide, cells)
  grids.height.data.set(heights)
  grids.splat.data.set(land.subarray(0, count * 8))
  grids.biome.data.set(land.subarray(count * 8, count * 13))
  // Nothing is painted yet when the land has only just come up.
  for (let i = 0; i < count; i++) {
    let sum = 0
    for (let k = 0; k < 8; k++) sum += grids.splat.data[k * count + i]
    if (!sum) grids.splat.data[S.Grass * count + i] = 255
  }
  // The picture shows water wherever it is above the land.
  if (grids.water.res === wide) for (let z = 0; z < cells; z++) for (let x = 0; x < cells; x++) grids.water.data[z * wide + x] = land[count * 13 + z * cells + x] ? 32767 : 0
  return { picture: pictureOf(grids, size, cells), pins, lines: lines.map((x) => Float32Array.from(x)), objects }
}
