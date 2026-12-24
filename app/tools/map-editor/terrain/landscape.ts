import { BIOME_COUNT, emptyGrids, type Grid, type Grids, heightOf, shortOf } from '../model/grids'
import { B, S, T } from '../model/layers'
import { Noise, smooth } from './noise'

export type LandShape = 'island' | 'islands' | 'halves' | 'bay' | 'volcano' | 'fjords' | 'flat' | 'ocean'

export interface LandOptions {
  size: number
  seed: number
  shape: LandShape
  /** 0 to 1: from soft hills to high mountains. */
  mountains: number
  /** 0 to 1: how much of the map is land. */
  land: number
  /** Biomes in bands from south to north, or the same one everywhere. */
  biome: 'bands' | number
}

/** What rules may write over. Roads, monuments, water and the like stay as they are. */
const MADE = T.Field | T.Cliff | T.Summit | T.Beachside | T.Beach | T.Forest | T.Forestside | T.Ocean | T.Oceanside | T.Offshore | T.Cliffside | T.Mountain | T.Hilltop | T.Mainland
const TIERS = T.Tier0 | T.Tier1 | T.Tier2
const FIXED_GROUND = T.Road | T.Rail | T.Monument | T.Building
const DEEP = -30

/** Makes the land of a new map. A picture of it does with far fewer cells. */
export function createLand(options: LandOptions, onProgress: (part: number) => void = () => {}, cells?: number): Grids {
  const { size, shape } = options
  const grids = cells ? emptyGrids(size, cells + 1, cells) : emptyGrids(size)
  const noise = new Noise(options.seed)
  buildHeights(grids.height, options, noise)
  onProgress(0.55)
  buildBiomes(grids.biome, options, noise)
  onProgress(0.65)
  // Everything counts as reachable by tiers and rules the first time.
  applyRules(grids, size, { ground: true, topology: true, tiers: shape !== 'ocean', seed: options.seed })
  onProgress(1)
  return grids
}

function buildHeights({ res, data }: Grid, options: LandOptions, noise: Noise) {
  if (options.shape === 'ocean') return void data.fill(shortOf(-60))
  const { coarse } = coarseOf(res)
  heightRows(shapeRows(options, res, noise, 0, coarse), options.size, res, noise, data as Int16Array, 0, res)
}

/** The big shapes come from a coarse grid and only the small ones from every cell, or it would take ages. */
export function coarseOf(res: number) {
  const step = res > 600 ? 4 : 1
  return { step, coarse: Math.ceil((res - 1) / step) + 3 }
}

export interface Shapes {
  base: Float32Array
  rough: Float32Array
}

// What ends in "Rows" only looks at its own rows, so several cores can each do some. What it gives starts at row z0.

