import type { WorldFile } from '../format/world-file'
import { type Grids, gridsOf, heightOf } from '../model/grids'
import { BIOMES, GROUNDS, TOPOLOGIES } from '../model/layers'
import type { RustReport } from '../model/rust-maker'
import { type LandPicture, pictureOf } from '../terrain/land-picture'

/** What is different between two maps, for finding out what a new version of Rust changed. */

export interface Pair {
  name: string
  a: number
  b: number
}

export interface MonumentChange {
  id: number
  /** Null for one that is only in the other map. */
  from: [x: number, z: number] | null
  to: [x: number, z: number] | null
  /** Metres between them. */
  far: number
}

export interface RuleDifference {
  rule: string
  /** What of it, such as a setting. Empty when all of the rule is only on one side. */
  what: string
  a: string
  b: string
}

export interface Comparison {
  size: number
  a: LandPicture
  b: LandPicture
  /** Metres between the two at each cell of the pictures. */
  apart: Float32Array
  /** How much of the map has another height, from 0 to 1, and the most metres. */
  landChanged: number
  landMost: number
  shares: { name: string; pairs: Pair[] }[]
  monuments: MonumentChange[]
  /** Monuments that stand where they did. */
  same: number
  /** Every kind of object with another count. The name is its number. */
  objects: { id: number; a: number; b: number }[]
  counts: Pair[]
  paths: (Pair & { longA: number; longB: number })[]
  rules: RuleDifference[] | null
  times: Pair[] | null
}

const CELLS = 512
/** Heights in a file are steps of 3 cm. */
const SAME_HEIGHT = 0.1
const SAME_PLACE = 1

export function compareMaps(first: WorldFile, second: WorldFile, reports: [RustReport | null, RustReport | null]): Comparison {
  if (first.size !== second.size) throw new Error(`One map is ${first.size} m wide and the other ${second.size} m. Only maps of the same size can be compared.`)
  const { size } = first
  const [a, b] = [first, second].map((x) => gridsOf(x.maps, x.size).grids)
  const [pictureA, pictureB] = [a, b].map((x) => pictureOf(x, size, CELLS))
  const [reportA, reportB] = reports
  const monuments = compareMonuments(first, second)
  const [countA, countB] = [first, second].map(countOf)
  const ids = new Set([...countA.keys(), ...countB.keys()])
  return {
    size,
    a: pictureA,
    b: pictureB,
    ...compareLand(a, b),
    shares: compareShares(a, b),
    monuments: monuments.filter((x) => !x.from || !x.to || x.far > SAME_PLACE).sort((x, y) => (y.to && y.from ? y.far : Infinity) - (x.to && x.from ? x.far : Infinity)),
    same: monuments.filter((x) => x.from && x.to && x.far <= SAME_PLACE).length,
    objects: [...ids].map((id) => ({ id, a: countA.get(id) ?? 0, b: countB.get(id) ?? 0 })).filter((x) => x.a !== x.b).sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a)),
    counts: [{ name: 'Objects', a: first.objects.count, b: second.objects.count }, { name: 'Kinds of objects', a: countA.size, b: countB.size }],
    paths: comparePaths(first, second),
    rules: reportA && reportB ? compareRules(reportA, reportB) : null,
    times: reportA && reportB ? compareTimes(reportA, reportB) : null,
  }
}

function compareLand(a: Grids, b: Grids) {
  const { res, data } = a.height
  const { res: otherRes, data: other } = b.height
  const apart = new Float32Array(CELLS * CELLS)
  let changed = 0
  let most = 0
  for (let z = 0; z < res; z++) {
    const row = Math.min(CELLS - 1, Math.floor((z / res) * CELLS)) * CELLS
    const otherZ = res === otherRes ? z : Math.round((z / (res - 1)) * (otherRes - 1))
    for (let x = 0; x < res; x++) {
      const otherX = res === otherRes ? x : Math.round((x / (res - 1)) * (otherRes - 1))
      const far = Math.abs(heightOf(data[z * res + x]) - heightOf(other[otherZ * otherRes + otherX]))
      if (far < SAME_HEIGHT) continue
      changed++
      if (far > most) most = far
      const at = row + Math.min(CELLS - 1, Math.floor((x / res) * CELLS))
      if (far > apart[at]) apart[at] = far
    }
  }
  return { apart, landChanged: changed / (res * res), landMost: most }
}

function compareShares(a: Grids, b: Grids) {
  /** Percent of the map, for layers that are parts of one another. */
  const parts = ({ res, data }: Grids['splat'], count: number) => Array.from({ length: count }, (_, c) => {
    let sum = 0
    for (let i = c * res * res; i < (c + 1) * res * res; i++) sum += data[i]
    return sum / (res * res * 2.55)
  })
  const bits = ({ res, data }: Grids['topology']) => {
    const counts = new Array<number>(TOPOLOGIES.length).fill(0)
    for (const value of data) for (let rest = value; rest; rest &= rest - 1) counts[31 - Math.clz32(rest & -rest)]++
    return counts.map((x) => (x * 100) / (res * res))
  }
  const pairs = (names: { name: string }[], first: number[], second: number[]) => names.map(({ name }, i) => ({ name, a: first[i], b: second[i] }))
  return [
    { name: 'Biomes', pairs: pairs(BIOMES, parts(a.biome, BIOMES.length), parts(b.biome, BIOMES.length)) },
    { name: 'Ground', pairs: pairs(GROUNDS, parts(a.splat, GROUNDS.length), parts(b.splat, GROUNDS.length)) },
    { name: 'Topology', pairs: pairs(TOPOLOGIES, bits(a.topology), bits(b.topology)) },
  ]
}

