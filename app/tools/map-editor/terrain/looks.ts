import type { MapDocument } from '../model/document'
import { B, S, T } from '../model/layers'
import type { Brush, FineLand, Limits } from './brush'
import { NOISE_TILE, noiseTile } from './noise-tile'
import { mixTo, paintPush, paintUnder } from './paint'
import { smooth } from './noise'

/** A kind of place: what its ground looks like, and what the game has to know of it. */
export interface Look {
  id: string
  name: string
  about: string
  color: string
  /** How much of each ground there is. `patch` goes from 0 to 1 and back over a few dozen metres, `fine` over a few. */
  ground: (out: Float32Array, patch: number, fine: number) => void
  biome?: number
  /** What the game calls it, and what it calls the strip around it. */
  is: number
  edge?: number
  /** Heights and slopes it is found at. */
  where: [minHeight: number, maxHeight: number, minSlope: number, maxSlope: number]
  /** Stays as it is on steep ground, else that turns to rock. */
  isRock?: boolean
}

/** What a place can be only one of. Roads, monuments, water and tiers aren't for a brush like this to take away. */
const KINDS = T.Field | T.Cliff | T.Summit | T.Beachside | T.Beach | T.Forest | T.Forestside | T.Cliffside | T.Swamp | T.Hilltop | T.Mountain
/** Ground that was made for something. */
const FIXED = T.Road | T.Rail | T.Monument | T.Building | T.River

export const LOOKS: Look[] = [
  { id: 'meadow', name: 'Meadow', where: [1, 500, 0, 28], color: '#8aa850', about: 'Grass with bare patches. Animals and hemp spawn here.', biome: B.Temperate, is: T.Field, ground: (out, patch, fine) => {
    out[S.Dirt] = smooth(0.62, 0.85, patch * 0.7 + fine * 0.3) * 0.7
    out[S.Grass] = 1 - out[S.Dirt]
  } },
  { id: 'forest', name: 'Forest floor', where: [2, 500, 0, 34], color: '#4d7a3a', about: 'Needles, earth and moss under trees. The game grows its trees here.', biome: B.Temperate, is: T.Forest, edge: T.Forestside, ground: (out, patch, fine) => {
    out[S.Grass] = smooth(0.55, 0.8, patch) * 0.6
    out[S.Dirt] = smooth(0.6, 0.85, fine) * 0.35
    out[S.Forest] = 1
  } },
  { id: 'beach', name: 'Beach', where: [-4, 5, 0, 25], color: '#dcc58c', about: 'Sand with some gravel. New players wake up here, and barrels wash up.', is: T.Beach | T.Oceanside, edge: T.Beachside | T.Oceanside, ground: (out, patch, fine) => {
    out[S.Sand] = 1
    out[S.Gravel] = smooth(0.62, 0.9, patch * 0.5 + fine * 0.5) * 0.5
    out[S.Stones] = smooth(0.75, 0.95, fine) * 0.3
  } },
  { id: 'cliff', name: 'Cliff', where: [-500, 500, 38, 90], color: '#8d8f94', about: 'Bare rock with loose stones. Nothing grows on it.', is: T.Cliff, edge: T.Cliffside, isRock: true, ground: (out, patch, fine) => {
    out[S.Rock] = 1
    out[S.Stones] = smooth(0.6, 0.85, fine) * 0.35
    out[S.Gravel] = smooth(0.65, 0.9, patch) * 0.3
  } },
  { id: 'mountain', name: 'Mountain', where: [60, 500, 12, 90], color: '#77787f', about: 'Rock, stones and earth, for high ground.', is: T.Mountain | T.Cliffside, isRock: true, ground: (out, patch, fine) => {
    out[S.Rock] = 0.35 + smooth(0.4, 0.7, patch)
    out[S.Stones] = 0.4 * (1 - patch) + smooth(0.5, 0.8, fine) * 0.4
    out[S.Dirt] = smooth(0.5, 0.2, patch) * 0.5
  } },
  { id: 'snow', name: 'Snowfield', where: [1, 500, 0, 36], color: '#e6edf2', about: 'Deep snow and the arctic climate.', biome: B.Arctic, is: T.Field, ground: (out, patch, fine) => {
    out[S.Snow] = 1
    out[S.Stones] = smooth(0.72, 0.95, patch * 0.6 + fine * 0.4) * 0.35
  } },
  { id: 'tundra', name: 'Tundra', where: [1, 500, 0, 30], color: '#a98a62', about: 'Thin grass on cold earth.', biome: B.Tundra, is: T.Field, ground: (out, patch, fine) => {
    out[S.Grass] = 0.3 + smooth(0.4, 0.7, patch) * 0.6
    out[S.Dirt] = 0.25 + smooth(0.65, 0.3, patch) * 0.6
    out[S.Gravel] = smooth(0.7, 0.9, fine) * 0.4
  } },
  { id: 'desert', name: 'Desert', where: [1, 500, 0, 32], color: '#e0ab5c', about: 'Dry sand and cracked earth in the heat.', biome: B.Arid, is: T.Field, ground: (out, patch, fine) => {
    out[S.Sand] = 0.4 + smooth(0.35, 0.7, patch) * 0.6
    out[S.Dirt] = smooth(0.6, 0.3, patch) * 0.7
    out[S.Gravel] = smooth(0.7, 0.9, fine) * 0.4
  } },
  { id: 'jungle', name: 'Jungle', where: [1, 500, 0, 36], color: '#2f8f5b', about: 'Dense, wet forest ground and the jungle’s climate.', biome: B.Jungle, is: T.Forest, edge: T.Forestside, ground: (out, patch, fine) => {
    out[S.Forest] = 0.8
    out[S.Grass] = smooth(0.4, 0.75, patch) * 0.7
    out[S.Dirt] = smooth(0.65, 0.9, fine) * 0.4
  } },
  { id: 'swamp', name: 'Swamp', where: [-1, 4, 0, 10], color: '#6b7f3a', about: 'Wet earth and rotting plants, for shallow water.', is: T.Swamp, ground: (out, patch, fine) => {
    out[S.Dirt] = 0.45 + smooth(0.4, 0.7, fine) * 0.4
    out[S.Forest] = 0.3 + smooth(0.45, 0.75, patch) * 0.5
    out[S.Grass] = smooth(0.7, 0.4, patch) * 0.3
  } },
]

