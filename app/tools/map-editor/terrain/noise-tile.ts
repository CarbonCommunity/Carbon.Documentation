import { randomFrom } from './noise'

/** Cells along each side. It goes on without a seam in every direction. */
export const NOISE_TILE = 512

let tile: Float32Array | null = null

/** Noise worked out once and read many times: too slow to make for every cell of every dab. About -1 to 1. */
export function noiseTile() {
  return (tile ??= make())
}

function make() {
  const out = new Float32Array(NOISE_TILE * NOISE_TILE)
  const random = randomFrom(4711)
  let size = 1
  let total = 0
  for (let points = 8; points <= 256; points *= 2) {
    const slopes = Float32Array.from({ length: points * points * 2 }, () => 0)
    for (let i = 0; i < points * points; i++) {
      const angle = random() * Math.PI * 2
      slopes[i * 2] = Math.cos(angle)
      slopes[i * 2 + 1] = Math.sin(angle)
    }
    const scale = points / NOISE_TILE
    for (let z = 0; z < NOISE_TILE; z++) {
      const gz = Math.floor(z * scale)
      const fz = z * scale - gz
      const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10)
      const top = gz * points
      const bottom = ((gz + 1) % points) * points
      for (let x = 0; x < NOISE_TILE; x++) {
        const gx = Math.floor(x * scale)
        const fx = x * scale - gx
        const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
        const next = (gx + 1) % points
        const a = slopes[(top + gx) * 2] * fx + slopes[(top + gx) * 2 + 1] * fz
        const b = slopes[(top + next) * 2] * (fx - 1) + slopes[(top + next) * 2 + 1] * fz
        const c = slopes[(bottom + gx) * 2] * fx + slopes[(bottom + gx) * 2 + 1] * (fz - 1)
        const d = slopes[(bottom + next) * 2] * (fx - 1) + slopes[(bottom + next) * 2 + 1] * (fz - 1)
        const upper = a + (b - a) * u
        out[z * NOISE_TILE + x] += (upper + (c + (d - c) * u - upper) * v) * size
      }
    }
    total += size
    size *= 0.5
  }
  const scale = 2.6 / total
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * scale))
  return out
}
