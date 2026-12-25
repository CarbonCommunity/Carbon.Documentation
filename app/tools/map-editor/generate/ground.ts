import type { PlacedChange, PrefabStamp, SpotFilter, StampPicture } from '../../rust-files/world-rules'
import { type Grids, heightOf, shortOf } from '../model/grids'
import { S, T } from '../model/layers'
import { smooth } from '../terrain/noise'

const FLOOR_BITS = T.Ocean | T.Oceanside
/** What the game's own cliff rules leave alone. */
const UNCUT = T.Mountain | T.Monument

/** Rows of cells between two breaks. */
const ROWS = 8

export const between = (from: number, to: number, value: number) => (from === to ? (value >= from ? 1 : 0) : Math.min(1, Math.max(0, (value - from) / (to - from))))

/** The land while a world is being put on it: read and changed in metres, the way the game's own placing rules do. */
/** How far from its middle a prefab really changes the height of the land. */
export function digsAsFarAs({ height, blend, extents, offset, size, radius, fade }: PrefabStamp) {
  const away = Math.hypot(offset[0], offset[2])
  if (!height) return 0
  if (!blend) return away + (radius || extents[0]) - fade * 0.4
  const strength = new VectorReader(blend)
  let most = 0
  for (let v = 0.01; v < 1; v += 0.02) {
    for (let u = 0.01; u < 1; u += 0.02) {
      if (strength.at(u, v, 3) > 0.15) most = Math.max(most, Math.hypot(u * size[0] - extents[0], v * size[2] - extents[2]))
    }
  }
  return away + most
}

export class Ground {
  /** Where nothing else fits any more. */
  readonly blocked: Uint8Array
  readonly res: number
  readonly cell: number
  private readonly heights: Int16Array
  private readonly heightRes: number
  private readonly topology: Int32Array
  private readonly splat: Uint8Array
  private readonly cells: number
  /** The strongest biome of each cell, as a bit. Only worked out for who asks. */
  private known: Uint8Array | null = null

  constructor(
    readonly grids: Grids,
    readonly size: number
  ) {
    this.res = grids.splat.res
    this.cells = this.res * this.res
    this.cell = size / this.res
    this.heights = grids.height.data as Int16Array
    this.heightRes = grids.height.res
    this.topology = grids.topology.data as Int32Array
    this.splat = grids.splat.data as Uint8Array
    this.blocked = new Uint8Array(this.cells)
  }

  private get biomes() {
    if (this.known) return this.known
    const { data, channels } = this.grids.biome
    this.known = new Uint8Array(this.cells)
    for (let i = 0; i < this.cells; i++) {
      let most = 0
      for (let c = 1; c < channels; c++) if (data[c * this.cells + i] > data[most * this.cells + i]) most = c
      this.known[i] = 1 << most
    }
    return this.known
  }

  // The roads of the editor change land through the same names a map has.
  touch() {}
  touched() {}

  heightAt(x: number, z: number) {
    const { heights, heightRes: res } = this
    const fx = Math.min(res - 1.001, Math.max(0, (x / this.size + 0.5) * (res - 1)))
    const fz = Math.min(res - 1.001, Math.max(0, (z / this.size + 0.5) * (res - 1)))
    const cx = Math.floor(fx)
    const cz = Math.floor(fz)
    const i = cz * res + cx
    const tx = fx - cx
    const tz = fz - cz
    const low = heights[i] + (heights[i + 1] - heights[i]) * tx
    const high = heights[i + res] + (heights[i + res + 1] - heights[i + res]) * tx
    return heightOf(low + (high - low) * tz)
  }

  normalAt(x: number, z: number): [number, number, number] {
    const d = this.size / (this.heightRes - 1)
    const dx = (this.heightAt(x + d, z) - this.heightAt(x - d, z)) / (2 * d)
    const dz = (this.heightAt(x, z + d) - this.heightAt(x, z - d)) / (2 * d)
    const long = Math.hypot(dx, 1, dz)
    return [-dx / long, 1 / long, -dz / long]
  }

  slopeAt(x: number, z: number) {
    return (Math.acos(this.normalAt(x, z)[1]) * 180) / Math.PI
  }

  /** The cell a place is in, or -1 outside of the map. */
  indexAt(x: number, z: number) {
    const cx = Math.floor((x / this.size + 0.5) * this.res)
    const cz = Math.floor((z / this.size + 0.5) * this.res)
    return cx < 0 || cz < 0 || cx >= this.res || cz >= this.res ? -1 : cz * this.res + cx
  }