export function shapeRows({ size, seed, shape, mountains, land }: LandOptions, res: number, noise: Noise, z0: number, z1: number): Shapes {
  const { step, coarse } = coarseOf(res)
  const base = new Float32Array((z1 - z0) * coarse)
  const rough = new Float32Array((z1 - z0) * coarse)
  const reach = 0.3 + land * 0.17
  // Which way a strait or a bay lies.
  const way = (seed * 2.399963) % (Math.PI * 2)
  const wayX = Math.cos(way)
  const wayZ = Math.sin(way)
  for (let z = z0; z < z1; z++) {
    for (let x = 0; x < coarse; x++) {
      const u = ((x - 1) * step) / (res - 1) - 0.5
      const v = ((z - 1) * step) / (res - 1) - 0.5
      const mx = u * size
      const mz = v * size
      const i = (z - z0) * coarse + x
      // Coasts have big bays on any size of map, and small ones on top.
      const wobble = noise.layers(u * 3.1 + 3.7, v * 3.1 - 8.2, 3) * 0.75 + noise.layers(mx / 420 + 3.7, mz / 420 - 8.2, 5) * 0.25
      // Land ends well before the edge of the map: the ship needs its way around.
      const edge = (u ** 4 + v ** 4) ** 0.25 * 0.45 + Math.hypot(u, v) * 0.55
      if (shape === 'flat') {
        base[i] = -45 + smooth(reach + 0.045, reach - 0.035, edge + wobble * 0.05) * 57
        rough[i] = 0
        continue
      }
      let inland = Math.min(reach - edge + wobble * 0.24, (0.47 - edge) * 1.6)
      if (shape === 'islands') inland = Math.min(reach + 0.05 - edge + wobble * 0.13, (0.47 - edge) * 1.6, noise.layers(mx / (380 + size * 0.09) + 40, mz / (380 + size * 0.09) + 40, 5) * 0.34 - 0.055 + land * 0.12)
      else if (shape === 'halves') {
        // A winding strait from coast to coast, with a few small islands in it.
        const across = u * wayX + v * wayZ + noise.layers(u * 2.6 + 61, v * 2.6 - 17, 4) * 0.19
        const islets = noise.layers(u * 11 + 8, v * 11 + 31, 3) * 0.2 - 0.075
        inland = Math.min(inland, Math.max(Math.abs(across) - 0.075 + land * 0.025, islets))
      } else if (shape === 'bay') {
        // Water bites a round piece out of one side.
        const far = reach * 0.74
        const torn = noise.layers(u * 5.3 - 21, v * 5.3 + 44, 4) * 0.17
        const bite = Math.hypot(u - wayX * far, v - wayZ * far) - 0.21 + land * 0.03 + torn
        const rock = 0.028 - Math.hypot(u - wayX * 0.26 + wayZ * 0.05, v - wayZ * 0.26 - wayX * 0.05) + torn * 0.5
        inland = Math.min(inland + 0.03, Math.max(bite, rock))
      } else if (shape === 'fjords') {
        // Long narrow arms of the sea, all of them towards the middle.
        const away = Math.hypot(u, v)
        const bend = noise.layers(u * 4 + 13, v * 4 - 4, 3) * 0.42
        const arms = Math.abs(noise.at((u / (away + 1e-6)) * 1.7 + bend + 19, (v / (away + 1e-6)) * 1.7 + bend - 27)) * away
        inland = Math.min(inland + 0.02, (arms - 0.006 - away * 0.05) * 3.2 + smooth(0.2, 0.09, away) * 0.5)
      }
      const coast = smooth(-0.075, 0.012, inland)
      const hills = noise.layers(mx / 520 - 11, mz / 520 + 23, 5) * 0.5 + 0.5
      const height = smooth(0.012, 0.16, inland)
      const peaks = noise.ridges(mx / 1300 + 5, mz / 1300 - 5, 5) * smooth(0.4, 0.62, noise.layers(mx / 1300 + 70, mz / 1300 + 9, 3) * 0.5 + 0.5)
      let cone = 0
      if (shape === 'volcano') {
        // One mountain that gets steeper towards its top, with a bowl in it.
        const away = Math.hypot(u - wayX * 0.03, v - wayZ * 0.03) * (1 + wobble * 0.16) + noise.ridges(u * 7 + 3, v * 7 + 8, 3) * 0.012
        const tall = (190 + mountains * 290) * Math.min(1, 0.25 + size / 5000)
        const up = Math.max(0, 1 - away / 0.27)
        const rim = 0.046
        cone = up ** 2.3 * tall
        if (away < rim) cone = (1 - rim / 0.27) ** 2.3 * tall - (1 - (away / rim) ** 2) ** 1.4 * tall * 0.36
      }
      base[i] = -55 + coast * 57.5 + height * (6 + hills * hills * (26 + mountains * 50)) + smooth(0.03, 0.17, inland) * peaks * mountains * (shape === 'volcano' ? 90 : 480) + cone * coast
      rough[i] = 0.25 + height * (0.6 + peaks * mountains * 9)
    }
  }
  return { base, rough }
}

