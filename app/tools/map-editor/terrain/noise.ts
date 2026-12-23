/** Smooth noise that comes out the same for the same seed. */
export class Noise {
  private readonly order = new Uint8Array(512)

  constructor(seed: number) {
    const random = randomFrom(seed)
    const values = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const k = Math.floor(random() * (i + 1))
      ;[values[i], values[k]] = [values[k], values[i]]
    }
    for (let i = 0; i < 512; i++) this.order[i] = values[i & 255]
  }

  /** About -1 to 1. */
  at(x: number, y: number) {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const { order } = this
    const xi = x0 & 255
    const yi = y0 & 255
    const a = order[xi] + yi
    const b = order[xi + 1] + yi
    const n00 = slope(order[a], fx, fy)
    const n10 = slope(order[b], fx - 1, fy)
    const n01 = slope(order[a + 1], fx, fy - 1)
    const n11 = slope(order[b + 1], fx - 1, fy - 1)
    const top = n00 + (n10 - n00) * u
    return (top + (n01 + (n11 - n01) * u - top) * v) * 1.5
  }

  /** Noise on top of finer noise. */
  layers(x: number, y: number, count: number) {
    let sum = 0
    let size = 1
    let total = 0
    for (let i = 0; i < count; i++) {
      sum += this.at(x, y) * size
      total += size
      size *= 0.5
      x = x * 2.03 + 17.3
      y = y * 2.03 - 9.1
    }
    return sum / total
  }

  /** Sharp lines, like the tops of mountains. 0 to 1. */
  ridges(x: number, y: number, count: number) {
    let sum = 0
    let size = 1
    let total = 0
    let weight = 1
    for (let i = 0; i < count; i++) {
      const ridge = 1 - Math.min(1, Math.abs(this.at(x, y)) * 1.4)
      const value = ridge * ridge * weight
      weight = Math.min(1, value * 1.6)
      sum += value * size
      total += size
      size *= 0.5
      x = x * 2.07 + 31.7
      y = y * 2.07 + 11.9
    }
    return sum / total
  }
}

function slope(hash: number, x: number, y: number) {
  switch (hash & 7) {
    case 0: return x + y
    case 1: return x - y
    case 2: return -x + y
    case 3: return -x - y
    case 4: return x * 1.41
    case 5: return -x * 1.41
    case 6: return y * 1.41
    default: return -y * 1.41
  }
}

/** Random numbers from 0 to 1 that come out the same for the same seed. */
export function randomFrom(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
