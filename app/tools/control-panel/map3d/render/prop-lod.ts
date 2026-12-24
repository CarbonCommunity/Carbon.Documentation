import { HLOD_LEVEL, type RenderItem, type TemplateData } from '../../../rust-files/unity/scene-extract'

/**
 * Rust switches detail levels early (a tree is down to its coarsest mesh at 50 m) and hides the change
 * behind impostors and dithering, which the viewer doesn't have. So levels last this much longer here.
 */
const LOD_STRETCH = 1.6
/** Switch distances snap to these, so content with nearly the same ones shares merged meshes. */
const LOD_STEPS = [0, 14, 30, 60, 95, 130, 190, 300]
/** A monument is swapped for its one-mesh stand-in no closer than this. */
const HLOD_MIN = 300

/**
 * Content loads in these parts, each as the camera comes near enough for it to show: what is only drawn
 * close by, what is drawn at middle range, the coarsest levels, and the stand-ins for whole monuments.
 */
export const TIERS = 4
export const TIER_STANDIN = 3
const TIER_ENDS = [90, 210]

export interface LodBand {
  /** Drawn from this far (m, at detail 1)... */
  min: number
  /** ...to this far. Infinity for the coarsest level. */
  max: number
  tier: number
  /** The next level is the coarsest one. */
  isBeforeLast: boolean
  /** Tier with the next finer level of the same thing, or -1. Until that is loaded this one draws up close too. */
  finer: number
  /** Never up close, whatever is loaded. */
  isFarOnly: boolean
  /** Distance to a monument's edge at which its stand-in takes over, 0 for what has none. */
  standIn: number
  /** How far the monument reaches from item.hlodCenter. */
  standInRadius: number
}

/** null: never drawn (another level covers all of its distances). */
const bands = new WeakMap<RenderItem, LodBand | null>()

const snap = (distance: number) => {
  const wanted = distance * LOD_STRETCH
  let best = 0
  for (const step of LOD_STEPS) {
    if (Math.abs(step - wanted) < Math.abs(best - wanted)) best = step
  }
  return wanted > LOD_STEPS[LOD_STEPS.length - 1] ? Math.round(wanted / 100) * 100 : best
}

const tierOf = (max: number) => (max <= TIER_ENDS[0] ? 0 : max <= TIER_ENDS[1] ? 1 : 2)

/**
 * Works out, once per template, from where to where each of its items is drawn. The bands of one LOD chain
 * always join up: levels the viewer can't draw (their renderers use shaders it skips, or their mesh is
 * missing) are covered by the next coarser one, and the coarsest goes on until the object is too small to see.
 */
export function indexLods(template: TemplateData) {
  const { items } = template
  if (items.length === 0 || bands.has(items[0])) {
    return
  }
  const chains = new Map<number, Map<number, number>>()
  const reaches = new Map<string, number>()
  for (const item of items) {
    if (item.lodChain >= 0 && item.lodLevel < HLOD_LEVEL) {
      let levels = chains.get(item.lodChain)
      if (!levels) {
        levels = new Map()
        chains.set(item.lodChain, levels)
      }
      levels.set(item.lodLevel, Math.min(levels.get(item.lodLevel) ?? Infinity, item.lodMin))
    }
    if (item.hlodMax !== undefined && item.hlodCenter) {
      const key = item.hlodCenter.join()
      const reach = Math.hypot(item.lodCenter[0] - item.hlodCenter[0], item.lodCenter[1] - item.hlodCenter[1], item.lodCenter[2] - item.hlodCenter[2])
      reaches.set(key, Math.max(reaches.get(key) ?? 0, reach))
    }
  }
  const starts = new Map<number, { level: number; min: number }[]>()
  for (const [chain, levels] of chains) {
    const list = [...levels].sort((a, b) => a[0] - b[0]).map(([level, min], i) => ({ level, min: i === 0 ? 0 : Math.max(LOD_STEPS[1], snap(min)) }))
    // Of levels that start at the same distance after snapping, the coarsest stays: with the finest, models of
    // thousands of triangles would be drawn out to the horizon.
    starts.set(chain, list.filter((entry, i) => i === list.length - 1 || entry.min < list[i + 1].min))
  }
  for (const item of items) {
    const standIn = Math.max(HLOD_MIN, (item.hlodMax ?? item.lodMin) * LOD_STRETCH)
    if (item.lodLevel >= HLOD_LEVEL) {
      const radius = reaches.get(item.lodCenter.join())
      // Nothing it stands in for: then it isn't needed.
      bands.set(item, radius === undefined ? null : { min: 0, max: Infinity, tier: TIER_STANDIN, isBeforeLast: false, finer: -1, isFarOnly: false, standIn, standInRadius: radius })
      continue
    }
    const list = starts.get(item.lodChain)
    const index = list?.findIndex((entry) => entry.level === item.lodLevel) ?? -1
    if (list && index < 0) {
      bands.set(item, null)
      continue
    }
    const min = list ? list[index].min : 0
    const max = list?.[index + 1]?.min ?? Infinity
    const hasStandIn = item.hlodMax !== undefined && !!item.hlodCenter
    bands.set(item, {
      min,
      max,
      tier: tierOf(max),
      isBeforeLast: !!list && index === list.length - 2,
      finer: list && index > 0 ? tierOf(min) : -1,
      isFarOnly: !!item.isGlow,
      standIn: hasStandIn ? standIn : 0,
      standInRadius: hasStandIn ? (reaches.get(item.hlodCenter!.join()) ?? 0) : 0,
    })
  }
}

/** The item's band, or null if it is never drawn. indexLods() has to have seen its template. */
export const lodBand = (item: RenderItem) => bands.get(item) ?? null

export const isStandIn = (item: RenderItem) => item.lodLevel >= HLOD_LEVEL

/**
 * What of one place's content is loaded and ready to draw, shared by everything there: coarse levels and
 * stand-ins fill in for finer ones that aren't.
 */
export interface LodState {
  ready: boolean[]
  /** The monument it is part of. */
  whole: { parts: number; ready: number } | null
}

export const createLodState = (whole: LodState['whole'] = null): LodState => ({ ready: new Array(TIERS).fill(false), whole })
