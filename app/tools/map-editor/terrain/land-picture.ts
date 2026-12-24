import { type Grids, heightOf } from '../model/grids'
import { B, S } from '../model/layers'
import { createLand, type LandOptions } from './landscape'

/** What the start screen draws of land that isn't made yet. */
export interface LandPicture {
  /** Cells along each side. */
  res: number
  heights: Float32Array
  /** What the ground looks like without any light on it, and how thick the forest is. From south to north. */
  colors: Uint8Array
  /** The biome there is most of in each cell. */
  biomes: Uint8Array
  /** Square kilometres above the sea. */
  land: number
  highest: number
}

/**
 * What each ground looks like from far away in each biome: arid, temperate, tundra, arctic and jungle. Worked out
 * from the game's own settings for its terrain, the way the editor does for ground that is far off.
 */
const GROUND: Record<number, number[][]> = {
  [S.Dirt]: [[103, 94, 72], [89, 82, 65], [99, 89, 74], [186, 189, 188], [89, 82, 65]],
  [S.Snow]: [[180, 188, 193], [180, 188, 193], [180, 188, 193], [180, 188, 193], [180, 188, 193]],
  [S.Sand]: [[118, 104, 82], [109, 103, 87], [82, 76, 63], [87, 91, 84], [109, 103, 87]],
  [S.Rock]: [[136, 128, 112], [86, 84, 79], [86, 83, 72], [131, 139, 144], [86, 84, 79]],
  [S.Grass]: [[146, 135, 115], [63, 70, 34], [83, 69, 33], [172, 180, 186], [63, 70, 34]],
  [S.Forest]: [[121, 109, 90], [84, 85, 52], [83, 70, 43], [145, 147, 147], [85, 75, 48]],
  [S.Stones]: [[103, 94, 75], [86, 87, 79], [83, 82, 73], [113, 120, 125], [86, 87, 79]],
  [S.Gravel]: [[118, 106, 87], [89, 89, 82], [83, 82, 74], [146, 152, 154], [89, 89, 82]],
}
/** Rivers and lakes from far away. */
const FRESH = [62, 82, 92]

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
  const biomes = new Uint8Array(cells * cells)
  const splat = grids.splat.data
  const biome = grids.biome.data
  const { data: water, res: waterRes } = grids.water
  const hasRivers = waterRes === from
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
      let most = B.Temperate as number
      let all = 0
      for (let b = 0; b < 5; b++) {
        const share = biome[b * count + source]
        all += share
        if (share > biome[most * count + source]) most = b
      }
      biomes[i] = most
      let red = 0
      let green = 0
      let blue = 0
      for (let k = 0; k < 8; k++) {
        const weight = splat[k * count + source] / 255
        if (!weight) continue
        for (let b = 0; b < 5; b++) {
          const share = all ? (biome[b * count + source] / all) * weight : b === most ? weight : 0
          if (!share) continue
          const color = GROUND[k][b]
          red += color[0] * share
          green += color[1] * share
          blue += color[2] * share
        }
      }
      let forest = height > 0 ? splat[S.Forest * count + source] : 0
      if (hasRivers && height > 0) {
        const at = along[z] * from + along[x]
        if (water[at] > data[at] + 3) [red, green, blue, forest] = [...FRESH, 0]
      }
      colors[i * 4] = red
      colors[i * 4 + 1] = green
      colors[i * 4 + 2] = blue
      colors[i * 4 + 3] = forest
    }
  }
  return { res, heights, colors, biomes, land: (land / (cells * cells)) * (size / 1000) ** 2, highest }
}
