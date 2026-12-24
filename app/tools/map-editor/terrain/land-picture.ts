import { type Grids, heightOf } from '../model/grids'
import { B, GROUNDS, rgbOf } from '../model/layers'
import { createLand, type LandOptions } from './landscape'

/** What the start screen draws of land that isn't made yet. */
export interface LandPicture {
  /** Cells along each side. */
  res: number
  heights: Float32Array
  /** What the ground looks like without any light on it, and how thick the forest is. From south to north. */
  colors: Uint8Array
  /** Square kilometres above the sea. */
  land: number
  highest: number
}

const GROUND = GROUNDS.map((x) => rgbOf(x.color))
/** What grass and forest look like in each biome. */
const GREEN: Record<number, [grass: number[], forest: number[]]> = {
  [B.Arid]: [[0.72, 0.6, 0.36], [0.5, 0.47, 0.27]],
  [B.Temperate]: [[0.47, 0.56, 0.27], [0.24, 0.36, 0.18]],
  [B.Tundra]: [[0.56, 0.48, 0.29], [0.38, 0.33, 0.2]],
  [B.Arctic]: [[0.8, 0.85, 0.88], [0.55, 0.64, 0.66]],
  [B.Jungle]: [[0.3, 0.48, 0.2], [0.11, 0.29, 0.14]],
}

export const pictureLand = (options: LandOptions, cells: number) => pictureOf(createLand(options, undefined, cells), options.size, cells)

/** Of land that exists. With fewer cells than it has, it shows every so manyth. */
export function pictureOf(grids: Grids, size: number, cells: number): LandPicture {
  const res = cells + 1
  const { data, res: from } = grids.height
  const along = Int32Array.from({ length: res }, (_, i) => Math.round((i * (from - 1)) / cells))
  const heights = new Float32Array(res * res)
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) heights[z * res + x] = heightOf(data[along[z] * from + along[x]])
  const wide = grids.splat.res
  const middle = Int32Array.from({ length: cells }, (_, i) => Math.floor(((i + 0.5) * wide) / cells))
  const colors = new Uint8Array(cells * cells * 4)
  const splat = grids.splat.data
  const biome = grids.biome.data
  const count = wide * wide
  let land = 0
  let highest = 0
  for (let z = 0; z < cells; z++) {
    for (let x = 0; x < cells; x++) {
      const i = z * cells + x
      const height = heights[z * res + x]
      if (height > 0) land++
      highest = Math.max(highest, height)
      const source = middle[z] * wide + middle[x]
      let b = 0
      for (let k = 1; k < 5; k++) if (biome[k * count + source] > biome[b * count + source]) b = k
      const color = [0, 0, 0]
      for (let k = 0; k < 8; k++) {
        const weight = splat[k * count + source] / 255
        if (!weight) continue
        const from = k === 4 ? GREEN[b][0] : k === 5 ? GREEN[b][1] : GROUND[k]
        for (let c = 0; c < 3; c++) color[c] += from[c] * weight
      }
      for (let c = 0; c < 3; c++) colors[i * 4 + c] = Math.min(255, color[c] * 255)
      colors[i * 4 + 3] = height > 0 ? splat[5 * count + source] : 0
    }
  }
  return { res, heights, colors, land: (land / (cells * cells)) * (size / 1000) ** 2, highest }
}
