import { Noise, randomFrom, smooth } from './noise'
import { rain } from './rain'

/** Cells along each side of a stamp. */
export const STAMP = 512

/** How a stamp and the land that is there come together. */
export type StampMode = 'add' | 'highest' | 'lowest' | 'replace'

/** A shape of land to put on a map. Heights are parts of how high it is set, and may be below zero. */
export interface Stamp {
  id: string
  name: string
  res: number
  heights: Float32Array
  /** Goes up to the corners, like a picture. */
  isSquare: boolean
  /** The grounds of copied land, 8 layers one after the other. */
  ground?: Uint8Array
}

export type LandformId = 'mountain' | 'ridge' | 'hills' | 'volcano' | 'mesa' | 'dunes' | 'island' | 'crater' | 'canyon' | 'lake'

export interface Landform {
  id: LandformId
  name: string
  about: string
  /** What it starts out with, in metres. */
  radius: number
  height: number
  mode: StampMode
  /** Metres above the sea it stands on, instead of on the ground. */
  base?: number
}

export const LANDFORMS: Landform[] = [
  { id: 'mountain', name: 'Mountain', about: 'A peak with ridges and worn slopes.', radius: 260, height: 170, mode: 'add' },
  { id: 'ridge', name: 'Ridge', about: 'A long, narrow row of peaks.', radius: 320, height: 110, mode: 'add' },
  { id: 'hills', name: 'Hills', about: 'Soft, rolling ground.', radius: 260, height: 32, mode: 'add' },
  { id: 'volcano', name: 'Volcano', about: 'A cone with a crater on top.', radius: 300, height: 190, mode: 'add' },
  { id: 'mesa', name: 'Mesa', about: 'A flat table of rock with steep sides.', radius: 170, height: 55, mode: 'add' },
  { id: 'dunes', name: 'Dunes', about: 'Waves of sand, steep on one side.', radius: 220, height: 13, mode: 'add' },
  { id: 'island', name: 'Island', about: 'Stands on the sea, however deep it is there.', radius: 280, height: 60, mode: 'highest', base: -18 },
  { id: 'crater', name: 'Crater', about: 'A round hole with a rim around it.', radius: 110, height: 34, mode: 'add' },
  { id: 'canyon', name: 'Canyon', about: 'A winding cut with stepped walls.', radius: 320, height: 60, mode: 'add' },
  { id: 'lake', name: 'Lake', about: 'A bowl with a flat shore, filled with water if you like.', radius: 90, height: 12, mode: 'lowest' },
]

/** How high it is in the units rain is made for: cells. */
const TALL = 130

/** Works out one of them. The same seed gives the same shape. Rain runs over some, which takes a moment. */
export function makeLandform(id: LandformId, seed: number, res = STAMP): Stamp {
  const heights = new Float32Array(res * res)
  const noise = new Noise(seed)
  const shape = SHAPES[id](noise, randomFrom(seed + 5))
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const u = (x / (res - 1)) * 2 - 1
      const v = (z / (res - 1)) * 2 - 1
      const far = Math.hypot(u, v)
      if (far < 1) heights[z * res + x] = shape(u, v, far) * (1 - smooth(0.82, 1, far)) * TALL
    }
  }
  const drops = DROPS[id] ?? 0
  if (drops) wear(heights, res, Math.round(drops * (res / STAMP) ** 2), seed)
  let most = 0
  for (let i = 0; i < heights.length; i++) most = Math.max(most, Math.abs(heights[i]))
  for (let i = 0; i < heights.length; i++) heights[i] /= most || 1
  return { id, name: LANDFORMS.find((x) => x.id === id)!.name, res, heights, isSquare: false }
}

const DROPS: Partial<Record<LandformId, number>> = { mountain: 110_000, ridge: 90_000, volcano: 70_000, mesa: 26_000, island: 50_000, canyon: 26_000, crater: 14_000, hills: 20_000 }

function wear(heights: Float32Array, res: number, count: number, seed: number) {
  const rect = { x0: 0, z0: 0, x1: res - 1, z1: res - 1 }
  const weights = new Float32Array(res * res)
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) weights[z * res + x] = 1 - smooth(0.8, 0.98, Math.hypot((x / (res - 1)) * 2 - 1, (z / (res - 1)) * 2 - 1))
  const none = new Int32Array(0)
  rain({ heights, res }, { rect, width: res, weights, first: none, last: none }, count, 0.8, randomFrom(seed + 9))
}

type Shape = (u: number, v: number, far: number) => number