export function heightRows({ base, rough }: Shapes, size: number, res: number, noise: Noise, out: Int16Array, z0: number, z1: number) {
  const { step, coarse } = coarseOf(res)
  const spacing = size / (res - 1)
  const last = coarse - 1
  const inside = (cell: number) => (cell < 0 ? 0 : cell > last ? last : cell)
  // Reads between the cells of the coarse grids without corners (Catmull-Rom). What a row needs of them is worked out once for all its cells.
  const lows = new Float64Array(coarse * 4)
  const details = new Float64Array(coarse * 4)
  for (let z = z0; z < z1; z++) {
    const fz = z / step + 1
    const cz = Math.floor(fz)
    for (let k = 0; k < 4; k++) {
      const wz = spline(fz - cz, k - 1)
      const row = inside(cz + k - 1) * coarse
      for (let c = 0; c < coarse; c++) {
        lows[k * coarse + c] = base[row + c] * wz
        details[k * coarse + c] = rough[row + c] * wz
      }
    }
    for (let x = 0; x < res; x++) {
      const fx = x / step + 1
      const cx = Math.floor(fx)
      const w0 = spline(fx - cx, -1)
      const w1 = spline(fx - cx, 0)
      const w2 = spline(fx - cx, 1)
      const w3 = spline(fx - cx, 2)
      const c0 = inside(cx - 1)
      const c1 = inside(cx)
      const c2 = inside(cx + 1)
      const c3 = inside(cx + 2)
      let low = 0
      let detail = 0
      // Added up one by one, from the left: any other order rounds differently, and a seed has to keep making the same map.
      for (let row = 0; row < lows.length; row += coarse) {
        low = low + lows[row + c0] * w0 + lows[row + c1] * w1 + lows[row + c2] * w2 + lows[row + c3] * w3
        detail = detail + details[row + c0] * w0 + details[row + c1] * w1 + details[row + c2] * w2 + details[row + c3] * w3
      }
      const small = detail > 0 ? (noise.at((x * spacing) / 21, (z * spacing) / 21) + noise.at((x * spacing) / 9 + 50, (z * spacing) / 9) * 0.45) * detail : 0
      out[(z - z0) * res + x] = shortOf(low + small)
    }
  }
}

function spline(t: number, i: number) {
  if (i === -1) return ((2 - t) * t - 1) * t * 0.5
  if (i === 0) return ((3 * t - 5) * t * t + 2) * 0.5
  if (i === 1) return ((4 - 3 * t) * t + 1) * t * 0.5
  return (t - 1) * t * t * 0.5
}

function buildBiomes({ res, data }: Grid, { size, biome }: LandOptions, noise: Noise) {
  const cells = res * res
  if (biome !== 'bands') return void (data as Uint8Array).fill(255, biome * cells, (biome + 1) * cells)
  biomeRows(size, res, noise, data as Uint8Array, 0, res)
}

/** Layers one after the other, each with only these rows. */
export function biomeRows(size: number, res: number, noise: Noise, out: Uint8Array, z0: number, z1: number) {
  const cells = (z1 - z0) * res
  const weights = [0, 0, 0, 0, 0]
  for (let z = z0; z < z1; z++) {
    for (let x = 0; x < res; x++) {
      const mx = (x / res) * size
      const mz = (z / res) * size
      const north = z / res + noise.layers(mx / 700 + 90, mz / 700, 4) * 0.09
      const west = x / res + noise.layers(mx / 600, mz / 600 + 120, 3) * 0.08
      const arctic = smooth(0.68, 0.73, north)
      const tundra = smooth(0.57, 0.62, north) * (1 - arctic)
      const south = 1 - smooth(0.33, 0.38, north)
      const jungle = south * (1 - smooth(0.4, 0.45, west))
      weights[B.Arid] = south - jungle
      weights[B.Jungle] = jungle
      weights[B.Tundra] = tundra
      weights[B.Arctic] = arctic
      weights[B.Temperate] = Math.max(0, 1 - south - tundra - arctic)
      put(out, (z - z0) * res + x, cells, weights)
    }
  }
}

