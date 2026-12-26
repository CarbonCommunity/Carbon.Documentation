import type { LandPicture } from '../terrain/land-picture'
import type { Comparison } from './compare'

const SEA = [30, 58, 76]

/** The land from above, with north at the top. `mix` changes the color of a cell. */
function draw(canvas: HTMLCanvasElement, { heights, colors, res }: LandPicture, mix: (at: number, color: number[]) => number[]) {
  const cells = res - 1
  canvas.width = canvas.height = cells
  const context = canvas.getContext('2d')!
  const image = context.createImageData(cells, cells)
  for (let z = 0; z < cells; z++) {
    for (let x = 0; x < cells; x++) {
      const at = z * cells + x
      const height = heights[z * res + x]
      const light = 1 + Math.max(-0.45, Math.min(0.45, (heights[z * res + x + 1] - height - (heights[(z + 1) * res + x] - height)) * -0.07))
      const deep = Math.max(0.45, 1 + height / 60)
      const color = mix(at, height < 0 ? SEA.map((v) => v * deep) : [0, 1, 2].map((k) => colors[at * 4 + k] * light))
      const to = ((cells - 1 - z) * cells + x) * 4
      for (let k = 0; k < 3; k++) image.data[to + k] = color[k]
      image.data[to + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
}

export const drawLand = (canvas: HTMLCanvasElement, land: LandPicture) => draw(canvas, land, (_, color) => color)

/** The second map in gray, with everything that has another height on top of it. */
export function drawDifference(canvas: HTMLCanvasElement, { b, apart, monuments, size }: Comparison) {
  draw(canvas, b, (at, [red, green, blue]) => {
    const gray = (red * 0.3 + green * 0.59 + blue * 0.11) * 0.55
    const strength = apart[at] ? Math.min(1, 0.3 + apart[at] / 12) : 0
    return [gray + (235 - gray) * strength, gray + (120 - gray) * strength, gray + (40 - gray) * strength]
  })
  const context = canvas.getContext('2d')!
  const at = ([x, z]: [number, number]): [number, number] => [(x / size + 0.5) * canvas.width, (0.5 - z / size) * canvas.height]
  context.lineWidth = 2
  for (const { from, to } of monuments) {
    if (from && to) {
      context.strokeStyle = '#ffffff'
      context.beginPath()
      context.moveTo(...at(from))
      context.lineTo(...at(to))
      context.stroke()
    }
    for (const [place, color] of [[from, '#ff5d4d'], [to, '#9be15d']] as const) {
      if (!place) continue
      const [x, y] = at(place)
      context.fillStyle = color
      context.fillRect(x - 4, y - 4, 8, 8)
    }
  }
}
