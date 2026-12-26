import type { PlacedPrefab, PrefabStamp, StampPicture, WorldRule } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import type { CustomPrefab } from '../model/custom-prefabs'
import { T } from '../model/layers'
import type { CustomMonument, WorldPlan } from './plan'
import { keysOf } from './plan'

/** A monument somebody made, the way the rules know the game's own ones. */
export interface MadeMonument {
  id: string
  rule: string
  replaces?: string
  /** The folder of the rule it is in, and its path there. Nothing is really there. */
  folder: string
  placed: PlacedPrefab
  stamp: PrefabStamp | null
  /** The middle, then half the size. */
  bounds: number[]
  objects: CustomPrefab['objects']
}

const FOLDER = 'assets/bundled/prefabs/autospawn/'
const ROAD = 0
/** Metres over which it blends into the land. */
const FADE = 18
/** How big things are that are only known by where they stand. */
const EDGE = 9
/** Pictures of what has no detail. */
const PLAIN = 64

export const reachOf = ({ objects }: CustomPrefab) => objects.reduce((most, { position: [x, , z] }) => Math.max(most, Math.hypot(x, z)), 0) + EDGE

/** Rules that can take one: those that place whole monuments. */
export const takesCustoms = (rule: Pick<WorldRule, 'script' | 'folders'>) => /^PlaceMonuments/.test(rule.script) && !/tunnel-entrance|underwater_lab/.test(Object.keys(rule.folders).join())

function paint(width: number, pixel: (u: number, v: number, out: Uint8Array, at: number) => void): StampPicture {
  const pixels = new Uint8Array(width * width * 4)
  for (let i = 0; i < width * width; i++) pixel((i % width) / (width - 1), Math.floor(i / width) / (width - 1), pixels, i * 4)
  return { width, height: width, pixels }
}

function setBits(out: Uint8Array, at: number, bits: number) {
  for (let k = 0; k < 4; k++) out[at + k] = (bits >>> (k * 8)) & 255
}

/** A round, flat place as high as the middle. */
const flatPlace = (radius: number): PrefabStamp => ({
  size: [radius * 2, 1, radius * 2],
  extents: [radius, 0.5, radius],
  offset: [0, 0, 0],
  radius,
  fade: Math.min(FADE, radius / 2),
  splatMask: 0,
  biomeMask: 0,
  topologyMask: 0,
  removesTopology: false,
  cliffSplat: true,
  cliffTopology: true,
  height: paint(4, () => {}),
})

/** Marks all of it but the edge as a monument, on top of what it has. */
function asMonument(stamp: PrefabStamp, inner: number): PrefabStamp {
  const { topology: old, size, extents } = stamp
  const topology = paint(old?.width ?? PLAIN, (u, v, out, at) => {
    const own = old ? old.pixels[at] | (old.pixels[at + 1] << 8) | (old.pixels[at + 2] << 16) | (old.pixels[at + 3] << 24) : 0
    setBits(out, at, own | (Math.hypot(u * size[0] - extents[0], v * size[2] - extents[2]) < inner ? T.Monument : 0))
  })
  return { ...stamp, topology, topologyMask: stamp.topologyMask | T.Monument }
}

function landOf(custom: CustomMonument, prefab: CustomPrefab, radius: number): PrefabStamp | null {
  const saved = custom.land === 'saved' ? prefab.land : undefined
  const stamp = saved ?? (custom.land === 'none' ? null : flatPlace(radius + FADE))
  if (!stamp) return null
  return custom.keepsBuildersOut ? asMonument(stamp, saved ? Math.max(8, stamp.radius - stamp.fade) : radius) : stamp
}

export function makeMonument(custom: CustomMonument, prefab: CustomPrefab, rule: WorldRule): MadeMonument {
  const own = custom.radius || reachOf(prefab)
  // Something in the sea doesn't touch the land.
  const stamp = rule.script === 'PlaceMonumentsOffshore' ? null : landOf(custom, prefab, own)
  const reach = stamp?.radius ?? own
  let ways = custom.ways
  // Those stand in the middle of a road, which goes straight through them. By a third road Rust would put them next to it.
  if (rule.script === 'PlaceMonumentsRoadside') {
    const isAcross = ways[1] === ROAD && ways[3] === ROAD && !(ways[0] === ROAD && ways[2] === ROAD)
    ways = ways.map((x, i) => ((i % 2 === 1) === isAcross ? ROAD : x === ROAD ? -1 : x))
  }
  const edge = stamp ? Math.max(4, stamp.radius - stamp.fade) : own
  const sides: Vec3[] = [[0, 0, edge], [edge, 0, 0], [0, 0, -edge], [-edge, 0, 0]]
  const around = Array.from({ length: 8 }, (_, i): Vec3 => [Math.sin((i * Math.PI) / 4) * edge, 0, Math.cos((i * Math.PI) / 4) * edge])
  const folder = Object.entries(rule.folders).find(([, paths]) => custom.replaces && paths.includes(custom.replaces))?.[0] ?? Object.keys(rule.folders)[0] ?? 'monument'
  const heights = prefab.objects.map((x) => x.position[1])
  const high = heights.reduce((a, b) => Math.max(a, b), 0) + EDGE
  const low = heights.reduce((a, b) => Math.min(a, b), 0)
  return {
    id: custom.id,
    rule: custom.rule,
    replaces: custom.replaces,
    folder,
    stamp,
    bounds: [0, (high + low) / 2, 0, reach, (high - low) / 2, reach],
    objects: prefab.objects,
    placed: {
      path: `${FOLDER}${folder}/custom_${custom.id}.prefab`.toLowerCase(),
      priority: custom.priority,
      count: custom.count,
      tier: custom.tier,
      minWorldSize: custom.minWorldSize,
      // On a road they are as high as the road, and Rust's rule allows no point on or next to one.
      anchors: /^PlaceMonuments(Offshore|Roadside)$/.test(rule.script) ? [] : ([[0, 0, 0], ...around] as Vec3[]).map((at) => ({ at, extents: custom.slack, offset: 0, radius: 0, slopeScale: 0 })),
      filters: [],
      checks: [],
      changes: [],
      rotate: [[0, -180, 0], [0, 180, 0]],
      scale: null,
      align: null,
      swims: false,
      links: ways.flatMap((type, i) => (type >= 0 ? [{ at: sides[i], type }] : [])),
      reach,
      sockets: [],
    },
  }
}

/** All of a plan's that can be made. Those whose prefab was deleted, or whose rule this version of Rust doesn't have, are left out. */
export function makeMonuments(plan: WorldPlan, prefabs: CustomPrefab[], rules: WorldRule[]): MadeMonument[] {
  const keys = keysOf(rules)
  return plan.customs.flatMap((custom) => {
    const prefab = prefabs.find((x) => x.id === custom.prefab)
    const rule = rules[keys.indexOf(custom.rule)]
    return prefab?.objects.length && rule && takesCustoms(rule) ? [makeMonument(custom, prefab, rule)] : []
  })
}