function put(data: Uint8Array, i: number, cells: number, weights: number[]) {
  let total = 0
  let most = 0
  for (let c = 0; c < weights.length; c++) {
    total += weights[c]
    if (weights[c] > weights[most]) most = c
  }
  let sum = 0
  for (let c = 0; c < weights.length; c++) {
    const value = Math.round((weights[c] / total) * 255)
    data[c * cells + i] = value
    sum += value
  }
  data[most * cells + i] += 255 - sum
}

export interface Rules {
  ground: boolean
  topology: boolean
  tiers: boolean
  seed: number
}

/** Works out ground and topologies from the shape of the land and its biomes. */
export function applyRules(grids: Grids, size: number, rules: Rules) {
  const land = applyTopology(grids, size, rules)
  if (!rules.ground) return
  const { data, res } = grids.splat
  groundRows({ ...land, biome: grids.biome.data as Uint8Array, biomeRes: grids.biome.res }, size, res, new Noise(rules.seed + 77), data as Uint8Array, 0, res)
}

/** Everything but the ground. Gives what the ground is worked out from. */
export function applyTopology(grids: Grids, size: number, rules: Rules): Omit<GroundSource, 'biome' | 'biomeRes'> {
  const { res } = grids.splat
  const cells = res * res
  const noise = new Noise(rules.seed + 77)
  const cell = size / res
  const heights = new Float32Array(cells)
  const slopes = new Float32Array(cells)
  readLand(grids.height, res, size, heights, slopes)
  const topology = grids.topology.res === res ? (grids.topology.data as Int32Array) : null

  // The sea is what is under water and reaches the edge of the map.
  const sea = new Uint8Array(cells)
  flood(heights, res, sea)
  const toSea = distances(res, cell, (i) => sea[i] === 1)
  const toLand = distances(res, cell, (i) => sea[i] === 0)

  if (rules.topology && topology) {
    const main = mainland(sea, res)
    const forests = new Uint8Array(cells)
    const cliffs = new Uint8Array(cells)
    for (let i = 0; i < cells; i++) {
      if (sea[i] || heights[i] < 0.4) continue
      if (slopes[i] > 44) cliffs[i] = 1
      else if (slopes[i] < 34 && toSea[i] > 26 && heights[i] < 150) {
        const x = (i % res) * cell
        const z = Math.floor(i / res) * cell
        if (noise.layers(x / 210, z / 210, 4) > 0.06) forests[i] = 1
      }
    }
    const toForest = distances(res, cell, (i) => forests[i] === 1)
    const toCliff = distances(res, cell, (i) => cliffs[i] === 1)
    for (let i = 0; i < cells; i++) {
      let bits = topology[i] & ~MADE
      if (sea[i]) {
        bits |= T.Ocean
        if (heights[i] < DEEP || toLand[i] > 140) bits |= T.Offshore
      } else {
        const isBeach = toSea[i] < 22 && heights[i] < 4 && slopes[i] < 20
        if (isBeach) bits |= T.Beach
        else if (toSea[i] < 45 && heights[i] < 9) bits |= T.Beachside
        if (toSea[i] < 60) bits |= T.Oceanside
        if (cliffs[i]) bits |= T.Cliff
        else if (toCliff[i] < 9) bits |= T.Cliffside
        if (forests[i]) bits |= T.Forest
        else if (toForest[i] < 14) bits |= T.Forestside
        if (heights[i] > 110) bits |= T.Mountain
        if (heights[i] > 200) bits |= T.Summit
        else if (heights[i] > 38 && slopes[i] < 9) bits |= T.Hilltop
        if (!isBeach && !cliffs[i] && !forests[i]) bits |= T.Field
        if (main[i]) bits |= T.Mainland
      }
      topology[i] = bits
    }
  }
  if (rules.tiers && topology) {
    for (let i = 0; i < cells; i++) {
      const x = (i % res) * cell
      const z = Math.floor(i / res) * cell
      const north = z / size + noise.layers(x / 800 + 31, z / 800 + 7, 3) * 0.07
      topology[i] = (topology[i] & ~TIERS) | (north < 0.38 ? T.Tier0 : north < 0.64 ? T.Tier1 : T.Tier2)
    }
  }
  return { heights, slopes, toSea, topology }
}

