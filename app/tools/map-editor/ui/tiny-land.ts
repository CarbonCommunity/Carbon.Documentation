import type { LandPicture } from '../terrain/land-picture'

/** How far the small land is tipped towards who looks at it. */
const LOW = 0.62
const SUN = [-0.55, 0.62, -0.56]
const DEEP = [16, 62, 82]
const SHALLOW = [44, 122, 128]

/** Draws land as a small round model, without the graphics card: one upright line for each cell, from back to front. */
export function drawTiny(canvas: HTMLCanvasElement, { res, heights, colors }: LandPicture, size: number, turn: number, time = 0) {
  const cells = res - 1
  const { width, height } = canvas
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const pixels = new Uint32Array(image.data.buffer)
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const wide = width * 0.94
  /** Pixels for each metre of height. */
  const tall = (wide / size) * 1.9 * Math.sqrt(1 - LOW * LOW)
  const middle = height * 0.54
  const thick = Math.ceil((wide / cells) * 1.42)
  const slope = (cells / size) * 1.5
  const wall = Math.round(height * 0.035)
  // The axis that goes more into the picture is walked along first, from its far end.
  const isAlongX = Math.abs(sin) > Math.abs(cos)
  for (let a = 0; a < cells; a++) {
    for (let b = 0; b < cells; b++) {
      const x = isAlongX ? (sin > 0 ? a : cells - 1 - a) : b
      const z = isAlongX ? b : cos > 0 ? cells - 1 - a : a
      const u = (x + 0.5) / cells - 0.5
      const v = 0.5 - (z + 0.5) / cells
      const away = u * u + v * v
      if (away > 0.249) continue
      const i = z * res + x
      const ground = heights[i]
      const k = (z * cells + x) * 4
      let red: number
      let green: number
      let blue: number
      if (ground > 0) {
        const dx = (heights[i + 1] - ground) * slope
        const dz = (heights[i] - heights[i + res]) * slope
        const light = 0.5 + (0.95 * Math.max(0, -dx * SUN[0] + SUN[1] - dz * SUN[2])) / Math.sqrt(1 + dx * dx + dz * dz)
        const shade = light * (1 - colors[k + 3] / 900)
        red = colors[k] * shade
        green = colors[k + 1] * shade
        blue = colors[k + 2] * shade * 1.03
      } else {
        const part = Math.exp(ground / 11)
        // Waves roll in along the shore.
        const wave = ground > -16 ? Math.max(0, Math.sin(ground * 0.75 + time * 2.6 + Math.sin(x * 0.5) + Math.sin(z * 0.43)) - 0.45) * (1 + ground / 16) : 0
        const foam = Math.max(wave * 0.75, ground > -2.5 ? 0.55 : 0)
        red = (DEEP[0] + (SHALLOW[0] - DEEP[0]) * part) * (1 - foam) + 222 * foam
        green = (DEEP[1] + (SHALLOW[1] - DEEP[1]) * part) * (1 - foam) + 236 * foam
        blue = (DEEP[2] + (SHALLOW[2] - DEEP[2]) * part) * (1 - foam) + 236 * foam
      }
      const color = 0xff000000 | (Math.min(255, blue) << 16) | (Math.min(255, green) << 8) | Math.min(255, red)
      const left = Math.round(width / 2 + (u * cos - v * sin) * wide - thick / 2)
      const base = middle + (u * sin + v * cos) * wide * LOW
      const top = Math.max(0, Math.round(base - Math.max(0, ground) * tall))
      const isRim = away > 0.236
      const bottom = Math.min(height - 1, Math.round(base) + (isRim ? wall : thick))
      const dark = isRim ? 0xff000000 | ((blue * 0.45) << 16) | ((green * 0.45) << 8) | (red * 0.45) : color
      const step = Math.round(base) + thick
      for (let y = top; y <= bottom; y++) {
        const paint = y >= step ? dark : color
        for (let p = Math.max(0, left), end = Math.min(width, left + thick); p < end; p++) pixels[y * width + p] = paint
      }
    }
  }
  context.putImageData(image, 0, 0)
}

/** The same, to keep as a file. */
export async function tinyPicture(picture: LandPicture, size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 300
  canvas.height = 240
  drawTiny(canvas, picture, size, 0.45)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
}
