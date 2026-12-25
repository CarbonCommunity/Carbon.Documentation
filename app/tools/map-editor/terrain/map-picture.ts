import { S } from '../model/layers'

type Color = [red: number, green: number, blue: number]

// How the game paints its map (MapImageRenderer), from 0 to 1.
const START: Color = [0.286, 0.271, 0.247]
const WATER: Color = [0.169, 0.318, 0.362]
const OFF_SHORE: Color = [0.041, 0.221, 0.275]
/** The ground, in the order the game lays it over each other. */
const LAYERS: [layer: number, color: Color][] = [
  [S.Gravel, [0.25, 0.243, 0.22]],
  [S.Stones, [0.137, 0.278, 0.276]],
  [S.Rock, [0.4, 0.394, 0.375]],
  [S.Dirt, [0.6, 0.48, 0.33]],
  [S.Grass, [0.355, 0.37, 0.204]],
  [S.Forest, [0.248, 0.3, 0.07]],
  [S.Sand, [0.7, 0.66, 0.528]],
  [S.Snow, [0.863, 0.929, 0.941]],
]
const SUN = [0.95, 2.87, 2.37].map((x) => x / Math.hypot(0.95, 2.87, 2.37))
const SUN_POWER = 0.65
const BRIGHTNESS = 1.05
const CONTRAST = 0.94
/** The sea has its darkest color from here down (m). */
const DEEPEST = 50
/** Lakes and rivers look at least this deep (m). */
const FRESH = 1

const MOST = 2048
/** How long it may paint before the page gets its turn (ms). */
const SLICE = 10

export const OPEN_SEA = `rgb(${OFF_SHORE.map((x) => Math.round(x * BRIGHTNESS * 255)).join(' ')})`

/** Land to paint, each cell by its number from the south-west corner. */
export interface PaintedLand {
  /** Metres. */
  size: number
  height: { res: number; at: (cell: number) => number }
  /** How high the water stands, where there is any. */
  water: { res: number; at: (cell: number) => number } | null
  /** How much of a layer there is, up to 255. */
  splat: { res: number; share: (layer: number, cell: number) => number }
}

/** The land from above, painted the way the game does it for its own map. North is up. */
export class MapPicture {
  readonly canvas = window.document.createElement('canvas')
  private isStale = true
  private run = 0
  /** Whoever looks at it now. */
  private onPart = () => {}

  constructor(private readonly land: () => PaintedLand) {
    this.canvas.width = this.canvas.height = Math.min(MOST, land().splat.res)
  }

  /** The land isn't as it was painted anymore. */
  spoil() {
    this.isStale = true
  }

  /** Paints it again if the land changed. `onPart` is called whenever there is more to see. */
  async update(isSea: (x: number, z: number) => boolean, onPart: () => void) {
    this.onPart = onPart
    if (!this.isStale) return onPart()
    this.isStale = false
    const run = ++this.run
    const { width: res } = this.canvas
    const context = this.canvas.getContext('2d')!
    const { size, height, water, splat } = this.land()
    const image = context.createImageData(res, 32)
    const last = height.res - 1
    const metres = size / last
    const at = (x: number, z: number) => height.at(Math.min(last, Math.max(0, z)) * height.res + Math.min(last, Math.max(0, x)))
    let start = performance.now()
    for (let top = 0; top < res; top += image.height) {
      for (let row = top, o = 0; row < Math.min(res, top + image.height); row++) {
        const north = 1 - (row + 0.5) / res
        const hz = Math.round(north * last)
        const sz = Math.floor(north * splat.res) * splat.res
        const wz = water ? Math.round(north * (water.res - 1)) * water.res : 0
        for (let column = 0; column < res; column++, o += 4) {
          const east = (column + 0.5) / res
          const hx = Math.round(east * last)
          const ground = at(hx, hz)
          let [red, green, blue] = START
          const mix = (color: Color, share: number) => {
            red += (color[0] - red) * share
            green += (color[1] - green) * share
            blue += (color[2] - blue) * share
          }
          const cell = sz + Math.floor(east * splat.res)
          for (const [layer, color] of LAYERS) {
            const share = splat.share(layer, cell)
            if (share) mix(color, share / 255)
          }
          const surface = water ? water.at(wz + Math.round(east * (water.res - 1))) : 0
          let depth = 0
          if (surface > 0.1 && surface > ground) depth = Math.max(FRESH, surface - ground)
          else if (ground < 0 && isSea((east - 0.5) * size, (north - 0.5) * size)) depth = -ground
          if (depth > 0) {
            mix(WATER, Math.min(1, 0.5 + depth / 5))
            mix(OFF_SHORE, Math.min(1, depth / DEEPEST))
          } else {
            const nx = (at(hx - 1, hz) - at(hx + 1, hz)) / (2 * metres)
            const nz = (at(hx, hz - 1) - at(hx, hz + 1)) / (2 * metres)
            const sun = Math.max(0, (nx * SUN[0] + SUN[1] + nz * SUN[2]) / Math.hypot(nx, 1, nz))
            const light = (1 + (sun - 0.5) * SUN_POWER) * CONTRAST
            red = red * light + 0.5 * (1 - CONTRAST)
            green = green * light + 0.5 * (1 - CONTRAST)
            blue = blue * light + 0.5 * (1 - CONTRAST)
          }
          image.data[o] = red * BRIGHTNESS * 255
          image.data[o + 1] = green * BRIGHTNESS * 255
          image.data[o + 2] = blue * BRIGHTNESS * 255
          image.data[o + 3] = 255
        }
      }
      context.putImageData(image, 0, top)
      if (performance.now() - start < SLICE) continue
      this.onPart()
      await new Promise((resolve) => setTimeout(resolve))
      // Another one has begun since.
      if (run !== this.run) return
      start = performance.now()
    }
    this.onPart()
  }
}