/** All of it starts at the first row that is asked for. */
export interface GroundSource {
  heights: Float32Array
  slopes: Float32Array
  toSea: Float32Array
  /** Null when no ground has to stay as it is. */
  topology: Int32Array | null
  biome: Uint8Array
  biomeRes: number
}

export function groundRows({ heights, slopes, toSea, topology, biome, biomeRes }: GroundSource, size: number, res: number, noise: Noise, out: Uint8Array, z0: number, z1: number) {
  const cell = size / res
  const cells = (z1 - z0) * res
  const biomeCells = biome.length / BIOME_COUNT
  const biomeStart = Math.floor((z0 * biomeRes) / res)
  const weights = new Array<number>(8).fill(0)
  for (let z = z0; z < z1; z++) {
    const biomeRow = (Math.floor((z * biomeRes) / res) - biomeStart) * biomeRes
    for (let x = 0; x < res; x++) {
      const i = (z - z0) * res + x
      if (topology && topology[i] & FIXED_GROUND) continue
      const b = biomeRow + Math.floor((x * biomeRes) / res)
      const arid = biome[B.Arid * biomeCells + b] / 255
      const tundra = biome[B.Tundra * biomeCells + b] / 255
      const arctic = biome[B.Arctic * biomeCells + b] / 255
      const height = heights[i]
      const slope = slopes[i]
      const mx = x * cell
      const mz = z * cell
      const patch = noise.layers(mx / 46 + 9, mz / 46, 3) * 0.5 + 0.5
      weights.fill(0)
      if (height < -1) {
        weights[S.Sand] = smooth(-26, -4, height) + 0.15
        weights[S.Gravel] = 0.55 * (1 - smooth(-30, -8, height)) + patch * 0.2
        weights[S.Stones] = 0.2 * patch
      } else {
        const beach = (1 - smooth(2.4, 5.2, height + patch * 1.6)) * (1 - smooth(18, 42, toSea[i]))
        const rock = smooth(31, 43, slope + patch * 5)
        const loose = smooth(21, 31, slope + patch * 5) * (1 - rock)
        const open = Math.max(0, 1 - beach - rock - loose)
        const forest = open > 0 && arid < 1 ? smooth(0.0, 0.14, noise.layers(mx / 210, mz / 210, 4)) * open * (1 - arid) : 0
        const plain = open - forest
        weights[S.Rock] = rock
        weights[S.Stones] = loose * 0.45
        weights[S.Gravel] = loose * 0.2
        weights[S.Dirt] = loose * 0.35 + plain * (smooth(0.62, 0.8, patch) * 0.8 + tundra * 0.25)
        weights[S.Forest] = forest
        const green = plain * Math.max(0, 1 - smooth(0.62, 0.8, patch) * 0.8 - tundra * 0.25)
        weights[S.Grass] = green * (1 - arid * 0.45)
        weights[S.Sand] = beach + green * arid * 0.45
        // Snow lies on whatever is flat enough, and on high mountains everywhere.
        const snow = Math.min(1, arctic + smooth(170, 230, height)) * (1 - rock * 0.75) * (1 - beach * 0.6)
        for (let c = 0; c < 8; c++) weights[c] *= 1 - snow
        weights[S.Snow] += snow
      }
      put(out, i, cells, weights)
    }
  }
}

