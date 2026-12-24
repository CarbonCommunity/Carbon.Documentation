import type { GrowthRule } from '../../rust-files/spawn-rules'
import type { Placement } from '../../control-panel/map3d/render/prop-renderer'
import type { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import { Ground } from '../generate/ground'
import { ANCHORS, fit, type Stance, standing } from '../generate/spot'
import type { MapDocument } from '../model/document'
import type { GridName, Rect } from '../model/grids'
import { randomFrom } from '../terrain/noise'

/** Metres a side of the parts it grows in. The same as the cells the scene loads things in. */
const CELL = 96
/** How long it may grow in a frame (ms), and how long after a change of the land it starts again. */
const SHARE = 3
const PAUSE = 500

/** Metres a side of the largest map that gets more of everything, and how finely a map is looked over for what suits. */
const LARGE = 4000
const SAMPLES = 128

type Plants = Map<string, Placement[]>
type Emit = (path: string, placement: Placement) => void

/**
 * The trees, bushes, logs and driftwood a server puts on the map when it starts, by the game's own rules.
 * They aren't in the map, so nobody can select them, and where exactly each stands is up to the server.
 */
export class GrowthLayer {
  private rules: GrowthRule[] = []
  private readonly cells = new Map<number, Plants>()
  private readonly waiting = new Map<number, [x: number, z: number]>()
  private ground: Ground
  private changed = -Infinity
  private isShown = false

  constructor(
    private readonly document: MapDocument,
    private readonly field: TerrainField,
    private readonly cellOf: (x: number, z: number) => number,
    /** Something else grows there now. */
    private readonly onChange: (path: string, cell: number) => void,
    /** Adds what comes with something. */
    private readonly fill?: (path: string, placement: Placement, emit: Emit) => void
  ) {
    this.ground = new Ground(document.grids, document.size)
  }

  setRules(rules: GrowthRule[]) {
    this.rules = rules
    this.shares.clear()
    if (this.isShown) this.growAll()
  }

  show(isShown: boolean) {
    if (isShown === this.isShown) return
    this.isShown = isShown
    if (isShown) return this.growAll()
    this.waiting.clear()
    for (const [cell, plants] of this.cells) for (const path of plants.keys()) this.onChange(path, cell)
    this.cells.clear()
  }

  /** How much of the land suits each rule. */
  private readonly shares = new Map<GrowthRule, number>()

  /** How many there would be per square kilometre if all land suited them. */
  private densityOf(rule: GrowthRule) {
    const { size } = this.document
    const capped = rule.isCapped ? rule.density * Math.min(1, (LARGE / size) ** 2) : rule.density
    if (!rule.isFixed) return capped
    let share = this.shares.get(rule)
    if (share === undefined) {
      let sum = 0
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const suits = this.ground.suits((((i % SAMPLES) + 0.5) / SAMPLES - 0.5) * size, ((Math.floor(i / SAMPLES) + 0.5) / SAMPLES - 0.5) * size, rule.filter, false)
        if (suits >= rule.cutoff) sum += suits * suits
      }
      this.shares.set(rule, (share = sum / SAMPLES ** 2))
    }
    // With next to nothing found, trying everywhere for long wouldn't change much.
    return capped / Math.max(share, 0.002)
  }

  private growAll() {
    this.shares.clear()
    const { size } = this.document
    this.growIn(-size / 2, -size / 2, size / 2, size / 2)
  }

  private growIn(x0: number, z0: number, x1: number, z1: number) {
    for (let x = Math.floor(x0 / CELL) * CELL; x < x1; x += CELL) {
      for (let z = Math.floor(z0 / CELL) * CELL; z < z1; z += CELL) this.waiting.set(this.cellOf(x + CELL / 2, z + CELL / 2), [x, z])
    }
  }

  /** The land changed in some cells of a grid. */
  change(name: GridName, rect: Rect) {
    if (!this.isShown || !this.rules.length) return
    if (name !== 'height' && name !== 'splat' && name !== 'biome' && name !== 'topology') return
    // It keeps the biomes it worked out.
    if (name === 'biome') this.ground = new Ground(this.document.grids, this.document.size)
    const { size } = this.document
    const step = size / this.document.grids[name].res
    // Some look a little around themselves.
    this.growIn(rect.x0 * step - size / 2 - 4, rect.z0 * step - size / 2 - 4, (rect.x1 + 1) * step - size / 2 + 4, (rect.z1 + 1) * step - size / 2 + 4)
    this.changed = performance.now()
  }

  at(path: string, cell: number) {
    return this.cells.get(cell)?.get(path) ?? []
  }

  /** Grows a little more, from here outwards. */
  update(x: number, z: number) {
    const start = performance.now()
    if (!this.waiting.size || !this.rules.length || start - this.changed < PAUSE) return
    const near = ([cx, cz]: [number, number]) => (cx + CELL / 2 - x) ** 2 + (cz + CELL / 2 - z) ** 2
    const next = [...this.waiting].sort((a, b) => near(a[1]) - near(b[1]))
    for (const [cell, at] of next) {
      this.waiting.delete(cell)
      const old = this.cells.get(cell)
      const plants = this.grow(...at)
      this.cells.set(cell, plants)
      for (const path of new Set([...(old?.keys() ?? []), ...plants.keys()])) this.onChange(path, cell)
      if (performance.now() - start > SHARE) return
    }
  }

  private grow(x0: number, z0: number): Plants {
    const { ground, field } = this
    const out: Plants = new Map()
    const half = this.document.size / 2
    const emit: Emit = (path, placement) => {
      const list = out.get(path)
      if (list) list.push(placement)
      else out.set(path, [placement])
    }
    this.rules.forEach((rule, i) => {
      const { filter, prefabs, cluster } = rule
      // The same ones come up in the same place every time, whatever else changed.
      const random = randomFrom(((Math.round(x0 / CELL) + 512) * 1024 + Math.round(z0 / CELL) + 512) * 131 + i)
      const wanted = (this.densityOf(rule) * CELL * CELL) / 1e6 / ((cluster.min + cluster.max) / 2)
      const count = Math.floor(wanted) + (random() < wanted % 1 ? 1 : 0)
      for (let n = 0; n < count; n++) {
        const seed = random()
        const mx = x0 + random() * CELL
        const mz = z0 + random() * CELL
        const suits = Math.abs(mx) < half && Math.abs(mz) < half ? ground.suits(mx, mz, filter, false) : 0
        // The game keeps the square of how well a place suits, and draws places by that.
        if (suits <= 0 || suits < rule.cutoff || random() > suits * suits) continue
        const own = randomFrom(Math.floor(seed * 2 ** 31))
        const size = cluster.min + Math.floor(own() * (cluster.max - cluster.min + 1))
        for (let k = 0; k < size; k++) {
          const x = mx + (own() * 2 - 1) * cluster.spread
          const z = mz + (own() * 2 - 1) * cluster.spread
          const prefab = pick(prefabs, own())
          const stance = prefab.rotate || prefab.align ? undefined : standing(own() * 360)
          if (!ground.suits(x, z, filter, false, rule.radius)) continue
          const spot = fit(ground, prefab, x, z, { filter, anchorMode: ANCHORS.middle, filterMode: 0 }, own, { stance })
          if (!spot) continue
          const placement = { matrix: matrixOf(spot.position, spot.stance, spot.scale), biome: field.dominantBiome(x, z) }
          emit(prefab.path, placement)
          this.fill?.(prefab.path, placement, emit)
        }
      }
    })
    return out
  }
}

function pick(prefabs: GrowthRule['prefabs'], at: number) {
  let left = at * prefabs.reduce((sum, x) => sum + x.count, 0)
  return prefabs.find((x) => (left -= x.count) < 0) ?? prefabs[0]
}

const matrixOf = ([x, y, z]: readonly number[], { right, up, front }: Stance, [sx, sy, sz]: readonly number[]) =>
  new Float32Array([right[0] * sx, right[1] * sx, right[2] * sx, 0, up[0] * sy, up[1] * sy, up[2] * sy, 0, front[0] * sz, front[1] * sz, front[2] * sz, 0, x, y, z, 1])
