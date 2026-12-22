/** An island made from noise: the same one every time. */

export const WORLD_SIZE = 3000
export const FLOOR = -500
export const HEIGHT = 1000
export const RESOLUTION = 513

function lattice(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function noise(x: number, y: number) {
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - x0, y - y0]
  const [sx, sy] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)]
  const top = lattice(x0, y0) + (lattice(x0 + 1, y0) - lattice(x0, y0)) * sx
  const bottom = lattice(x0, y0 + 1) + (lattice(x0 + 1, y0 + 1) - lattice(x0, y0 + 1)) * sx
  return top + (bottom - top) * sy
}

function layers(x: number, y: number, count: number) {
  let sum = 0
  let weight = 0.5
  for (let i = 0; i < count; i++) {
    sum += noise(x, y) * weight
    x = x * 2 + 17
    y = y * 2 + 31
    weight /= 2
  }
  return sum
}

/** Metres above the sea at 0..1 across the map, with y up like Rust's own coordinates. */
export function heightAt(x: number, y: number) {
  const [dx, dy] = [x * 2 - 1, y * 2 - 1]
  const edge = Math.max(Math.abs(dx), Math.abs(dy)) * 0.55 + Math.hypot(dx, dy) * 0.4
  const land = layers(x * 5 + 3, y * 5 + 8, 6) * 1.25 - edge ** 2.4 * 0.95 - 0.16
  const hills = layers(x * 9 + 40, y * 9 + 12, 5)
  return land > 0 ? land * 70 + Math.max(0, hills - 0.42) * land * 520 : Math.max(-60, land * 160)
}

let heights: Float32Array | undefined

function heightField() {
  if (heights) return heights
  heights = new Float32Array(RESOLUTION * RESOLUTION)
  for (let y = 0; y < RESOLUTION; y++) {
    for (let x = 0; x < RESOLUTION; x++) heights[y * RESOLUTION + x] = heightAt(x / (RESOLUTION - 1), y / (RESOLUTION - 1))
  }
  return heights
}

/** The heights the way Rust stores them: 16-bit steps between the floor and the top. */
export function terrainBytes() {
  const field = heightField()
  const bytes = new Uint8Array(field.length * 2)
  const view = new DataView(bytes.buffer)
  field.forEach((height, i) => view.setInt16(i * 2, ((height - FLOOR) / HEIGHT) * 32766, true))
  return bytes
}

export const MONUMENTS = [
  { label: 'Launch Site', prefab: 'xlarge/launch_site_1', x: 0.66, y: 0.36 },
  { label: 'Airfield', prefab: 'large/airfield_1', x: 0.38, y: 0.57 },
  { label: 'Power Plant', prefab: 'large/powerplant_1', x: 0.57, y: 0.69 },
  { label: 'Outpost', prefab: 'medium/compound', x: 0.5, y: 0.45 },
  { label: 'Bandit Camp', prefab: 'medium/bandit_town', x: 0.31, y: 0.36 },
  { label: 'The Dome', prefab: 'small/sphere_tank', x: 0.73, y: 0.58 },
  { label: 'Harbor', prefab: 'harbor/harbor_1', x: 0.2, y: 0.52 },
  { label: 'Lighthouse', prefab: 'lighthouse/lighthouse', x: 0.53, y: 0.17 },
  { label: 'Oil Rig', prefab: 'offshore/oilrig_1', x: 0.07, y: 0.86 },
]

const SHORES: [above: number, color: [number, number, number]][] = [
  [110, [226, 226, 222]],
  [62, [128, 122, 110]],
  [30, [92, 104, 62]],
  [9, [112, 120, 68]],
  [2.5, [138, 134, 84]],
  [0, [186, 170, 124]],
  [-6, [62, 104, 112]],
  [-22, [40, 78, 92]],
  [-Infinity, [28, 58, 74]],
]

export const IMAGE_SIZE = 1024

/** The map picture, lit from the north-west. */
export async function mapImage() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = IMAGE_SIZE
  const context = canvas.getContext('2d')!
  const image = context.createImageData(IMAGE_SIZE, IMAGE_SIZE)
  const field = heightField()
  const last = RESOLUTION - 1

  const sample = (x: number, y: number) => {
    const [px, py] = [Math.min(last - 1, Math.floor(x)), Math.min(last - 1, Math.floor(y))]
    const [fx, fy] = [x - px, y - py]
    const at = py * RESOLUTION + px
    return (field[at] * (1 - fx) + field[at + 1] * fx) * (1 - fy) + (field[at + RESOLUTION] * (1 - fx) + field[at + RESOLUTION + 1] * fx) * fy
  }

  for (let row = 0; row < IMAGE_SIZE; row++) {
    for (let column = 0; column < IMAGE_SIZE; column++) {
      const x = (column / IMAGE_SIZE) * last
      const y = (1 - (row + 1) / IMAGE_SIZE) * last
      const height = sample(x, y)
      const color = SHORES.find(([above]) => height >= above)![1]
      const slope = height > 0 ? sample(Math.min(last, x + 1), Math.max(0, y - 1)) - height : 0
      const light = Math.min(1.3, Math.max(0.55, 1 - slope * 0.07))
      const at = (row * IMAGE_SIZE + column) * 4
      for (let i = 0; i < 3; i++) image.data[at + i] = color[i] * light
      image.data[at + 3] = 255
    }
  }

  context.putImageData(image, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return new Uint8Array(await blob!.arrayBuffer())
}