function countOf({ objects: { count, ids } }: WorldFile) {
  const counts = new Map<number, number>()
  for (let i = 0; i < count; i++) counts.set(ids[i], (counts.get(ids[i]) ?? 0) + 1)
  return counts
}

function monumentsOf({ objects: { count, ids, places, category, categories } }: WorldFile) {
  const wanted = categories.indexOf('Monument')
  const found = new Map<number, [number, number][]>()
  for (let i = 0; i < count; i++) {
    if (category[i] !== wanted) continue
    const list = found.get(ids[i]) ?? found.set(ids[i], []).get(ids[i])!
    list.push([places[i * 9], places[i * 9 + 2]])
  }
  return found
}

/** Those of a kind belong together by how near they are to each other. */
function compareMonuments(first: WorldFile, second: WorldFile): MonumentChange[] {
  const [a, b] = [first, second].map(monumentsOf)
  const out: MonumentChange[] = []
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const [from, to] = [new Set(a.get(id)), new Set(b.get(id))]
    const couples = [...from].flatMap((p) => [...to].map((q) => ({ p, q, far: Math.hypot(p[0] - q[0], p[1] - q[1]) }))).sort((x, y) => x.far - y.far)
    for (const { p, q, far } of couples) {
      if (!from.has(p) || !to.has(q)) continue
      from.delete(p)
      to.delete(q)
      out.push({ id, from: p, to: q, far })
    }
    for (const p of from) out.push({ id, from: p, to: null, far: 0 })
    for (const q of to) out.push({ id, from: null, to: q, far: 0 })
  }
  return out
}

function comparePaths(first: WorldFile, second: WorldFile) {
  const [a, b] = [first, second].map(({ paths }) => {
    const kinds = new Map<string, { count: number; long: number }>()
    for (const { name, nodes } of paths) {
      const kind = name.replace(/\s*\d+$/, '')
      const known = kinds.get(kind) ?? kinds.set(kind, { count: 0, long: 0 }).get(kind)!
      known.count++
      for (let i = 1; i < nodes.length; i++) known.long += Math.hypot(...nodes[i].map((v, k) => v - nodes[i - 1][k]))
    }
    return kinds
  })
  return [...new Set([...a.keys(), ...b.keys()])].map((name) => ({ name, a: a.get(name)?.count ?? 0, b: b.get(name)?.count ?? 0, longA: a.get(name)?.long ?? 0, longB: b.get(name)?.long ?? 0 }))
}

/** What the generator goes by: often what is behind a difference in the map. */
export function compareRules(a: RustReport, b: RustReport): RuleDifference[] {
  const out: RuleDifference[] = []
  const say = (rule: string, what: string, x: unknown, y: unknown) => String(x) !== String(y) && out.push({ rule, what, a: String(x), b: String(y) })
  const [rulesA, rulesB] = [a, b].map((x) => new Map(x.rules.map((rule) => [rule.key, rule])))
  const nameOf = (path: string) => path.split('/').pop()!.replace('.prefab', '')
  const number = (x: number | undefined) => (x === undefined ? 'not there' : Math.round(x * 1000) / 1000)
  for (const key of new Set([...rulesA.keys(), ...rulesB.keys()])) {
    const [x, y] = [rulesA.get(key), rulesB.get(key)]
    if (!x || !y) {
      out.push({ rule: key, what: '', a: x ? 'there' : 'not there', b: y ? 'there' : 'not there' })
      continue
    }
    say(key, 'Runs', x.hasRun ? 'yes' : 'no', y.hasRun ? 'yes' : 'no')
    for (const field of new Set([...Object.keys(x.fields), ...Object.keys(y.fields)])) say(key, field, number(x.fields[field]), number(y.fields[field]))
    const [ownA, ownB] = [x, y].map((rule) => new Set(Object.values(rule.folders ?? {}).flat()))
    for (const path of ownA) if (!ownB.has(path)) out.push({ rule: key, what: nameOf(path), a: 'there', b: 'not there' })
    for (const path of ownB) if (!ownA.has(path)) out.push({ rule: key, what: nameOf(path), a: 'not there', b: 'there' })
  }
  const orderOf = (report: RustReport, other: Map<string, unknown>) => report.rules.map((x) => x.key).filter((x) => other.has(x)).join('\n')
  if (orderOf(a, rulesB) !== orderOf(b, rulesA)) out.push({ rule: 'All rules', what: 'Their order', a: 'one order', b: 'another order' })
  for (const [path, x] of Object.entries(a.prefabs)) {
    const y = b.prefabs[path]
    if (!y) continue
    for (const key of ['count', 'priority', 'tier', 'minWorldSize'] as const) say(nameOf(path), key, number(x[key]), number(y[key]))
  }
  return out
}

function compareTimes(a: RustReport, b: RustReport): Pair[] {
  const known = new Map(b.rules.map((x) => [x.key, x.seconds]))
  const pairs = a.rules.filter((x) => known.has(x.key)).map((x) => ({ name: x.key, a: x.seconds, b: known.get(x.key)! }))
  const sum = (key: 'a' | 'b') => pairs.reduce((all, x) => all + x[key], 0)
  // Below that it is chance.
  return [{ name: 'All of it', a: sum('a'), b: sum('b') }, ...pairs.filter((x) => Math.abs(x.a - x.b) > 0.3 && Math.max(x.a, x.b) > 1.4 * Math.min(x.a, x.b)).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 12)]
}

export const isSame = (x: Comparison) => !x.landChanged && !x.monuments.length && !x.objects.length && x.paths.every((p) => p.a === p.b && Math.abs(p.longA - p.longB) < 1) && x.shares.every((s) => s.pairs.every((p) => Math.abs(p.a - p.b) < 0.005))