const SHAPES: Record<LandformId, (noise: Noise, random: () => number) => Shape> = {
  mountain: (noise) => (u, v, far) => {
    const bent = noise.layers(u * 1.8 + 5, v * 1.8, 3) * 0.28
    const cone = Math.max(0, 1 - far * (1 + bent))
    const ridges = noise.ridges(u * 1.5 + bent + 3, v * 1.5 - bent, 5)
    // Rounder towards the top, where a cone would end in a needle.
    const body = cone * cone * (2.1 - 1.1 * cone)
    return body * (0.7 + ridges * 0.5 * (1 - cone * 0.45)) + cone * noise.layers(u * 7, v * 7, 4) * 0.04
  },
  ridge: (noise) => (u, v) => {
    const line = noise.layers(u * 1.4 + 7, 3.3, 3) * 0.34
    const side = Math.abs(v - line) / (0.42 + noise.at(u * 2, 9) * 0.1)
    const cone = Math.max(0, 1 - side) * (1 - smooth(0.45, 0.95, Math.abs(u)))
    const peaks = 0.72 + noise.layers(u * 3.2 + 2, 1.7, 3) * 0.5
    return Math.pow(cone, 1.2) * peaks * (0.72 + noise.ridges(u * 2.4, v * 2.4, 5) * 0.5)
  },
  hills: (noise) => (u, v, far) => {
    const hills = noise.layers(u * 2.6 + 4, v * 2.6, 3) * 0.5 + 0.5
    return hills * hills * (3 - 2 * hills) * (1 - smooth(0.45, 1, far))
  },
  volcano: (noise) => (u, v, far) => {
    const bent = far * (1 + noise.layers(u * 2, v * 2, 3) * 0.16)
    const slope = Math.pow(Math.max(0, 1 - bent), 1.7)
    const rim = 0.15 + noise.layers(u * 5, v * 5, 2) * 0.015
    const mouth = smooth(rim, 0.03, bent)
    return slope * (0.9 + noise.ridges(u * 3, v * 3, 4) * 0.16) - mouth * 0.24
  },
  mesa: (noise) => (u, v, far) => {
    const angle = Math.atan2(v, u)
    const edge = 0.6 + noise.layers(Math.cos(angle) * 1.6 + 5, Math.sin(angle) * 1.6 + 2, 4) * 0.3
    const wall = smooth(edge + 0.05, edge - 0.03, far)
    const foot = smooth(edge + 0.34, edge, far)
    return wall * 0.72 + foot * foot * 0.26 + noise.layers(u * 4, v * 4, 3) * 0.035 * (wall + foot)
  },
  dunes: (noise) => (u, v, far) => {
    const at = u * 4.2 + noise.layers(u * 1.2 + 3, v * 1.6, 3) * 1.5
    const wave = at - Math.floor(at)
    // Up slowly with the wind, down steeply behind.
    const dune = wave < 0.74 ? smooth(0, 0.74, wave) : smooth(1, 0.74, wave)
    return dune * (0.5 + (noise.at(u * 1.7 + 8, v * 2.4) * 0.5 + 0.5) * 0.6) * (1 - smooth(0.5, 1, far))
  },
  island: (noise) => (u, v, far) => {
    const bent = far * (1 + noise.layers(u * 1.7 + 1, v * 1.7 + 6, 4) * 0.42)
    const land = smooth(0.95, 0.5, bent)
    const inner = smooth(0.62, 0.12, bent)
    return land * 0.37 + inner * (0.2 + noise.ridges(u * 1.9, v * 1.9, 4) * 0.55)
  },
  crater: (noise) => (u, v, far) => {
    const bent = far * (1 + noise.layers(u * 2.2, v * 2.2, 3) * 0.12)
    const rim = Math.exp(-(((bent - 0.6) / 0.13) ** 2)) * (0.5 + noise.at(u * 3 + 4, v * 3) * 0.12)
    const thrown = smooth(1, 0.6, bent) * (bent > 0.6 ? 0.22 : 0)
    return Math.max(rim, thrown) - smooth(0.62, 0.22, bent) * 0.95
  },
  canyon: (noise) => (u, v) => {
    const line = noise.layers(u * 1.3 + 2, 6.1, 3) * 0.55
    const side = Math.abs(v - line) + noise.layers(u * 5, v * 5, 3) * 0.05
    const depth = smooth(0.4, 0.07, side) * (1 - smooth(0.62, 0.98, Math.abs(u)))
    // Hard layers of rock stand out as steps.
    const steps = depth * 4
    const floor = Math.floor(steps)
    return -(depth * 0.35 + ((floor + smooth(0.45, 1, steps - floor)) / 4) * 0.65)
  },
  lake: (noise) => (u, v, far) => {
    const bent = far * (1 + noise.layers(u * 1.6 + 8, v * 1.6, 3) * 0.35)
    return -smooth(0.84, 0.3, bent) - smooth(0.95, 0.8, bent) * 0.06
  },
}

/** A small picture of a stamp, lit from the northwest. */
export function shade({ heights, res }: Pick<Stamp, 'heights' | 'res'>, size: number) {
  const out = new Uint8ClampedArray(size * size * 4)
  const at = (x: number, z: number) => heights[Math.min(res - 1, Math.max(0, z)) * res + Math.min(res - 1, Math.max(0, x))]
  const step = res / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.round((x + 0.5) * step)
      // North is up in the picture, and the last row in the grid.
      const cz = Math.round((size - y - 0.5) * step)
      const near = Math.max(1, Math.round(step))
      const dx = ((at(cx - near, cz) - at(cx + near, cz)) / near) * res * 0.16
      const dz = ((at(cx, cz - near) - at(cx, cz + near)) / near) * res * 0.16
      const light = (-dx * 0.6 + dz * 0.6 + 0.75) / Math.sqrt(dx * dx + dz * dz + 1)
      const height = at(cx, cz)
      const value = 30 + Math.max(0, light) * 150 + height * 42
      const i = (y * size + x) * 4
      out[i] = value * 0.98
      out[i + 1] = value
      out[i + 2] = value * (height < 0 ? 1.02 : 0.88)
      out[i + 3] = 255
    }
  }
  return new ImageData(out, size, size)
}