function readLand({ res: from, data }: Grid, res: number, size: number, heights: Float32Array, slopes: Float32Array) {
  const at = (cell: number) => Math.min(from - 1, Math.round(((cell + 0.5) / res) * (from - 1)))
  const spacing = size / (from - 1)
  for (let z = 0; z < res; z++) {
    const cz = Math.min(from - 2, Math.max(1, at(z)))
    for (let x = 0; x < res; x++) {
      const cx = Math.min(from - 2, Math.max(1, at(x)))
      const i = cz * from + cx
      const dx = (heightOf(data[i + 1]) - heightOf(data[i - 1])) / (2 * spacing)
      const dz = (heightOf(data[i + from]) - heightOf(data[i - from])) / (2 * spacing)
      heights[z * res + x] = heightOf(data[i])
      slopes[z * res + x] = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI
    }
  }
}

function flood(heights: Float32Array, res: number, out: Uint8Array) {
  const queue = new Int32Array(res * res)
  let end = 0
  const add = (i: number) => {
    if (out[i] || heights[i] >= 0) return
    out[i] = 1
    queue[end++] = i
  }
  for (let k = 0; k < res; k++) {
    add(k)
    add((res - 1) * res + k)
    add(k * res)
    add(k * res + res - 1)
  }
  for (let i = 0; i < end; i++) {
    const at = queue[i]
    const x = at % res
    if (x > 0) add(at - 1)
    if (x < res - 1) add(at + 1)
    if (at >= res) add(at - res)
    if (at < res * (res - 1)) add(at + res)
  }
}

/** The biggest piece of land. */
function mainland(sea: Uint8Array, res: number) {
  const piece = new Int32Array(res * res)
  const queue = new Int32Array(res * res)
  const sizes = [0]
  for (let start = 0; start < piece.length; start++) {
    if (sea[start] || piece[start]) continue
    const id = sizes.length
    let end = 1
    queue[0] = start
    piece[start] = id
    for (let i = 0; i < end; i++) {
      const at = queue[i]
      const x = at % res
      for (const next of [x > 0 ? at - 1 : -1, x < res - 1 ? at + 1 : -1, at - res, at + res]) {
        if (next < 0 || next >= piece.length || sea[next] || piece[next]) continue
        piece[next] = id
        queue[end++] = next
      }
    }
    sizes.push(end)
  }
  const biggest = sizes.indexOf(Math.max(...sizes))
  const out = new Uint8Array(piece.length)
  for (let i = 0; i < out.length; i++) out[i] = piece[i] === biggest && biggest > 0 ? 1 : 0
  return out
}

/** Metres from each cell to the nearest one of a kind, close enough to straight lines. */
export function distances(res: number, cell: number, is: (i: number) => boolean) {
  const out = new Float32Array(res * res)
  const side = cell
  const corner = cell * Math.SQRT2
  for (let i = 0; i < out.length; i++) out[i] = is(i) ? 0 : 1e9
  // Rounded like the grid rounds them, as the next cell goes on from what is in there.
  for (let z = 0, i = 0; z < res; z++) {
    for (let x = 0; x < res; x++, i++) {
      let near = out[i]
      if (x > 0 && out[i - 1] + side < near) near = Math.fround(out[i - 1] + side)
      if (z > 0) {
        if (out[i - res] + side < near) near = Math.fround(out[i - res] + side)
        if (x > 0 && out[i - res - 1] + corner < near) near = Math.fround(out[i - res - 1] + corner)
        if (x < res - 1 && out[i - res + 1] + corner < near) near = Math.fround(out[i - res + 1] + corner)
      }
      out[i] = near
    }
  }
  for (let z = res - 1, i = res * res - 1; z >= 0; z--) {
    for (let x = res - 1; x >= 0; x--, i--) {
      let near = out[i]
      if (x < res - 1 && out[i + 1] + side < near) near = Math.fround(out[i + 1] + side)
      if (z < res - 1) {
        if (out[i + res] + side < near) near = Math.fround(out[i + res] + side)
        if (x < res - 1 && out[i + res + 1] + corner < near) near = Math.fround(out[i + res + 1] + corner)
        if (x > 0 && out[i + res - 1] + corner < near) near = Math.fround(out[i + res - 1] + corner)
      }
      out[i] = near
    }
  }
  return out
}
