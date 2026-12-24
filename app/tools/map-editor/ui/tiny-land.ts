import type { LandPicture } from '../terrain/land-picture'

/** How far down the camera looks, and how much of the picture's width the map takes. */
const TILT = 0.86
const WIDE = 1.02
/** Mountains stand out a bit more than they do, as there are so few pixels for them. */
const TALL = 1.35
const SUN = [0.58, 0.72, 0.38]
/** What sunlight, the sky and the haze between here and there add up to, as light. */
const LIGHT = [2.15, 2.0, 1.72]
const SKY = [0.42, 0.52, 0.72]
/** The sea where it is deep and where it is shallow, and its surf. */
const DEEP = [56, 78, 112]
const SHALLOW = [92, 124, 136]
const SURF = [176, 188, 190]

const BRIGHT = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2)
/** Light to what the screen shows, about the way the big picture is graded. */
const SHOWN = Uint8Array.from({ length: 1024 }, (_, i) => {
  const x = (i / 1023) * 2 * 1.42
  return 255 * Math.min(1, ((x * (1 + x / 9)) / (1 + x)) ** (1 / 2.2) * 1.06 + 0.02)
})
const shown = (light: number) => SHOWN[Math.min(1023, (light * 511.5) | 0)]

/**
 * Draws land as seen from a plane, without the graphics card. Each column of the picture walks away from the camera
 * and only paints what isn't hidden by what is in front.
 */
export function drawTiny(canvas: HTMLCanvasElement, { res, heights, colors }: LandPicture, size: number, turn: number, time = 0) {
  const cells = res - 1
  const { width, height } = canvas
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const pixels = new Uint32Array(image.data.buffer)
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  /** Of the map for one pixel, across and away from the camera. */
  const across = 1 / (width * WIDE)
  const away = across / Math.sin(TILT)
  /** Rows of the picture for each metre of height. */
  const tall = ((width * WIDE) / size) * Math.cos(TILT) * TALL
  const slope = (cells / size) * 1.6
  const lit = [0, 0, 0]
  for (let px = 0; px < width; px++) {
    const side = (px + 0.5 - width / 2) * across
    /** The highest row painted so far. */
    let top = height
    for (let row = height + 40; top > 0 && row > -height; row -= 0.5) {
      const far = (height * 0.52 - row) * away
      const u = side * cos - far * sin
      const v = side * sin + far * cos
      const x = (u + 0.5) * cells - 0.5
      const z = (v + 0.5) * cells - 0.5
      const x0 = x | 0
      const z0 = z | 0
      const isMap = x >= 0 && z >= 0 && x0 < cells - 1 && z0 < cells - 1
      const at = z0 * res + x0
      const fx = x - x0
      const fz = z - z0
      const ground = isMap ? (heights[at] * (1 - fx) + heights[at + 1] * fx) * (1 - fz) + (heights[at + res] * (1 - fx) + heights[at + res + 1] * fx) * fz : -60
      const y = Math.max(0, Math.round(row - Math.max(0, ground) * tall))
      if (y >= top) continue
      let red: number
      let green: number
      let blue: number
      if (ground > 0) {
        const dx = (heights[at + 1] - heights[at]) * slope
        const dz = (heights[at + res] - heights[at]) * slope
        const long = Math.sqrt(1 + dx * dx + dz * dz)
        const k = ((fz > 0.5 ? z0 + 1 : z0) * cells + (fx > 0.5 ? x0 + 1 : x0)) * 4
        // Forests are dark, and no two trees are the same.
        const wood = colors[k + 3] / 255
        const own = wood ? wood * (0.42 + 0.3 * ((((k * 7919) >> 5) & 15) / 15)) : 0
        // Steep ground is bare, dark rock.
        const steep = Math.min(1, Math.max(0, (0.72 - 1 / long) * 7))
        const sun = Math.max(0, (SUN[1] - dx * SUN[0] + dz * SUN[2]) / long)
        for (let c = 0; c < 3; c++) lit[c] = BRIGHT[colors[k + c]] * (1 - own) * (1 - steep * 0.55) * (LIGHT[c] * sun + SKY[c])
        red = shown(lit[0])
        green = shown(lit[1])
        blue = shown(lit[2])
      } else {
        const part = Math.exp(ground / 5)
        // Waves come in along the shore while someone looks.
        const wave = time && ground > -7 ? Math.max(0, Math.sin(ground * 1.4 + time * 2.4 + Math.sin(x * 0.5) + Math.sin(z * 0.43)) - 0.6) * (1 + ground / 7) : 0
        const surf = Math.min(1, wave + (ground > -0.9 ? 0.7 : 0))
        red = (DEEP[0] + (SHALLOW[0] - DEEP[0]) * part) * (1 - surf) + SURF[0] * surf
        green = (DEEP[1] + (SHALLOW[1] - DEEP[1]) * part) * (1 - surf) + SURF[1] * surf
        blue = (DEEP[2] + (SHALLOW[2] - DEEP[2]) * part) * (1 - surf) + SURF[2] * surf
      }
      // Air between here and there.
      const haze = Math.max(0, 1 - row / height) * 0.16
      red += (150 - red) * haze
      green += (172 - green) * haze
      blue += (196 - blue) * haze
      const paint = 0xff000000 | (blue << 16) | (green << 8) | red
      for (let i = y; i < top; i++) pixels[i * width + px] = paint
      top = y
    }
  }
  context.putImageData(image, 0, 0)
}

/** The same, to keep as a file. */
export async function tinyPicture(picture: LandPicture, size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 240
  drawTiny(canvas, picture, size, 0.45)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88))
}
