import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { type Grid, type Grids, heightOf } from '../model/grids'
import { T } from '../model/layers'

/** What of the land's topology belongs to what stands there. The rest, like tiers and the sea, is about where it was. */
const OWN = T.Monument | T.Building | T.Decor | T.Clutter | T.Road | T.Roadside | T.Rail | T.Railside | T.Lake | T.Lakeside | T.Swamp | T.Alt
/** Metres around it over which it blends into other land. */
const FADE = 24
const MOST = 512
const STEPS = 32766

/** Takes the land around a place along, in the pictures that the game's own monuments have. `middle` is where the prefab has its base. */
export function captureLand(grids: Grids, size: number, middle: Vec3, radius: number): PrefabStamp {
  const fade = Math.min(FADE, radius * 0.6)
  const reach = radius + fade
  // One pixel more on each side: the game never reads the outermost.
  const pixelsFor = ({ res }: Grid) => Math.min(MOST, Math.max(8, Math.ceil((reach * 2 * res) / size) + 3))
  const paint = (grid: Grid, pixel: (x: number, z: number, out: Uint8Array, at: number) => void): StampPicture => {
    const width = pixelsFor(grid)
    const pixels = new Uint8Array(width * width * 4)
    for (let i = 0; i < width * width; i++) pixel(middle[0] - reach + ((i % width) / (width - 1)) * reach * 2, middle[2] - reach + (Math.floor(i / width) / (width - 1)) * reach * 2, pixels, i * 4)
    return { width, height: width, pixels }
  }
  const cellAt = ({ res }: Grid, x: number, z: number) => {
    const [cx, cz] = [x, z].map((v) => Math.min(res - 1, Math.max(0, Math.floor((v / size + 0.5) * res))))
    return cz * res + cx
  }

  const { height, splat, biome, topology, alpha } = grids
  const heightAt = (x: number, z: number) => {
    const { res, data } = height
    const [fx, fz] = [x, z].map((v) => Math.min(res - 1.001, Math.max(0, (v / size + 0.5) * (res - 1))))
    const i = Math.floor(fz) * res + Math.floor(fx)
    const [tx, tz] = [fx % 1, fz % 1]
    const low = data[i] + (data[i + 1] - data[i]) * tx
    const high = data[i + res] + (data[i + res + 1] - data[i + res]) * tx
    return heightOf(low + (high - low) * tz)
  }
  let [low, high] = [Infinity, -Infinity]
  paint(height, (x, z) => {
    const y = heightAt(x, z)
    low = Math.min(low, y)
    high = Math.max(high, y)
  })
  const range = Math.max(0.5, high - low)

  const layers = (grid: Grid, from: number) => paint(grid, (x, z, out, at) => {
    const i = cellAt(grid, x, z)
    for (let c = 0; c < 4; c++) out[at + c] = grid.data[(from + c) * grid.res * grid.res + i]
  })
  return {
    size: [reach * 2, range, reach * 2],
    extents: [reach, range / 2, reach],
    offset: [0, low - middle[1], 0],
    radius: reach,
    fade,
    splatMask: 255,
    biomeMask: 31,
    topologyMask: OWN,
    removesTopology: false,
    cliffSplat: false,
    cliffTopology: true,
    // 16 bits in the red and the blue.
    height: paint(height, (x, z, out, at) => {
      const value = Math.round(((heightAt(x, z) - low) / range) * STEPS)
      out[at] = value & 255
      out[at + 2] = value >> 8
    }),
    splat0: layers(splat, 0),
    splat1: layers(splat, 4),
    biome: layers(biome, 0),
    topology: paint(topology, (x, z, out, at) => {
      const bits = topology.data[cellAt(topology, x, z)] & OWN
      for (let k = 0; k < 4; k++) out[at + k] = (bits >>> (k * 8)) & 255
    }),
    alpha: paint(alpha, (x, z, out, at) => (out[at + 3] = alpha.data[cellAt(alpha, x, z)])),
  }
}
