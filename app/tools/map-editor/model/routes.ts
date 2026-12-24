import { type MapPath, PathKind } from '../../control-panel/map3d/world/map-data'
import type { FilePath, Vec3 } from '../format/world-file'
import type { MapPathItem } from './document'
import { S, T } from './layers'

export type RouteKind = 'ring' | 'road' | 'trail' | 'river' | 'rail' | 'powerline' | 'other'
type Settings = Omit<FilePath, 'name' | 'nodes'>

const none: Settings = { spline: false, start: true, end: true, width: 0, innerPadding: 0, outerPadding: 0, innerFade: 0, outerFade: 0, randomScale: 0, meshOffset: 0, terrainOffset: 0, splat: 0, topology: 0, hierarchy: 0 }
const road: Settings = { ...none, spline: true, start: false, end: true, width: 10, innerPadding: 1, outerPadding: 1, innerFade: 1, outerFade: 8, randomScale: 0.75, terrainOffset: -0.125, splat: 1 << S.Gravel, topology: T.Road, hierarchy: 1 }

/** What the game's own generator gives each kind. */
export const ROUTES: Record<Exclude<RouteKind, 'other' | 'powerline'>, { label: string; about: string; color: string; name: string; settings: Settings }> = {
  ring: { label: 'Ring road', about: 'The wide road around the map. Close it into a loop. The travelling vendor drives on it.', color: '#e6e0d6', name: 'Road', settings: { ...road, width: 12, end: false, hierarchy: 0 } },
  road: { label: 'Road', about: 'A paved road between places.', color: '#b8b1a6', name: 'Road', settings: road },
  trail: { label: 'Trail', about: 'A narrow dirt track.', color: '#c39a66', name: 'Road', settings: { ...road, width: 4, innerPadding: 0.4, splat: 1 << S.Dirt, hierarchy: 2 } },
  rail: { label: 'Rail', about: 'Train tracks. Trains spawn on tracks that form a loop or are long enough.', color: '#d08a5b', name: 'Rail', settings: { ...road, width: 4, end: false, randomScale: 1, outerFade: 32, topology: T.Rail, hierarchy: 0 } },
  river: { label: 'River', about: 'Runs from the first point down to the last. Draw it towards the sea.', color: '#4aa3d8', name: 'River', settings: { ...road, start: true, end: true, width: 8, innerFade: 16, outerFade: 64, meshOffset: -0.5, terrainOffset: -1.5, topology: T.River, hierarchy: 0 } },
}
const OTHER = { powerline: '#d8c14a', other: '#d9d3ca' }

/** The server goes by the names as well. */
export function routeKind({ name, hierarchy }: Pick<FilePath, 'name' | 'hierarchy'>): RouteKind {
  if (name.includes('Road')) return hierarchy === 0 ? 'ring' : hierarchy === 1 ? 'road' : 'trail'
  if (name.includes('River')) return 'river'
  if (name.includes('Rail')) return 'rail'
  return name.includes('Powerline') ? 'powerline' : 'other'
}

export const routeColor = (kind: RouteKind) => (kind === 'other' || kind === 'powerline' ? OTHER[kind] : ROUTES[kind].color)
export const routeLabel = (kind: RouteKind) => (kind === 'other' ? 'Path' : kind === 'powerline' ? 'Power line' : ROUTES[kind].label)

export function nextName(paths: Iterable<{ name: string }>, prefix: string) {
  let last = -1
  for (const { name } of paths) {
    const match = name.match(new RegExp(`^${prefix} (\\d+)$`))
    if (match) last = Math.max(last, Number(match[1]))
  }
  return `${prefix} ${last + 1}`
}

/** The game treats a path whose ends meet as a loop. */
export const isLoop = (nodes: Vec3[]) => nodes.length > 3 && distance(nodes[0], nodes.at(-1)!) < 0.1
export const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const flatDistance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2])

export function lengthOf(nodes: Vec3[]) {
  let sum = 0
  for (let i = 1; i < nodes.length; i++) sum += distance(nodes[i - 1], nodes[i])
  return sum
}

/** Metres between the points the game's generator puts on a path. */
export const NODE_GAP = 7.5