  middleOf(index: number): [x: number, z: number] {
    return [((index % this.res) + 0.5) * this.cell - this.size / 2, (Math.floor(index / this.res) + 0.5) * this.cell - this.size / 2]
  }

  topologyAt(x: number, z: number) {
    const i = this.indexAt(x, z)
    return i < 0 ? T.Ocean | T.Offshore : this.topology[i]
  }

  /** All topologies within some metres. */
  topologiesNear(x: number, z: number, radius: number) {
    const { res, cell, topology } = this
    let bits = this.topologyAt(x, z)
    // Nothing that matters here is narrower than six metres, so big circles don't need every cell.
    const step = radius > 12 ? Math.max(1, Math.floor(6 / cell)) : 1
    const at = (v: number) => Math.floor((v + this.size / 2) / cell)
    const [mx, mz] = [(x + this.size / 2) / cell - 0.5, (z + this.size / 2) / cell - 0.5]
    const reach = (radius / cell) ** 2
    const [x1, z1] = [Math.min(res - 1, at(x + radius)), Math.min(res - 1, at(z + radius))]
    for (let cz = Math.max(0, at(z - radius)); cz <= z1; cz += step) {
      for (let cx = Math.max(0, at(x - radius)); cx <= x1; cx += step) {
        if ((cx - mx) ** 2 + (cz - mz) ** 2 <= reach) bits |= topology[cz * res + cx]
      }
    }
    return bits
  }

  /** The same as `eachCell`, a few rows at a time. */
  private *eachRows(x: number, z: number, radius: number, run: (index: number, far: number) => void) {
    const from = Math.max(0, Math.floor((z - radius + this.size / 2) / this.cell))
    const to = Math.min(this.res - 1, Math.floor((z + radius + this.size / 2) / this.cell))
    for (let row = from; row <= to; row += ROWS) {
      this.eachCell(x, z, radius, run, row, Math.min(to, row + ROWS - 1))
      yield
    }
  }

  eachCell(x: number, z: number, radius: number, run: (index: number, far: number) => void, from = 0, to = this.res - 1) {
    const { res, cell, size } = this
    const at = (v: number) => Math.floor((v + size / 2) / cell)
    const [x0, x1, z0, z1] = [at(x - radius), at(x + radius), at(z - radius), at(z + radius)]
    for (let cz = Math.max(from, z0); cz <= Math.min(to, z1); cz++) {
      const dz = (cz + 0.5) * cell - size / 2 - z
      for (let cx = Math.max(0, x0); cx <= Math.min(res - 1, x1); cx++) {
        const dx = (cx + 0.5) * cell - size / 2 - x
        const far = Math.sqrt(dx * dx + dz * dz)
        if (far <= radius) run(cz * res + cx, far)
      }
    }
  }

  /** How well a cell suits a filter: 0 not at all, 1 fully. */
  suitsCell(i: number, filter: SpotFilter, checksBlocked = true) {
    if (checksBlocked && this.blocked[i]) return 0
    const bits = this.topology[i]
    if ((filter.any !== -1 && !(bits & filter.any)) || bits & filter.not || (bits & filter.all) !== filter.all) return 0
    return this.suitsGround(i, filter)
  }

  private suitsGround(i: number, { biome, splat }: SpotFilter) {
    if (biome !== -1 && !(this.biomes[i] & biome)) return 0
    if (splat === -1) return 1
    let sum = 0
    for (let c = 0; c < 8; c++) if (splat & (1 << c)) sum += this.splat[c * this.cells + i]
    return Math.min(1, sum / 255)
  }

  suits(x: number, z: number, filter: SpotFilter, checksBlocked = true, radius = 0) {
    const i = this.indexAt(x, z)
    if (i < 0) return filter.any === -1 && !filter.all && !(filter.not & (T.Ocean | T.Offshore)) ? 1 : 0
    if (radius <= this.cell) return this.suitsCell(i, filter, checksBlocked)
    if (checksBlocked && this.blocked[i]) return 0
    const bits = this.topologiesNear(x, z, radius)
    if ((filter.any !== -1 && !(bits & filter.any)) || bits & filter.not || (bits & filter.all) !== filter.all) return 0
    return this.suitsGround(i, filter)
  }

  block(x: number, z: number, radius: number) {
    this.eachCell(x, z, Math.max(radius, this.cell * 0.71), (i) => (this.blocked[i] = 1))
  }