export function limitsOfLook({ where: [minHeight, maxHeight, minSlope, maxSlope] }: Look): Limits {
  return { isOn: true, minHeight, maxHeight, minSlope, maxSlope, fade: 0.2 }
}

export interface LookParts {
  ground: boolean
  biome: boolean
  topology: boolean
}

const mine = new Float32Array(8)

/** Steps from one end of the noise to the other. */
const STEPS = 64
const tables = new Map<string, Float32Array>()

/** All that a kind of place can look like, worked out once: 8 parts of 255 for each pair of noises. */
function tableOf({ id, ground }: Look) {
  const known = tables.get(id)
  if (known) return known
  const table = new Float32Array(STEPS * STEPS * 8)
  for (let i = 0; i < STEPS * STEPS; i++) {
    const out = table.subarray(i * 8, i * 8 + 8)
    ground(out, ((i % STEPS) / (STEPS - 1)) * 1.5 - 0.25, (Math.floor(i / STEPS) / (STEPS - 1)) * 1.5 - 0.25)
    const sum = out.reduce((a, b) => a + b, 0)
    for (let c = 0; c < 8; c++) out[c] *= 255 / sum
  }
  tables.set(id, table)
  return table
}

/** Makes a place into something: its ground, its climate and what the game takes it for, all at once. */
export function lookDab(document: MapDocument, land: FineLand, look: Look, does: LookParts, brush: Brush, limits: Limits, x: number, z: number, seconds: number, strength: number) {
  const push = paintPush(seconds, strength)
  const { grids } = document
  const { size, heights, res: high } = land
  if (does.ground) {
    const noise = noiseTile()
    const mask = NOISE_TILE - 1
    const table = tableOf(look)
    const half = (STEPS - 1) / 2
    const hasTopology = grids.topology.res === grids.splat.res
    paintUnder(document, 'splat', land, brush, limits, x, z, ({ rect, width, weights, first, last }, { res, data }) => {
      const cells = res * res
      const ground = data as Uint8Array
      const kinds = grids.topology.data
      const scale = (high - 1) / res
      const run = ((high - 1) / size) * 0.5
      // The noise goes around once in 512 cells of a metre each, whatever the map's cells are.
      const metres = size / res
      for (let cz = rect.z0, row = 0; cz <= rect.z1; cz++, row++) {
        const hz = Math.min(high - 2, Math.max(1, Math.round((cz + 0.5) * scale)))
        for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
          const amount = weights[w] * push
          if (amount <= 0) continue
          const cx = rect.x0 + k
          const i = cz * res + cx
          if (hasTopology && kinds[i] & FIXED) continue
          const nx = (cx * metres) | 0
          const nz = (cz * metres) | 0
          const fine = noise[((nz * 5 + 131) & mask) * NOISE_TILE + ((nx * 5 + 71) & mask)]
          const wanted = (((fine + 1) * half + 0.5) | 0) * STEPS + (((noise[(nz & mask) * NOISE_TILE + (nx & mask)] + 1) * half + 0.5) | 0)
          let rock = 0
          if (!look.isRock) {
            const hx = Math.min(high - 2, Math.max(1, Math.round((cx + 0.5) * scale)))
            const h = hz * high + hx
            const dx = (heights[h + 1] - heights[h - 1]) * run
            const dz = (heights[h + high] - heights[h - high]) * run
            const steep = dx * dx + dz * dz
            // From about 33 to 42 degrees.
            if (steep > 0.25) rock = smooth(0.62, 0.92, Math.sqrt(steep) + fine * 0.12)
          }
          if (rock === 0) mixTo(ground, i, cells, 8, table, wanted * 8, amount)
          else {
            for (let c = 0; c < 8; c++) mine[c] = table[wanted * 8 + c] * (1 - rock)
            mine[S.Rock] += 255 * rock
            mixTo(ground, i, cells, 8, mine, 0, amount)
          }
        }
      }
    })
  }
  if (does.biome && look.biome !== undefined) {
    const { biome } = look
    // The climate ends softly, or the ground would change its color at a line.
    paintUnder(document, 'biome', land, { ...brush, hardness: Math.min(brush.hardness, 0.4), roughness: brush.roughness * 0.5 }, limits, x, z, ({ rect, width, weights, first, last }, { res, data, channels }) => {
      const cells = res * res
      const climate = data as Uint8Array
      mine.fill(0)
      mine[biome] = 255
      for (let cz = rect.z0, row = 0; cz <= rect.z1; cz++, row++) {
        for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
          const amount = weights[w] * push
          const i = cz * res + rect.x0 + k
          if (amount > 0 && climate[biome * cells + i] !== 255) mixTo(climate, i, cells, channels, mine, 0, amount)
        }
      }
    })
  }
  if (does.topology) {
    const { is, edge = 0 } = look
    paintUnder(document, 'topology', land, brush, limits, x, z, ({ rect, width, weights, first, last }, { res, data }) => {
      const scale = (high - 1) / res
      for (let cz = rect.z0, row = 0; cz <= rect.z1; cz++, row++) {
        const hz = Math.min(high - 1, Math.round((cz + 0.5) * scale)) * high
        for (let k = first[row], w = row * width + k; k <= last[row]; k++, w++) {
          if (weights[w] < 0.18) continue
          const i = cz * res + rect.x0 + k
          const bits = data[i]
          // The sea stays the sea. Only its shore is something else.
          if (bits & FIXED || heights[hz + Math.min(high - 1, Math.round((rect.x0 + k + 0.5) * scale))] < -0.4) continue
          if (weights[w] >= 0.5) data[i] = (bits & ~KINDS) | is
          // Next to it, unless the brush already made it the thing itself.
          else if (edge && (bits & is) !== is) data[i] = bits | edge
        }
      }
    })
  }
}
