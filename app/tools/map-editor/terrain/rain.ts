import type { FineLand, Footprint } from './brush'

/** Steps a drop goes before it is gone. */
const LIFE = 48
/** Keeps a little of its direction, so rivers bend instead of following every bump. */
const INERTIA = 0.08
/** How much earth moving water can carry. */
const CARRIES = 5
const LEAST = 0.01
const TAKES = 0.35
const LEAVES = 0.3
const DRIES = 0.015
const FALLS = 0.6
/** Cells to each side a drop digs, so it makes valleys and not scratches. */
const DIG = 2

const spots: [dx: number, dz: number, share: number][] = []
for (let dz = -DIG; dz <= DIG; dz++) for (let dx = -DIG; dx <= DIG; dx++) {
  const share = Math.max(0, DIG + 0.5 - Math.hypot(dx, dz))
  if (share > 0) spots.push([dx, dz, share])
}
const total = spots.reduce((sum, x) => sum + x[2], 0)
const digX = Int32Array.from(spots, (x) => x[0])
const digZ = Int32Array.from(spots, (x) => x[1])
const digShare = Float32Array.from(spots, (x) => x[2] / total)

/**
 * Lets drops of rain fall under a brush. Each runs downhill, takes earth along where it is fast and leaves it where it
 * slows down, which makes gullies on slopes and fans of earth below them.
 */
export function rain({ heights, res }: Pick<FineLand, 'heights' | 'res'>, { rect, width, weights }: Footprint, count: number, strength: number, random: () => number) {
  const rows = rect.z1 - rect.z0 + 1
  // Around a cell there have to be others.
  const lowX = rect.x0 + DIG
  const lowZ = rect.z0 + DIG
  const highX = rect.x1 - 1 - DIG
  const highZ = rect.z1 - 1 - DIG
  const weightOf = (x: number, z: number) => weights[(z - rect.z0) * width + x - rect.x0]
  for (let n = 0; n < count; n++) {
    let x = rect.x0 + random() * (width - 1)
    let z = rect.z0 + random() * (rows - 1)
    let cx = Math.floor(x)
    let cz = Math.floor(z)
    if (cx < lowX || cz < lowZ || cx > highX || cz > highZ || random() > weightOf(cx, cz)) continue
    let dirX = 0
    let dirZ = 0
    let speed = 1
    let water = 1
    let carried = 0
    for (let step = 0; step < LIFE; step++) {
      const i = cz * res + cx
      const u = x - cx
      const v = z - cz
      const a = heights[i]
      const b = heights[i + 1]
      const c = heights[i + res]
      const d = heights[i + res + 1]
      const slopeX = (b - a) * (1 - v) + (d - c) * v
      const slopeZ = (c - a) * (1 - u) + (d - b) * u
      const height = a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v
      dirX = dirX * INERTIA - slopeX * (1 - INERTIA)
      dirZ = dirZ * INERTIA - slopeZ * (1 - INERTIA)
      const length = Math.sqrt(dirX * dirX + dirZ * dirZ)
      if (length < 1e-5) break
      dirX /= length
      dirZ /= length
      x += dirX
      z += dirZ
      const nextX = Math.floor(x)
      const nextZ = Math.floor(z)
      if (nextX < lowX || nextZ < lowZ || nextX > highX || nextZ > highZ) break
      const s = x - nextX
      const t = z - nextZ
      const j = nextZ * res + nextX
      const next = heights[j] * (1 - s) * (1 - t) + heights[j + 1] * s * (1 - t) + heights[j + res] * (1 - s) * t + heights[j + res + 1] * s * t
      const by = next - height
      const room = Math.max(-by, LEAST) * speed * water * CARRIES
      const weight = weightOf(cx, cz)
      if (weight === 0) break
      if (by > 0 || carried > room) {
        // Uphill it fills the hole it is in, else it leaves what is too much.
        const left = (by > 0 ? Math.min(by, carried) : (carried - room) * LEAVES) * weight
        carried -= left
        heights[i] += left * (1 - u) * (1 - v)
        heights[i + 1] += left * u * (1 - v)
        heights[i + res] += left * (1 - u) * v
        heights[i + res + 1] += left * u * v
      } else {
        const taken = Math.min((room - carried) * TAKES * strength, -by) * weight
        for (let k = 0; k < digShare.length; k++) heights[i + digZ[k] * res + digX[k]] -= taken * digShare[k]
        carried += taken
      }
      speed = Math.min(4, Math.sqrt(Math.max(0.01, speed * speed - by * FALLS)))
      water *= 1 - DRIES
      cx = nextX
      cz = nextZ
    }
  }
}