  /** What comes with a prefab: ground, topologies and heights around it. */
  apply({ kind, opacity, value }: PlacedChange, x: number, y: number, z: number, radius: number, fade: number) {
    // Even something smaller than a cell marks the one it stands in.
    const reach = Math.max(radius, this.cell * 0.71)
    if (kind === 'topology') this.eachCell(x, z, reach, (i) => (this.topology[i] |= value))
    else if (kind === 'blocked') this.block(x, z, radius)
    else if (kind === 'heightSet' || kind === 'heightAdd') this.bend(x, z, radius, (now, far) => {
      const amount = between(radius, radius - fade, far) * opacity
      if (kind === 'heightAdd') return now + value * amount
      const next = now + (y - now) * amount
      return value === 1 ? Math.max(now, next) : value === 2 ? Math.min(now, next) : next
    })
    else {
      const layer = 31 - Math.clz32(value & -value)
      if (layer < 0 || (kind === 'splatRemove' && this.topologyAt(x, z) & T.Mountain)) return
      this.eachCell(x, z, radius, (i, far) => {
        const amount = between(radius, radius - fade, far) * opacity
        if (kind === 'splatSet') this.cover(i, layer, amount)
        else this.uncover(i, layer, amount)
      })
    }
  }

  /** Changes heights in a circle. Rivers keep their beds. */
  private bend(x: number, z: number, radius: number, next: (now: number, far: number) => number) {
    const { heightRes: res, size, heights } = this
    const spacing = size / (res - 1)
    const [x0, x1, z0, z1] = [x - radius, x + radius, z - radius, z + radius].map((v, i) => (i % 2 ? Math.floor : Math.ceil)((v + size / 2) / spacing))
    for (let cz = Math.max(0, z0); cz <= Math.min(res - 1, z1); cz++) {
      for (let cx = Math.max(0, x0); cx <= Math.min(res - 1, x1); cx++) {
        const px = cx * spacing - size / 2
        const pz = cz * spacing - size / 2
        const far = Math.hypot(px - x, pz - z)
        if (far > radius || this.topologyAt(px, pz) & (T.River | T.Road | T.Rail)) continue
        heights[cz * res + cx] = shortOf(next(heightOf(heights[cz * res + cx]), far))
      }
    }
  }

  cover(i: number, layer: number, amount: number) {
    if (amount <= 0) return
    let sum = 0
    for (let c = 0; c < 8; c++) if (c !== layer) sum += this.splat[c * this.cells + i] = Math.floor(this.splat[c * this.cells + i] * (1 - amount))
    this.splat[layer * this.cells + i] = 255 - sum
  }

  private uncover(i: number, layer: number, amount: number) {
    const { splat, cells } = this
    const now = splat[layer * cells + i]
    const rest = 255 - now
    // With nothing else there it has to stay.
    if (!now || rest <= 0 || amount <= 0) return
    const left = Math.round(now * (1 - amount))
    let sum = left
    let most = -1
    for (let c = 0; c < 8; c++) {
      if (c === layer) continue
      sum += splat[c * cells + i] = Math.floor((splat[c * cells + i] * (255 - left)) / rest)
      if (most < 0 || splat[c * cells + i] > splat[most * cells + i]) most = c
    }
    splat[layer * cells + i] = left
    splat[most * cells + i] += 255 - sum
  }

  /** Marks what is steep or rocky the way the game does before it places cliffs. */
  markCliffs() {
    for (let i = 0; i < this.cells; i++) {
      this.markCliff(i)
    }
    const { res, topology } = this
    const reach = Math.max(1, Math.round(5 / this.cell))
    for (let i = 0; i < this.cells; i++) {
      if (!(topology[i] & T.Cliff)) continue
      const x = i % res
      const z = Math.floor(i / res)
      for (const [dx, dz] of [[-reach, 0], [reach, 0], [0, -reach], [0, reach]]) {
        const [nx, nz] = [x + dx, z + dz]
        if (nx >= 0 && nz >= 0 && nx < res && nz < res && !(topology[nz * res + nx] & T.Cliff)) topology[nz * res + nx] |= T.Cliffside
      }
    }
  }

  private markCliff(i: number) {
    if (this.topology[i] & UNCUT) return
    const isRock = this.splat[S.Rock * this.cells + i] > 102
    if (isRock || this.slopeAt(...this.middleOf(i)) > 30) this.topology[i] |= T.Cliff
    else this.topology[i] &= ~T.Cliff
  }