/** A smooth line through some points, with a point every few metres. */
export function smoothLine(points: Vec3[], isClosed: boolean, gap = NODE_GAP): Vec3[] {
  if (points.length < 2) return points.slice()
  const count = points.length
  const at = (i: number) => (isClosed ? points[(i + count) % count] : points[Math.min(count - 1, Math.max(0, i))])
  const fine: Vec3[] = [points[0]]
  for (let i = 0; i < (isClosed ? count : count - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const steps = Math.max(1, Math.ceil(distance(b, c) / 1.5))
    // Centripetal, so points close together don't make it loop.
    const t0 = 0
    const t1 = t0 + Math.max(1e-3, Math.sqrt(distance(a, b)))
    const t2 = t1 + Math.max(1e-3, Math.sqrt(distance(b, c)))
    const t3 = t2 + Math.max(1e-3, Math.sqrt(distance(c, d)))
    for (let k = 1; k <= steps; k++) {
      const t = t1 + ((t2 - t1) * k) / steps
      const mix = (p: Vec3, q: Vec3, from: number, to: number) => p.map((v, j) => ((to - t) * v + (t - from) * q[j]) / (to - from)) as Vec3
      const a1 = mix(a, b, t0, t1)
      const a2 = mix(b, c, t1, t2)
      const a3 = mix(c, d, t2, t3)
      fine.push(mix(mix(a1, a2, t0, t2), mix(a2, a3, t1, t3), t1, t2))
    }
  }
  return evenly(fine, gap)
}

/** The same line with its points at even distances. */
export function evenly(nodes: Vec3[], gap: number): Vec3[] {
  const total = lengthOf(nodes)
  const steps = Math.max(1, Math.round(total / gap))
  const out: Vec3[] = [nodes[0]]
  let i = 1
  let done = 0
  for (let k = 1; k < steps; k++) {
    const want = (total * k) / steps
    while (i < nodes.length - 1 && done + distance(nodes[i - 1], nodes[i]) < want) done += distance(nodes[i - 1], nodes[i++])
    const step = distance(nodes[i - 1], nodes[i]) || 1
    const t = (want - done) / step
    out.push(nodes[i - 1].map((v, j) => v + (nodes[i][j] - v) * t) as Vec3)
  }
  out.push(nodes.at(-1)!)
  return out
}

/** Heights along a route: even enough to drive on, or always downhill for water. */
export function settle(nodes: Vec3[], heightAt: (x: number, z: number) => number, kind: RouteKind): Vec3[] {
  const loop = isLoop(nodes)
  const count = loop ? nodes.length - 1 : nodes.length
  let heights = nodes.slice(0, count).map(([x, , z]) => Math.max(heightAt(x, z), kind === 'river' ? 0 : 1.5))
  if (kind === 'river') {
    for (let i = 1; i < count; i++) heights[i] = Math.min(heights[i], heights[i - 1] - 0.01)
  }
  const passes = kind === 'rail' ? 90 : kind === 'trail' ? 6 : 24
  for (let pass = 0; pass < passes; pass++) {
    heights = heights.map((h, i) => {
      if (!loop && (i === 0 || i === count - 1)) return h
      return (heights[(i - 1 + count) % count] + h * 2 + heights[(i + 1) % count]) / 4
    })
  }
  const out = nodes.slice(0, count).map(([x, , z], i) => [x, heights[i], z] as Vec3)
  if (loop) out.push([...out[0]])
  return out
}

/** How many points there are to take hold of: where a path ends in its first point, that is one. */
export const countOf = (nodes: Vec3[]) => (isLoop(nodes) ? nodes.length - 1 : nodes.length)

/** How much each point follows the picked ones: those wholly, and the ones around them less and less. */
export function weightsOf(nodes: Vec3[], picked: ReadonlySet<number>, reach: number) {
  const count = countOf(nodes)
  const weights = nodes.map((_, i) => (picked.has(i % count) ? 1 : 0))
  if (reach <= 0) return weights
  const along = [0]
  for (let i = 1; i < nodes.length; i++) along.push(along[i - 1] + distance(nodes[i - 1], nodes[i]))
  const total = along.at(-1)!
  return weights.map((weight, i) => {
    if (weight) return weight
    let far = reach
    for (const at of picked) {
      const apart = Math.abs(along[i] - along[at])
      far = Math.min(far, apart, count < nodes.length ? total - apart : Infinity)
    }
    const t = 1 - far / reach
    return t * t * (3 - 2 * t)
  })
}

/** Without some points. Null when too few would be left. */
export function without(nodes: Vec3[], picked: ReadonlySet<number>, isClosed: boolean): Vec3[] | null {
  const count = countOf(nodes)
  const left = nodes.slice(0, count).filter((_, i) => !picked.has(i))
  if (left.length < (isClosed ? 3 : 2)) return null
  return count < nodes.length ? [...left, [...left[0]] as Vec3] : left
}

/** Which way the game's noise goes at each whole number, four to a digit. It repeats after these 256. */
const SLOPES = '2141b6ae6b3884b69a6895ab0665bbbad9da26d4eb042ecdb6f40264f4e333dc'

/** How much of its random size a path has somewhere, 0 to 1. The game's own noise, so its water fits the bed. */
function variety(along: number) {
  const x = along * 0.005
  const from = Math.floor(x)
  const part = (at: number) => {
    const far = x - at
    const isUp = (parseInt(SLOPES[(at & 255) >> 2], 16) >> (at & 3)) & 1
    return (isUp ? far : -far) * (1 - far * far) ** 3
  }
  return Math.min(1, 1 + (part(from) + part(from + 1)) * (65 / 54))
}

const isWidening = (path: Pick<Settings, 'topology'>) => !!(path.topology & T.River)
/** How far along the first kilometre, where rivers grow. */
const grown = (along: number) => Math.min(1, along / 1000)

/** How far a path reaches to each side, like PathList.GetRadius. Rivers get 8 times as wide in a kilometre, and 3 times that where they end. */
export function radiusAt(path: Settings, along: number, total: number) {
  let radius = path.width * 0.5
  if (isWidening(path)) radius *= (1 + 7 * grown(along)) * (3 - 2 * Math.min(1, Math.sqrt(Math.max(0, total - along) / 100)))
  return radius * (1 + (path.randomScale - 1) * variety(along))
}

/** How far the ground is below a path in its middle, like PathList.GetDepth. Negative is lower. */
export const depthAt = (path: Settings, along: number) => path.terrainOffset * (isWidening(path) ? 1 + 2 * grown(along) : 1) * (1 + (path.randomScale - 1) * variety(along))

/** How much of its padding and its banks a river has already. */
export const bankAt = (along: number) => 0.3 + 0.7 * grown(along)

/** No part of a path reaches further to the side than this. */
export const widestOf = (path: FilePath) => path.width * 0.5 * (isWidening(path) ? 3 * (1 + 7 * grown(lengthOf(path.nodes))) : 1)

const RADIUS_STEP = 5

/** What the 3D map needs to draw it. Null for what has no look of its own. */
export function drawnPath(path: MapPathItem): MapPath | null {
  const kind = routeKind(path)
  const { nodes } = path
  if (nodes.length < 3 || !['ring', 'road', 'rail'].includes(kind)) return null
  const count = nodes.length
  const circular = isLoop(nodes)
  const points = new Float32Array(count * 3)
  const tangents = new Float32Array(count * 3)
  nodes.forEach((node, i) => {
    points.set(node, i * 3)
    const before = nodes[circular ? (i === 0 ? count - 2 : i - 1) : Math.max(0, i - 1)]
    const after = nodes[circular ? (i === count - 1 ? 1 : i + 1) : Math.min(count - 1, i + 1)]
    const length = distance(before, after) || 1
    tangents.set([(after[0] - before[0]) / length, (after[1] - before[1]) / length, (after[2] - before[2]) / length], i * 3)
  })
  const length = lengthOf(nodes)
  const radii = Float32Array.from({ length: Math.ceil(length / RADIUS_STEP) + 1 }, (_, i) => radiusAt(path, i * RADIUS_STEP, length))
  const { name, hierarchy, width, randomScale, meshOffset, terrainOffset, spline, start, end } = path
  return { name, kind: kind === 'rail' ? PathKind.Rail : PathKind.Road, hierarchy, width, randomScale, meshOffset, terrainOffset, spline, start, end, circular, minIndex: 0, maxIndex: count - 1, length, points, tangents, radiusStep: RADIUS_STEP, radii }
}
