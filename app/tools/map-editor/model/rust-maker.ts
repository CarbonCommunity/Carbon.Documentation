import type { StampPicture } from '../../rust-files/world-rules'
import type { MadeMonument } from '../generate/custom-monument'
import type { WorldPlan } from '../generate/plan'
import type { WorldParts } from '../generate/world'
import type { Grids } from './grids'
import { desktopApp, type MapMaking, type TestBranch } from './desktop'
import { type LiveWorld, readLive } from './rust-live'

/** Has Rust itself make maps, on its server on this computer. Only the Windows app can. */

/** One step of Rust's generator, as it was for a map. The same as `RuleReport` in `server-mod/Making.cs`. */
export interface RuleReport {
  key: string
  script: string
  name: string
  hasRun: boolean
  seconds: number
  fields: Record<string, number>
  /** What was there to choose from, before the plan. */
  folders?: Record<string, string[]>
}

export interface RustReport {
  rules: RuleReport[]
  prefabs: Record<string, { count: number; priority: number; tier?: number; minWorldSize?: number }>
  /** The editor's own monuments. */
  placed: { id: string; at: number; count: number }[]
  /** Changes that this version of Rust has nothing for. */
  unknown: string[]
}

export interface RustJob {
  branch: TestBranch
  size: number
  seed: number
  plan: WorldPlan
  customs: MadeMonument[]
  /** What there should be at all. Everything when it is missing. */
  parts?: WorldParts
  /** Land to use in the place of Rust's own. */
  land?: Grids['height']['data']
}

export const canUseRust = () => !!desktopApp()?.maker

const share = (list: number[]) => list.map((x) => x / list.reduce((a, b) => a + b, 0))

/** The parts that Rust can do without by itself. It takes care that what is left still works out. */
const configOf = ({ tiers, biomes }: WorldPlan, parts?: WorldParts) => {
  const config: Record<string, unknown> = {}
  if (tiers) share(tiers).forEach((x, i) => (config[`PercentageTier${i}`] = x))
  if (biomes) share(biomes).forEach((x, i) => (config[`PercentageBiome${['Arid', 'Temperate', 'Tundra', 'Arctic'][i]}`] = x))
  // Only when something is off, so that a seed gives the same map as on any other server.
  if (parts && Object.values(parts).includes(false)) {
    Object.assign(config, { MainRoads: parts.roads, SideRoads: parts.roads, Trails: parts.roads, Rivers: parts.rivers, Powerlines: parts.power, AboveGroundRails: parts.rails, BelowGroundRails: parts.rails && parts.monuments, UnderwaterLabs: parts.monuments })
  }
  return Object.keys(config).length ? config : undefined
}

/** The scripts of what isn't wanted. */
const withoutOf = (parts?: WorldParts) => (parts ? [...(parts.monuments ? [] : ['PlaceMonuments']), ...(parts.rocks ? [] : ['PlaceCliffs', 'PlaceDecor', 'PlaceJungle'])] : [])

const PICTURES = ['height', 'blend', 'splat0', 'splat1', 'alpha', 'biome', 'topology'] as const

/** The files that the mod reads, see `server-mod/MapPlan.cs`. */
export function filesFor({ plan, customs, parts, land }: RustJob) {
  const files = new Map<string, BlobPart>()
  const pictureOf = (name: string, { width, height, pixels }: StampPicture) => {
    files.set(name, pixels as Uint8Array<ArrayBuffer>)
    return { file: name, width, height }
  }
  const made = customs.map(({ id, rule, replaces, bounds, objects, stamp, placed }, i) => ({
    id, rule, replaces, bounds,
    path: placed.path, count: placed.count, tier: placed.tier, priority: placed.priority, minWorldSize: placed.minWorldSize, anchors: placed.anchors.map(({ at, extents, offset }) => ({ at, extents, offset })), links: placed.links,
    objects: objects.map(({ prefab, category, position, rotation, scale }) => ({ id: prefab, category, position, rotation, scale })),
    land: stamp && {
      size: stamp.size, offset: stamp.offset, radius: stamp.radius, fade: stamp.fade, splatMask: stamp.splatMask, biomeMask: stamp.biomeMask, topologyMask: stamp.topologyMask, removesTopology: stamp.removesTopology, cliffSplat: stamp.cliffSplat, cliffTopology: stamp.cliffTopology,
      pictures: Object.fromEntries(PICTURES.flatMap((x) => (stamp[x] ? [[x, pictureOf(`land-${i}-${x}.bin`, stamp[x])]] : []))),
    },
  }))
  if (land) files.set('heights.bin', land as Int16Array<ArrayBuffer>)
  const { rules, prefabs } = plan
  files.set('plan.json', JSON.stringify({ rules, prefabs, config: configOf(plan, parts), without: withoutOf(parts), customs: made, heights: land ? 'heights.bin' : undefined }))
  return files
}

export async function makeWithRust(job: RustJob, onProgress: (making: MapMaking) => void, signal?: AbortSignal, onLook?: (world: LiveWorld) => void): Promise<{ map: Blob; report: RustReport }> {
  const maker = desktopApp()!.maker!
  const body = new FormData()
  for (const [name, data] of filesFor(job)) body.append(name, new Blob([data]), name)
  let isLooking = false
  let isDone = false
  maker.onProgress((making) => {
    if (isDone) return
    onProgress(making)
    if (!making.hasPicture || !onLook || isLooking) return
    isLooking = true
    void fetch('/make/live').then(async (x) => {
      const world = x.ok ? readLive(await x.arrayBuffer()) : null
      if (world && !isDone) onLook(world)
    }).catch(() => {}).finally(() => (isLooking = false))
  })
  signal?.addEventListener('abort', maker.stop)
  try {
    const response = await fetch(`/make/map?${new URLSearchParams({ branch: job.branch, size: String(job.size), seed: String(job.seed) })}`, { method: 'POST', body })
    signal?.throwIfAborted()
    if (!response.ok) throw new Error(await response.text())
    const map = await response.blob()
    const report = (await (await fetch('/make/report')).json()) as RustReport
    return { map, report }
  } finally {
    isDone = true
    signal?.removeEventListener('abort', maker.stop)
  }
}