  /** Puts a monument's own land under it, blended into what is there. */
  stamp(stamp: PrefabStamp, x: number, y: number, z: number, turn: number) {
    for (const _ of this.stamping(stamp, x, y, z, turn));
  }

  /** The same with breaks, for while someone is watching. */
  *stamping(stamp: PrefabStamp, x: number, y: number, z: number, turn: number) {
    const { size, extents, offset, fade } = stamp
    const radius = stamp.radius || extents[0]
    const angle = (turn * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const middle = [x + cos * offset[0] + sin * offset[2], z - sin * offset[0] + cos * offset[2]]
    const { height, blend, splat0, splat1, alpha, biome, topology } = stamp
    if (height) {
      const { heightRes: res, heights } = this
      const spacing = this.size / (res - 1)
      const reach = blend ? Math.hypot(extents[0], extents[2]) : radius
      const at = (v: number) => (v + this.size / 2) / spacing
      const half = new HalfReader(height)
      const strength = blend && new VectorReader(blend)
      const base = y + offset[1]
      for (let cz = Math.max(0, Math.ceil(at(middle[1] - reach))); cz <= Math.min(res - 1, at(middle[1] + reach)); cz++) {
        for (let cx = Math.max(0, Math.ceil(at(middle[0] - reach))); cx <= Math.min(res - 1, at(middle[0] + reach)); cx++) {
          const dx = cx * spacing - this.size / 2 - middle[0]
          const dz = cz * spacing - this.size / 2 - middle[1]
          const lx = cos * dx - sin * dz
          const lz = sin * dx + cos * dz
          const u = (lx + extents[0]) / size[0]
          const v = (lz + extents[2]) / size[2]
          let amount = strength ? (u < 0 || v < 0 || u > 1 || v > 1 ? 0 : strength.at(u, v, 3)) : between(radius, radius - fade, Math.hypot(lx, lz))
          if (amount <= 0) continue
          const edge = Math.min(cx, cz, res - 1 - cx, res - 1 - cz)
          if (edge < 10) amount *= smooth(0, 10, edge)
          const i = cz * res + cx
          const now = heightOf(heights[i])
          heights[i] = shortOf(now + (base + half.at(u, v) * size[1] - now) * (amount * amount * (3 - 2 * amount)))
        }
        if (cz % ROWS === 0) yield
      }
    }
    const splats = splat0 && splat1 && stamp.splatMask & 255 ? [new VectorReader(splat0), new VectorReader(splat1)] : null
    const holes = alpha && new VectorReader(alpha)
    const biomes = biome && stamp.biomeMask & 31 ? new VectorReader(biome) : null
    const { cells, splat, res: side, cell } = this
    const values = new Float64Array(8)
    const parts = new Float64Array(5)
    const { data: biomeData } = this.grids.biome
    // This runs for hundreds of thousands of cells, and again whenever a monument that is held moves. So it makes no objects.
    if (splats || holes || biomes) yield* this.eachRows(middle[0], middle[1], Math.hypot(extents[0], extents[2], radius), (i, far) => {
      if (far > radius) return
      const px = ((i % side) + 0.5) * cell - this.size / 2
      const pz = (Math.floor(i / side) + 0.5) * cell - this.size / 2
      const dx = px - middle[0]
      const dz = pz - middle[1]
      const u = (cos * dx - sin * dz + extents[0]) / size[0]
      const v = (sin * dx + cos * dz + extents[2]) / size[2]
      const amount = between(radius, radius - fade, far)
      if (splats) {
        if (stamp.cliffSplat && !(this.topology[i] & UNCUT)) {
          const slope = this.slopeAt(px, pz)
          if (slope > 30) this.cover(i, S.Rock, between(30, 50, slope))
        }
        if (amount > 0) {
          const isWet = this.topology[i] & FLOOR_BITS
          let sum = 0
          for (let c = 0; c < 8; c++) {
            values[c] = !(stamp.splatMask & (1 << c)) || (isWet && (c === S.Grass || c === S.Forest)) ? 0 : splats[c >> 2].at(u, v, c & 3)
            sum += values[c]
          }
          sum = Math.min(1, sum)
          if (sum > 0) {
            let total = 0
            let most = 0
            for (let c = 0; c < 8; c++) {
              const o = c * cells + i
              total += splat[o] = Math.min(255, Math.floor(splat[o] * (1 - amount * sum) + values[c] * amount * 255))
              if (splat[o] > splat[most * cells + i]) most = c
            }
            splat[most * cells + i] = Math.min(255, Math.max(0, splat[most * cells + i] + 255 - total))
          }
        }
      }
      if (holes && amount > 0) {
        const { data } = this.grids.alpha
        data[i] = Math.round(data[i] + (holes.at(u, v, 3) * 255 - data[i]) * amount)
      }
      if (biomes && amount > 0) {
        parts[4] = 1
        for (let c = 0; c < 4; c++) parts[4] -= parts[c] = biomes.at(u, v, c)
        if (parts[4] < 0) parts[4] = 0
        let total = 0
        let most = 0
        for (let c = 0; c < 5; c++) {
          const o = c * cells + i
          total += biomeData[o] = Math.floor(biomeData[o] * (1 - amount) + (stamp.biomeMask & (1 << c) ? parts[c] : 0) * amount * 255)
          if (biomeData[o] > biomeData[most * cells + i]) most = c
        }
        biomeData[most * cells + i] += 255 - total
        if (this.known) this.known[i] = 1 << most
      }
    })
    if (!topology) return
    const bits = new VectorReader(topology)
    yield* this.eachRows(middle[0], middle[1], radius * Math.SQRT2, (i) => {
      const dx = ((i % side) + 0.5) * cell - this.size / 2 - middle[0]
      const dz = (Math.floor(i / side) + 0.5) * cell - this.size / 2 - middle[1]
      const lx = cos * dx - sin * dz
      const lz = sin * dx + cos * dz
      if (Math.abs(lx) > extents[0] || Math.abs(lz) > extents[2]) return
      const own = bits.bitsAt((lx + extents[0]) / size[0], (lz + extents[2]) / size[2]) & stamp.topologyMask
      if (own && stamp.removesTopology) this.topology[i] &= ~stamp.topologyMask
      if (stamp.cliffTopology) this.markCliff(i)
      // What a place is made for wins over the forest that was there.
      if (own & (T.Monument | T.Road | T.Building | T.Lake | T.River)) this.topology[i] &= ~(T.Forest | T.Forestside | T.Field)
      this.topology[i] |= own
    })
  }
}

/** Pictures are read a cell in from the edge, the same as in the game. */
class PictureReader {
  protected i = 0
  protected right = 0
  protected up = 0
  protected tx = 0
  protected tz = 0

  constructor(protected readonly picture: StampPicture) {}

  protected aim(u: number, v: number) {
    const { width, height } = this.picture
    const fx = u * (width - 1)
    const fz = v * (height - 1)
    const x = Math.min(width - 2, Math.max(1, Math.trunc(fx)))
    const z = Math.min(height - 2, Math.max(1, Math.trunc(fz)))
    this.i = (z * width + x) * 4
    this.right = x < width - 2 ? 4 : 0
    this.up = z < height - 2 ? width * 4 : 0
    this.tx = Math.min(1, Math.max(0, fx - x))
    this.tz = Math.min(1, Math.max(0, fz - z))
  }

  /** Between the values of four pixels. */
  protected mix(a: number, b: number, c: number, d: number) {
    const low = a + (b - a) * this.tx
    const high = c + (d - c) * this.tx
    return low + (high - low) * this.tz
  }
}

export class VectorReader extends PictureReader {
  at(u: number, v: number, channel: number) {
    const { pixels } = this.picture
    this.aim(u, v)
    const i = this.i + channel
    const { right, up } = this
    return this.mix(pixels[i], pixels[i + right], pixels[i + up], pixels[i + up + right]) / 255
  }

  bitsAt(u: number, v: number) {
    const { width, height, pixels } = this.picture
    const x = Math.min(width - 2, Math.max(1, Math.round(u * (width - 1))))
    const z = Math.min(height - 2, Math.max(1, Math.round(v * (height - 1))))
    const i = (z * width + x) * 4
    return pixels[i] | (pixels[i + 1] << 8) | (pixels[i + 2] << 16) | (pixels[i + 3] << 24)
  }
}

/** Heights are 16 bits in the red and the blue of a pixel. */
export class HalfReader extends PictureReader {
  at(u: number, v: number) {
    const { pixels } = this.picture
    this.aim(u, v)
    const { i, right, up } = this
    const at = (k: number) => ((pixels[k] | (pixels[k + 2] << 8)) << 16) >> 16
    return this.mix(at(i), at(i + right), at(i + up), at(i + up + right)) / 32766
  }
}
