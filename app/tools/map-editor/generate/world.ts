import type { PlacedPrefab, PrefabStamp, WorldRule, WorldRules } from '../../rust-files/world-rules'
import { spotFilter } from '../../rust-files/world-rules'
import { prefabId } from '../../server/protocol'
import type { FileObjects, FilePath, Vec3 } from '../format/world-file'
import type { Grids } from '../model/grids'
import { T } from '../model/layers'
import { evenly, flatDistance, lengthOf, NODE_GAP, radiusAt, ROUTES, settle, smoothLine } from '../model/routes'
import { distances } from '../terrain/landscape'
import { Noise, randomFrom } from '../terrain/noise'
import { applyRoadbed } from '../terrain/roadbed'
import { fillSea } from '../terrain/coast'
import type { MadeMonument } from './custom-monument'
import { digsAsFarAs, Ground } from './ground'
import { ANCHORS, anglesOf, carry, fit, looking, settleIn, type Spot, type Stance, stanceOf, standing } from './spot'
import { Travel } from './travel'

/** What a new world gets on its land. */
export interface WorldParts {
  monuments: boolean
  rivers: boolean
  roads: boolean
  rails: boolean
  power: boolean
  rocks: boolean
}

export interface WorldProgress {
  text: string
  part: number
  /** The land has changed. */
  isNewLand?: boolean
  pins?: { x: number; z: number; isBig: boolean }[]
  lines?: Float32Array[]
}

export interface World {
  objects: FileObjects
  paths: FilePath[]
  placed: PlacedMonument[]
}

/** Where somebody's own monument went, and which of the map's objects it is made of. */
export interface PlacedMonument {
  id: string
  /** Of its first object among all of the map's. */
  at: number
  count: number
}

/** Something put on the map that others have to keep away from. */
interface Place {
  prefab: PlacedPrefab
  rule: WorldRule
  spot: Spot
  reach: number
  links: { type: number; at: Vec3 }[]
}

const ROAD = 0
const POWER = 1
const TRAIL = 2
const RAIL = 6
const EVERYWHERE = 7
/** Needs tunnels or rooms under the map, which only the game's own generator makes. */
const UNDERGROUND = /tunnel-entrance|underwater_lab|maintainables/
const TIER_SHIFT = 26
/** The shapes of the land itself, which rivers and roads go around later. */
const NATURE = /^(mountain|unique_environment)/

type Flat = [x: number, z: number]

/** The game's rules for the parts that are wanted, in the order it does them. */
export const wantedOf = (rules: WorldRule[], parts: WorldParts) => rules.filter((rule) => {
  if (UNDERGROUND.test(Object.keys(rule.folders).join())) return false
  if (/^PlaceMonuments/.test(rule.script)) return parts.monuments
  if (rule.script === 'PlaceRiverObjects') return parts.rivers
  if (/^Generate(Road)/.test(rule.script) || rule.script === 'PlaceRoadObjects') return parts.roads
  if (/^GenerateRail/.test(rule.script)) return parts.rails
  if (rule.script === 'PlacePowerlineObjects') return parts.power
  return parts.rocks
})

/** What there is in some folders of a rule. */
export const prefabsIn = (folders: string, rule: WorldRule, prefabs: WorldRules['prefabs']) => folders.split(',').flatMap((x) => rule.folders[x.trim()] ?? []).map((x) => prefabs[x]).filter((x): x is PlacedPrefab => !!x)

/** Puts a world on some land by the rules of the game's own generator. The placing itself is this editor's. */
export async function buildWorld(grids: Grids, size: number, seed: number, parts: WorldParts, { rules, prefabs }: WorldRules, customs: MadeMonument[], readStamp: (path: string) => Promise<PrefabStamp | null>, onProgress: (progress: WorldProgress) => void): Promise<World> {
  const ground = new Ground(grids, size)
  const objects = new ObjectList()
  const paths: FilePath[] = []
  const places: Place[] = []
  const travel = new Travel(ground, seed + 9)
  let done = 0

  const prefabsOf = (folders: string, rule: WorldRule) => prefabsIn(folders, rule, prefabs)
  const say = (text: string, isNewLand = false) => onProgress({
    text,
    part: Math.min(0.99, done),
    isNewLand,
    pins: places.filter((x) => x.reach > 25).map(({ spot, reach }) => ({ x: spot.position[0], z: spot.position[2], isBig: reach > 90 })),
    lines: paths.filter((x) => !x.name.startsWith('Powerline')).map((x) => Float32Array.from(x.nodes.flat())),
  })
  const own = new Map(customs.map((x) => [x.placed.path, x]))
  const placed: PlacedMonument[] = []
  const stampOf = (path: string) => (own.has(path) ? Promise.resolve(own.get(path)!.stamp) : readStamp(path))
  function put(prefab: PlacedPrefab, { position, stance, scale }: Spot, category: string) {
    const custom = own.get(prefab.path)
    if (!custom) return objects.add(prefab.path, category, position, anglesOf(stance), scale)
    placed.push({ id: custom.id, at: objects.count, count: custom.objects.length })
    for (const x of custom.objects) {
      const inner = stanceOf(x.rotation)
      const turned: Stance = { right: carry(stance, inner.right), up: carry(stance, inner.up), front: carry(stance, inner.front) }
      objects.addId(x.prefab, x.category, carry(stance, x.position).map((v, i) => v + position[i]) as Vec3, anglesOf(turned), x.scale)
    }
  }

  const wanted = wantedOf(rules, parts)
  const random = (rule: WorldRule) => randomFrom(seed ^ prefabId(`${rule.script}${rule.name}`))
  const total = wanted.length + 1
  /** Roads that have a line but no place in the land yet. */
  let pending: { roads: { kind: 'ring' | 'road' | 'trail'; nodes: Vec3[] }[]; roadside: WorldRule | undefined } | null = null
  let hasRivers = false
  let hasRoads = false
  let hasCliffs = false

  for (const rule of wanted) {
    done += 1 / total
    // The land's own big shapes come first, then rivers, and everything else keeps out of their way.
    if (parts.rivers && !hasRivers && !/^(mountain|unique_environment)/.test(Object.keys(rule.folders)[0] ?? '')) {
      say('Digging rivers')
      makeRivers()
      hasRivers = true
    }
    if (parts.roads && !hasRoads && rule.name !== 'Road Ring' && /^(GenerateRoadRing|PlaceMonumentsRoadside|PlaceRoadObjects)$/.test(rule.script)) {
      say('Building roads', true)
      const ring = rules.find((x) => x.script === 'GenerateRoadRing')
      makeRoads(!!ring && size >= (ring.data.MinWorldSize ?? 4000), wanted.find((x) => x.script === 'PlaceMonumentsRoadside'))
      await finishRoads()
      hasRoads = true
    }
    if (rule.script === 'PlaceMonuments') {
      say(`Finding places for ${rule.name.toLowerCase()}`, places.length % 3 === 0)
      await placeMonuments(rule)
    } else if (rule.script === 'PlaceMonumentsOffshore') await placeOffshore(rule)
    else if (rule.script === 'GenerateRailRing') {
      say('Laying tracks', true)
      if (size >= rule.data.MinWorldSize) makeRails()
    } else if (rule.script === 'PlacePowerlineObjects') {
      if (rule.name === 'Transmission Towers') {
        say('Raising power lines')
        makePower(rule, wanted.find((x) => x.script === 'PlacePowerlineObjects' && x !== rule))
      }
    } else if (rule.script === 'PlaceRoadObjects') alongRoads(rule)
    else if (rule.script === 'PlaceRiverObjects') alongRivers(rule)
    else if (/^Place(Cliffs|Decor|Jungle)/.test(rule.script)) {
      if (!hasCliffs) ground.markCliffs()
      hasCliffs = true
      say('Placing cliffs and rocks')
      if (rule.script === 'PlaceCliffs') placeCliffRows(rule)
      else scatter(rule)
    }
    // Lets a message through, such as the page asking to stop.
    await new Promise((resolve) => setTimeout(resolve))
  }
  // The land that comes with monuments goes below the sea around some of them.
  await fillSea(grids)
  say('Finishing up', true)
  return { objects: objects.finish(), paths, placed }

  // ---------- Monuments ----------

  /** How many the rule wants on a map of this size. */
  function countFor(rule: WorldRule) {
    const keys: { time: number; value: number }[] = rule.data.TargetCountWorldSizeMultiplier?.m_Curve ?? []
    const after = keys.findIndex((x) => x.time >= size)
    const [a, b] = after < 0 ? [keys.at(-1), keys.at(-1)] : [keys[Math.max(0, after - 1)], keys[after]]
    const part = a && b ? a.value + ((b.value - a.value) * (size - a.time)) / (b.time - a.time || 1) : 1
    return Math.round((rule.data.TargetCount ?? 0) * part)
  }

  async function placeMonuments(rule: WorldRule) {
    const { data } = rule
    if (size < (data.MinWorldSize ?? 0)) return
    const chance = random(rule)
    const folders = data.ResourceFolder as string
    const isNature = NATURE.test(folders)
    const list: PlacedPrefab[] = []
    for (const prefab of prefabsOf(folders, rule)) {
      if (size >= prefab.minWorldSize) for (let i = 0; i < Math.max(1, Math.round(prefab.count)); i++) list.push(prefab)
    }
    shuffle(list, chance)
    // What has only one place on a map gets to choose first, and big before small.
    list.sort((a, b) => b.priority - a.priority || Math.round((b.reach - a.reach) / 90))
    const most = countFor(rule) || list.length
    let count = 0
    for (const prefab of list) {
      if (count >= most) break
      const stamp = await stampOf(prefab.path)
      const spot = findSpot(prefab, rule, chance, stamp ? digsAsFarAs(stamp) : 0)
      if (!spot) continue
      count++
      await build(prefab, rule, spot, isNature ? 'Decor' : 'Monument', stamp)
    }
  }

  function findSpot(prefab: PlacedPrefab, rule: WorldRule, chance: () => number, digs: number): Spot | null {
    const { data } = rule
    const filter = spotFilter(data.Filter)
    filter.not |= data.BlendTopologyNot ?? 0
    // What was there first stays whole.
    const keepsOff = (data.BlendTopologyNot ?? 0) | (NATURE.test(data.ResourceFolder) ? 0 : T.River | T.Road | T.Rail)
    const step = Math.max(1, Math.round(9 / ground.cell))
    const candidates: number[] = []
    const topology = grids.topology.data
    const reach = reachOf(prefab)
    const edge = size / 2 - Math.min(reach, 150) - 20
    // The strictest first. A map without room for everything still gets most of it.
    for (const [spacing, isLoose] of [[1, false], [0.5, false], [0.25, false], [0.5, true]] as const) {
      candidates.length = 0
      for (let z = Math.floor(step / 2); z < ground.res; z += step) {
        for (let x = Math.floor(step / 2); x < ground.res; x += step) {
          const i = z * ground.res + x
          if (!ground.suitsCell(i, filter)) continue
          const tier = (topology[i] >> TIER_SHIFT) & 7
          const near = isLoose ? prefab.tier | (prefab.tier << 1) | ((prefab.tier & 7) >> 1) : prefab.tier
          if (!(tier & near)) continue
          candidates.push(i)
        }
      }
      if (!candidates.length) continue
      const turns = prefab.swims || prefab.filters.length ? 8 : 2
      let best: Spot | null = null
      let bestFar = -1
      let found = 0
      const tries = Math.min(candidates.length, 2600)
      for (let k = 0; k < tries && found < 10; k++) {
        const pick = k + Math.floor(chance() * (candidates.length - k))
        ;[candidates[k], candidates[pick]] = [candidates[pick], candidates[k]]
        const [x, z] = ground.middleOf(candidates[k])
        if (Math.abs(x) > edge || Math.abs(z) > edge) continue
        const far = roomAt(x, z, reach, rule, prefab, spacing)
        if (far < 0) continue
        const spot = turned(prefab, x, z, rule, turns, chance)
        if (!spot || (reach > 0 && ground.topologiesNear(x, z, Math.max(reach * 0.92, digs)) & keepsOff)) continue
        found++
        if (far > bestFar) [best, bestFar] = [spot, far]
      }
      if (best) return best
    }
    return null
  }

  /** The distance to the nearest of its kind, or -1 without room. */
  function roomAt(x: number, z: number, reach: number, rule: WorldRule, prefab: PlacedPrefab, spacing: number) {
    let nearest = 1e6
    for (const other of places) {
      const far = Math.hypot(other.spot.position[0] - x, other.spot.position[2] - z)
      const gap = (reach + other.reach) * 0.86
      const isAlike = other.rule === rule
      if (far < gap || far < reach + other.reach + (rule.data.MinDistanceDifferentType ?? 0) * spacing * 0.5) return -1
      if (isAlike && far < (other.prefab === prefab ? 1.6 : 1) * (rule.data.MinDistanceSameType ?? 0) * spacing * Math.min(1, size / 4500)) return -1
      if (isAlike) nearest = Math.min(nearest, far)
    }
    return nearest
  }

  function reachOf(prefab: PlacedPrefab) {
    // Mountains only say where they touch the ground.
    return prefab.reach || prefab.anchors.reduce((most, { at }) => Math.max(most, Math.hypot(at[0], at[2])), 0)
  }

  /** Tries ways to turn it. What faces the sea starts from the way the shore falls off. */
  function turned(prefab: PlacedPrefab, x: number, z: number, rule: WorldRule, turns: number, chance: () => number) {
    const spotRule = { filter: { ...spotFilter(rule.data.Filter), splat: -1 }, anchorMode: ANCHORS.middle, filterMode: 1 }
    let start = chance() * 360
    if (prefab.align?.gradient) {
      const [nx, , nz] = ground.normalAt(x, z)
      start = (Math.atan2(nx, nz) * 180) / Math.PI
    }
    for (let k = 0; k < turns; k++) {
      const turn = prefab.align?.gradient ? start + ((k + 1) >> 1) * (k % 2 ? 1 : -1) * 14 : start + (k * 360) / turns
      const spot = fit(ground, prefab, x, z, spotRule, chance, { stance: standing(turn) })
      if (spot) return spot
    }
    return null
  }

  async function build(prefab: PlacedPrefab, rule: WorldRule, spot: Spot, category: string, stamp?: PrefabStamp | null) {
    const { position: [x, y, z], stance } = spot
    stamp ??= await stampOf(prefab.path)
    if (stamp) ground.stamp(stamp, x, y, z, turnOf(stance))
    settleIn(ground, prefab, spot)
    const reach = reachOf(prefab)
    if (!NATURE.test(rule.data.ResourceFolder ?? '')) ground.block(x, z, reach * 0.55)
    places.push({ prefab, rule, spot, reach, links: prefab.links.map(({ type, at }) => ({ type, at: carry(stance, at).map((v, i) => v + spot.position[i]) as Vec3 })) })
    put(prefab, spot, category)
  }

  async function placeOffshore(rule: WorldRule) {
    const { data } = rule
    const chance = random(rule)
    const { res, cell } = travel
    const toLand = distances(res, cell, (i) => travel.heights[i] > 0)
    const cells: number[] = []
    const margin = 90 / cell
    toLand.forEach((far, i) => {
      const [x, z] = [i % res, Math.floor(i / res)]
      if (far >= data.MinDistanceFromTerrain && far <= data.MaxDistanceFromTerrain + 60 && Math.min(x, z, res - 1 - x, res - 1 - z) > margin) cells.push(i)
    })
    shuffle(cells, chance)
    const used: Flat[] = []
    for (const prefab of prefabsOf(data.ResourceFolder, rule).sort((a, b) => b.priority - a.priority)) {
      for (const i of cells.slice(0, 900)) {
        const [x, z] = travel.middleOf(i)
        if (used.some((p) => Math.hypot(p[0] - x, p[1] - z) < Math.min(data.DistanceBetweenMonuments, size * 0.35))) continue
        const spot: Spot = { position: [x, 0, z], stance: standing(chance() * 360), scale: [1, 1, 1] }
        used.push([x, z])
        await build(prefab, rule, spot, 'Monument')
        break
      }
    }
  }

  // ---------- Rivers ----------

  function makeRivers() {
    travel.look()
    const next = travel.drains()
    const { heights, toSea, bits } = travel
    const chance = randomFrom(seed + 31)
    const sources: number[] = []
    for (let i = 0; i < heights.length; i++) {
      if (next[i] >= 0 && toSea[i] > 380 && heights[i] > 14 && heights[i] < 130 && !(bits[i] & (T.Cliff | T.Monument)) && chance() < 0.06) sources.push(i)
    }
    // Far inland first: those make the longest rivers.
    const scored = sources.map((i) => ({ i, score: toSea[i] * (0.6 + chance() * 0.6) })).sort((a, b) => b.score - a.score)
    const most = Math.max(1, Math.round((size / 1000) ** 2 / 4.2))
    const taken: Flat[] = []
    let count = 0
    for (const { i } of scored) {
      if (count >= most) break
      const cells = [i]
      while (next[cells.at(-1)!] >= 0 && cells.length < 4000) cells.push(next[cells.at(-1)!])
      const points = cells.map((c) => travel.middleOf(c))
      if (points.length < 25 || points.some(([x, z], k) => k % 4 === 0 && taken.some((p) => Math.hypot(p[0] - x, p[1] - z) < 260))) continue
      let nodes = evenly(travel.line(cells, undefined, undefined, 10).map(([x, , z]) => [x, ground.heightAt(x, z), z] as Vec3), NODE_GAP)
      nodes = settle(nodes, (x, z) => ground.heightAt(x, z), 'river')
      // Not through a mountain.
      if (nodes.some(([x, y, z]) => ground.heightAt(x, z) - y > 26) || lengthOf(nodes) < 350) continue
      const path: FilePath = { ...ROUTES.river.settings, name: `River ${count}`, nodes }
      // Nor through what stands or lies next to where it gets wide.
      const total = lengthOf(nodes)
      if (nodes.some(([x, , z], k) => k % 4 === 0 && ground.topologiesNear(x, z, radiusAt(path, k * NODE_GAP, total) + 8) & (T.Monument | T.Lake))) continue
      count++
      applyRoadbed(ground, path, EVERY)
      paths.push(path)
      taken.push(...points.filter((_, k) => k % 6 === 0))
    }
    travel.look()
  }

  // ---------- Roads and tracks ----------

  /** Around the island and back, somewhere between its middle and the coast. */
  function makeRing(way: 'road' | 'rail', at: number): number[] | null {
    const { res, toSea, heights, bits } = travel
    let [mx, mz, count] = [0, 0, 0]
    for (let i = 0; i < heights.length; i += 3) {
      if (!(bits[i] & T.Mainland)) continue
      mx += i % res
      mz += Math.floor(i / res)
      count++
    }
    if (count < 200) return null
    mx /= count
    mz /= count
    const stops: number[] = []
    const corners = 14
    for (let k = 0; k < corners; k++) {
      const angle = (k / corners) * Math.PI * 2
      let far = 0
      for (let r = 4; r < res; r += 2) {
        const [x, z] = [Math.round(mx + Math.cos(angle) * r), Math.round(mz + Math.sin(angle) * r)]
        if (x < 1 || z < 1 || x >= res - 1 || z >= res - 1) break
        if (bits[z * res + x] & T.Mainland) far = r
      }
      let best = -1
      let bestScore = Infinity
      // The easiest land near where it should come by.
      for (let part = at - 0.14; part <= at + 0.14; part += 0.035) {
        const [x, z] = [Math.round(mx + Math.cos(angle) * far * part), Math.round(mz + Math.sin(angle) * far * part)]
        const i = z * res + x
        if (!(bits[i] & T.Mainland) || toSea[i] < 90 || bits[i] & (T.Monument | T.Lake | T.Cliff | T.River)) continue
        const score = ground.slopeAt(...travel.middleOf(i)) + Math.abs(part - at) * 60 + Math.max(0, heights[i] - 60) * 0.3
        if (score < bestScore) [best, bestScore] = [i, score]
      }
      if (best >= 0) stops.push(best)
    }
    if (stops.length < 5) return null
    let loop: number[] | null = around(way, stops)
    // Halfway between the stops is where the line wanted to be anyway. Going from there to there leaves out the detours the stops were.
    for (let pass = 0; loop && pass < 3; pass++) {
      const { length } = loop
      const count = corners - pass * 2
      const next = around(way, Array.from({ length: count }, (_, k) => loop![Math.floor(((k + 0.5) * length) / count)]))
      if (!next) break
      loop = travel.shorten(next, 4, 12)
    }
    if (!loop || loop.length < 100) return null
    // Mountains sometimes only leave the way there and back, which isn't worth a ring.
    let area = 0
    for (let i = 1; i < loop.length; i++) {
      const [a, b] = [travel.middleOf(loop[i - 1]), travel.middleOf(loop[i])]
      area += (a[0] * b[1] - b[0] * a[1]) / 2
    }
    if (Math.abs(area) < count * 3 * travel.cell ** 2 * 0.12) return null
    return loop
  }

  /** Through all of the stops and back to the first. */
  function around(way: 'road' | 'rail', stops: number[]): number[] | null {
    const loop: number[] = []
    const used = new Set<number>()
    let current = stops[0]
    for (let k = 1; k <= stops.length; k++) {
      const goal = stops[k % stops.length]
      const line = travel.find(way, travel.middleOf(current), (i) => i === goal, 60000, (i) => (used.has(i) ? 6 : 1))
      // A stop that can't be reached is passed by, unless it is the way home.
      if (!line) {
        if (k === stops.length) return null
        continue
      }
      line.forEach((i) => used.add(i))
      loop.push(...(loop.length ? line.slice(1) : line))
      current = goal
    }
    return loop
  }

  function makeRails() {
    travel.look()
    const loop = makeRing('rail', 0.5)
    if (!loop) return
    const points = travel.line(loop, undefined, undefined, 40)
    const flat = smoothLine(withoutSpikes(points), true)
    flat[flat.length - 1] = [...flat[0]]
    const ring: FilePath = { ...ROUTES.rail.settings, name: 'Rail 0', nodes: settle(flat, (x, z) => ground.heightAt(x, z), 'rail') }
    // Trains don't climb.
    if (ring.nodes.some((n, i) => i > 3 && Math.abs(n[1] - ring.nodes[i - 4][1]) > NODE_GAP * 4 * 0.16)) return
    applyRoadbed(ground, ring, EVERY)
    paths.push(ring)
    let count = 1
    for (const place of places) {
      for (const link of place.links.filter((x) => x.type === RAIL)) {
        const start: Flat = [link.at[0], link.at[2]]
        const near = new Map(ring.nodes.map((n, i) => [travel.indexAt(n[0], n[2]), i]))
        const line = travel.find('rail', start, (i) => near.has(i), 9000)
        if (!line) continue
        const at = near.get(line.at(-1)!)!
        // Trains can only turn onto tracks that run the same way for a while.
        const cells = travel.line(line, start, undefined, 24)
        const before = cells.at(-2) ?? cells[0]
        const after = ring.nodes[(at + 4) % (ring.nodes.length - 1)]
        const ahead = (after[0] - ring.nodes[at][0]) * (ring.nodes[at][0] - before[0]) + (after[2] - ring.nodes[at][2]) * (ring.nodes[at][2] - before[2]) >= 0 ? 1 : -1
        const around = ring.nodes.length - 1
        const join = [7, 11].map((k) => ring.nodes[(at + k * ahead + around * 4) % around])
        const nodes = smoothLine([...cells.slice(0, Math.max(2, cells.length - 4)), ...join].map(([x, , z]) => [x, 0, z] as Vec3), false)
        const path: FilePath = { ...ROUTES.rail.settings, name: `Rail ${count++}`, hierarchy: 1, start: true, nodes: hang(nodes, 60, link.at[1], join[1][1]) }
        applyRoadbed(ground, path, EVERY)
        paths.push(path)
      }
    }
    travel.look()
  }

  /** Heights along a line that keep to its two ends, and to rails it crosses. */
  function hang(nodes: Vec3[], passes: number, first = ground.heightAt(nodes[0][0], nodes[0][2]), last = ground.heightAt(nodes.at(-1)![0], nodes.at(-1)![2])): Vec3[] {
    let heights = nodes.map(([x, , z]) => Math.max(1.2, ground.heightAt(x, z)))
    heights[0] = first
    heights[heights.length - 1] = last
    const fixed = nodes.map(([x, , z], i) => i === 0 || i === nodes.length - 1 || !!(ground.topologyAt(x, z) & (T.Rail | T.Monument)))
    for (let pass = 0; pass < passes; pass++) heights = heights.map((h, i) => (fixed[i] ? h : (heights[i - 1] + h * 2 + heights[i + 1]) / 4))
    return nodes.map(([x, , z], i) => [x, heights[i], z])
  }

  function makeRoads(hasRing: boolean, roadside: WorldRule | undefined) {
    travel.look()
    /** Cells with a road on them, and the point of the road that is there. */
    const network = new Map<number, Vec3>()
    const roads: { kind: 'ring' | 'road' | 'trail'; nodes: Vec3[] }[] = []
    const join = (kind: 'ring' | 'road' | 'trail', nodes: Vec3[]) => {
      roads.push({ kind, nodes })
      for (const node of nodes) network.set(travel.indexAt(node[0], node[2]), node)
    }
    if (hasRing) {
      const loop = makeRing('road', 0.68)
      if (loop) {
        const nodes = smoothLine(withoutSpikes(travel.line(loop, undefined, undefined, 14)), true)
        nodes[nodes.length - 1] = [...nodes[0]]
        join('ring', nodes)
      }
    }
    const middle = (x: Place) => Math.hypot(x.spot.position[0], x.spot.position[2])
    for (const [type, kind] of [[ROAD, 'road'], [TRAIL, 'trail']] as const) {
      const from = places.filter((x) => x.links.some((l) => l.type === type)).sort((a, b) => middle(a) - middle(b))
      // Without a ring the first two places give the rest something to join.
      if (!network.size && from.length) {
        const link = from[0].links.find((x) => x.type === type)!
        network.set(travel.indexAt(link.at[0], link.at[2]), link.at)
      }
      const chance = randomFrom(seed + 77 + type)
      for (const [turn, place] of [...from.map((x) => [0, x] as const), ...from.map((x) => [1, x] as const)]) {
        const links = place.links.filter((x) => x.type === type)
        const link = turn ? links[1] : links[0]
        // A second way out for some of them.
        if (!link || (turn && chance() < 0.45)) continue
        const start: Flat = [link.at[0], link.at[2]]
        const own = travel.indexAt(...start)
        if (network.has(own) && network.get(own) !== link.at && !turn) continue
        const others = turn ? (i: number) => network.has(i) && Math.hypot(travel.middleOf(i)[0] - start[0], travel.middleOf(i)[1] - start[1]) > 60 : (i: number) => network.has(i)
        const line = travel.find(kind, start, others, turn ? 1600 : 26000)
        if (!line || line.length < 3) continue
        const end = network.get(line.at(-1)!)!
        const nodes = smoothLine(travel.line(line, start, [end[0], end[2]], kind === 'trail' ? 3 : 7), false)
        nodes[0] = [...link.at]
        if (lengthOf(nodes) > 25) join(kind, nodes)
      }
    }
    pending = { roads, roadside }
  }

  /** Gas stations and the like stand in the middle of a road, which goes through them. Then the land is fitted to all of it. */
  async function finishRoads() {
    if (!pending) return
    const { roads, roadside } = pending
    if (roadside && parts.monuments) await placeRoadside(roadside, roads)
    const order = { ring: 0, road: 1, trail: 2 }
    roads.sort((a, b) => order[a.kind] - order[b.kind])
    let count = 0
    for (const { kind, nodes } of roads) {
      const isRing = kind === 'ring'
      // Without heights yet: an end that has its own would pull the points around it together.
      const even = isRing ? nodes : evenly(nodes.map(([x, , z]) => [x, 0, z] as Vec3), NODE_GAP)
      const hung = isRing ? settle(even, (x, z) => ground.heightAt(x, z), 'ring') : hang(even, kind === 'road' ? 22 : 7)
      const path: FilePath = { ...ROUTES[kind].settings, name: `Road ${count++}`, nodes: hung }
      applyRoadbed(ground, path, EVERY)
      paths.push(path)
    }
    travel.look()
  }

  async function placeRoadside(rule: WorldRule, roads: { kind: 'ring' | 'road' | 'trail'; nodes: Vec3[] }[]) {
    const { data } = rule
    const chance = random(rule)
    const filter = spotFilter(data.Filter)
    const list = prefabsOf(data.ResourceFolder, rule).flatMap((x) => Array.from({ length: Math.max(1, Math.round(x.count)) }, () => x))
    shuffle(list, chance)
    list.sort((a, b) => b.priority - a.priority)
    for (const prefab of list) {
      const ends = prefab.links.filter((x) => x.type === ROAD)
      if (ends.length < 2) continue
      const [a, b] = ends.map((x) => x.at)
      const long = Math.hypot(b[0] - a[0], b[2] - a[2])
      const steps = Math.max(2, Math.round(long / NODE_GAP))
      const lean = Math.atan2(b[0] - a[0], b[2] - a[2])
      let best = null as { road: number; at: number; spot: Spot; far: number; isBack: boolean } | null
      // Every straight enough piece of road, first those with a lot of room around them.
      for (const spacing of [1, 0.5, 0]) {
        for (const [road, { kind, nodes }] of roads.entries()) {
          // The ring stays whole: the travelling vendor needs it.
          if (kind !== 'road') continue
          for (let at = 3; at < nodes.length - steps - 3; at += 2) {
            const [from, to] = [nodes[at], nodes[at + steps]]
            if (Math.hypot(to[0] - from[0], to[2] - from[2]) < long * 0.92) continue
            const isBack = chance() < 0.5
            const [p, q] = isBack ? [to, from] : [from, to]
            const stance = standing(((Math.atan2(q[0] - p[0], q[2] - p[2]) - lean) * 180) / Math.PI)
            const half = carry(stance, [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2])
            const [x, z] = [(p[0] + q[0]) / 2 - half[0], (p[2] + q[2]) / 2 - half[2]]
            if (!ground.suits(x, z, filter)) continue
            const far = roomAt(x, z, prefab.reach, rule, prefab, spacing)
            if (far < 0 || (best && best.far >= far)) continue
            const spot = fit(ground, prefab, x, z, { filter, anchorMode: ANCHORS.middle, filterMode: 1 }, chance, { stance })
            if (spot) best = { road, at, spot, far, isBack }
          }
        }
        if (best) break
      }
      if (!best) continue
      const { road, at, spot, isBack } = best
      const { nodes } = roads[road]
      await build(prefab, rule, spot, 'Monument')
      const [first, second] = ends.map((x) => carry(spot.stance, x.at).map((v, i) => v + spot.position[i]) as Vec3)
      const [near, far] = isBack ? [second, first] : [first, second]
      roads.splice(road, 1, { kind: 'road', nodes: [...nodes.slice(0, at), near] }, { kind: 'road', nodes: [far, ...nodes.slice(at + steps + 1)] })
    }
  }

  // ---------- Power ----------

  function makePower(rule: WorldRule, ends: WorldRule | undefined) {
    travel.look()
    const from = places.filter((x) => x.links.some((l) => l.type === POWER))
    const chance = random(rule)
    const piece = rule.data.Path?.[0]
    const towers = piece ? prefabsOf(piece.Folder, rule) : []
    const plain = towers.filter((x) => !/platform/.test(x.path))
    const platforms = towers.filter((x) => /platform/.test(x.path))
    const known = new Set<string>()
    const substations: { prefab: PlacedPrefab; spot: Spot; name: string }[] = []
    let count = 0
    for (const place of from) {
      const near = from.filter((x) => x !== place).sort((a, b) => apart(a, place) - apart(b, place)).slice(0, 2)
      for (const other of near) {
        const key = [place, other].map((x) => from.indexOf(x)).sort((a, b) => a - b).join()
        if (known.has(key) || apart(place, other) > 1500) continue
        known.add(key)
        const [a, b] = [place, other].map((x) => x.links.find((l) => l.type === POWER)!.at)
        const goal = travel.indexAt(b[0], b[2])
        const line = travel.find('power', [a[0], a[2]], (i) => i === goal, 9000)
        if (!line) continue
        const nodes = evenly(travel.line(line, [a[0], a[2]], [b[0], b[2]], 30).map(([x, , z]) => [x, ground.heightAt(x, z), z] as Vec3), 10)
        if (nodes.length < 10) continue
        const name = `Powerline ${count++}`
        paths.push({ name, spline: false, start: true, end: true, width: 0, innerPadding: 0, outerPadding: 0, innerFade: 0, outerFade: 0, randomScale: 0, meshOffset: 0, terrainOffset: 0, splat: 0, topology: 0, hierarchy: 0, nodes })
        const filter = spotFilter(piece?.Filter)
        const step = Math.max(2, Math.round((piece?.Distance ?? 75) / 10))
        let since = 0
        for (let k = step; towers.length && k < nodes.length - 3; k += step) {
          const [x, , z] = nodes[k]
          if (!ground.suits(x, z, filter)) continue
          const [p, q] = [nodes[k - 1], nodes[k + 1]]
          const stance = standing((Math.atan2(q[0] - p[0], q[2] - p[2]) * 180) / Math.PI)
          const group = since++ % 3 === 0 && platforms.length ? platforms : plain.length ? plain : towers
          const prefab = pick(group, chance)
          const spot = fit(ground, prefab, x, z, { filter, anchorMode: ANCHORS.middle, filterMode: 1 }, chance, { stance })
          if (!spot) continue
          settleIn(ground, prefab, spot)
          put(prefab, spot, name)
        }
        for (const [list, k] of [[ends?.data.Start, 0], [ends?.data.End, nodes.length - 1]] as const) {
          for (const item of (list as any[]) ?? []) {
            const prefab = pick(prefabsOf(item.Folder, ends!), chance)
            if (!prefab) continue
            // Next to the line, where there is room for it.
            for (let step = k ? -3 : 3, tries = 0; tries < 10; tries++, step += k ? -1 : 1) {
              const [x, , z] = nodes[Math.min(nodes.length - 1, Math.max(0, k + step))]
              if (!ground.suits(x, z, spotFilter(item.Filter)) || roomAt(x, z, prefab.reach || 40, ends!, prefab, 0) < 0) continue
              const spot = fit(ground, prefab, x, z, { filter: spotFilter(item.Filter), anchorMode: ANCHORS.middle, filterMode: 1 }, chance, { stance: standing(chance() * 360) })
              if (!spot) continue
              substations.push({ prefab, spot, name })
              break
            }
          }
        }
      }
    }
    for (const { prefab, spot, name } of substations) {
      if (roomAt(spot.position[0], spot.position[2], prefab.reach || 40, ends!, prefab, 0) < 0) continue
      settleIn(ground, prefab, spot)
      places.push({ prefab, rule: ends!, spot, reach: prefab.reach || 40, links: [] })
      ground.block(spot.position[0], spot.position[2], (prefab.reach || 40) * 0.6)
      put(prefab, spot, name)
    }
  }

  // ---------- Next to roads and rivers ----------

  function alongRoads(rule: WorldRule) {
    const chance = random(rule)
    for (const path of paths) {
      if (!path.name.startsWith('Road ') || path.hierarchy > 1) continue
      const { nodes, name } = path
      const long = lengthOf(nodes)
      for (const item of rule.data.Side ?? []) {
        const list = prefabsOf(item.Folder, rule)
        const filter = spotFilter(item.Filter)
        const sides = item.Side === 1 ? [-1] : item.Side === 2 ? [1] : [chance() < 0.5 ? 1 : -1]
        const gap = item.Distance / Math.max(0.05, item.Density)
        for (const side of sides) {
          // Poles stay on one side, or their wires would cross the road all the time.
          for (let along = gap * 0.5; along < long; along += gap) {
            const k = Math.min(nodes.length - 2, Math.max(1, Math.round((along / long) * (nodes.length - 1))))
            const way = item.Density < 1 && chance() < 0.5 ? -side : side
            beside(list, filter, path, k, way, item, name, chance)
          }
        }
      }
      for (const [list, isEnd] of [[rule.data.Start, false], [rule.data.End, true]] as const) {
        for (const item of (list as any[]) ?? []) {
          // At every other road, or each junction would have a stop.
          if (chance() < 0.45 || path.hierarchy === 0 || nodes.length < 6) continue
          const k = isEnd ? nodes.length - 3 : 2
          for (const side of chance() < 0.5 ? [1, -1] : [-1, 1]) {
            if (beside(prefabsOf(item.Folder, rule), spotFilter(item.Filter), path, k, side, item, name, chance, true)) break
          }
        }
      }
    }
  }

  function beside(list: PlacedPrefab[], filter: ReturnType<typeof spotFilter>, path: FilePath, k: number, side: number, item: any, name: string, chance: () => number, facesRoad = false) {
    const prefab = pick(list, chance)
    if (!prefab) return false
    const { nodes } = path
    const [a, b, c] = [nodes[k - 1], nodes[k], nodes[k + 1] ?? nodes[k]]
    const far = Math.hypot(c[0] - a[0], c[2] - a[2]) || 1
    const [fx, fz] = [(c[0] - a[0]) / far, (c[2] - a[2]) / far]
    const [rx, rz] = [fz * side, -fx * side]
    const out = path.width / 2 + (item.Offset ?? 0) + 1
    const [x, z] = [b[0] + rx * out, b[2] + rz * out]
    if (!ground.suits(x, z, filter)) return false
    let stance: Stance
    if (item.Alignment === 1) stance = standing((Math.atan2(fx, fz) * 180) / Math.PI)
    else if (facesRoad || item.Alignment !== 3) stance = standing((Math.atan2(-rx, -rz) * 180) / Math.PI)
    else stance = looking([-rx, 0, -rz], ground.normalAt(x, z))
    const spot = fit(ground, prefab, x, z, { filter, anchorMode: ANCHORS.middle, filterMode: 1 }, chance, { stance })
    if (!spot) return false
    if (facesRoad) {
      const reach = reachOf(prefab)
      if (reach > 12 && roomAt(x, z, reach, rules[0], prefab, 0) < 0) return false
    }
    settleIn(ground, prefab, spot)
    put(prefab, spot, name)
    return true
  }

  function alongRivers(rule: WorldRule) {
    const chance = random(rule)
    for (const { name, nodes } of paths.filter((x) => x.name.startsWith('River'))) {
      const place = (item: any, [x, y, z]: Vec3, next: Vec3, follows: boolean) => {
        const prefab = pick(prefabsOf(item.Folder, rule), chance)
        if (!prefab) return
        const front: Vec3 = [next[0] - x, next[1] - y, next[2] - z]
        const spot: Spot = { position: [x, y, z], stance: follows ? looking(front, [0, 1, 0]) : standing(0), scale: [1, 1, 1] }
        settleIn(ground, prefab, spot)
        put(prefab, spot, name)
      }
      for (const item of rule.data.Start ?? []) place(item, nodes[0], [nodes[2][0], nodes[0][1], nodes[2][2]], true)
      for (const item of rule.data.End ?? []) place(item, nodes.at(-1)!, nodes.at(-1)!.map((v, i) => v * 2 - nodes.at(-3)![i]) as Vec3, true)
      for (const item of rule.data.Path ?? []) {
        const even = evenly(nodes, item.Distance || 10)
        for (let i = 1; i < even.length - 1; i++) place(item, [even[i][0], even[i][1] - 1, even[i][2]], even[i + 1], false)
      }
    }
  }

  // ---------- Rocks and cliffs ----------

  function scatter(rule: WorldRule) {
    const { data } = rule
    const chance = random(rule)
    const list = prefabsOf(data.ResourceFolder, rule)
    if (!list.length) return
    const filter = spotFilter(data.Filter)
    const spotRule = { filter, anchorMode: data.AnchorMode ?? 0, filterMode: data.FilterMode === -1 ? EVERYWHERE : data.FilterMode ?? 1 }
    const attempt = (x: number, z: number) => {
      const suit = ground.suits(x, z, filter)
      if (!suit || (suit < 1 && chance() > suit)) return
      const prefab = pick(list, chance)
      const spot = fit(ground, prefab, x, z, spotRule, chance, prefab.rotate || prefab.align?.gradient ? {} : { stance: prefab.align ? undefined : standing(chance() * 360) })
      if (!spot) return
      settleIn(ground, prefab, spot)
      put(prefab, spot, 'Decor')
    }
    if (data.ObjectDensity) {
      const noise = data.Cluster ? new Noise(seed ^ prefabId(rule.name)) : null
      const tries = Math.round(data.ObjectDensity * (size / 1000) ** 2)
      for (let k = 0; k < tries; k++) {
        const x = (chance() - 0.5) * size
        const z = (chance() - 0.5) * size
        if (noise) {
          const { Octaves, Frequency, Amplitude, Offset } = data.Cluster
          const value = noise.layers((x / size) * Frequency * 10, (z / size) * Frequency * 10, Octaves) * Amplitude + Offset
          if (chance() > value) continue
        }
        attempt(x, z)
      }
      return
    }
    // Every so many metres. Cells the rule rules out aren't worth more than one look.
    const gap = data.ObjectDistance
    const cells: number[] = []
    const count = ground.res * ground.res
    const each = (ground.cell / gap) ** 2
    if (each >= 0.2) {
      for (let i = 0; i < count; i++) if (ground.suitsCell(i, filter)) cells.push(i)
      shuffle(cells, chance)
      for (const i of cells) {
        if (ground.blocked[i]) continue
        const [x, z] = ground.middleOf(i)
        for (let n = Math.floor(each + chance()); n > 0; n--) attempt(x + (chance() - 0.5) * ground.cell, z + (chance() - 0.5) * ground.cell)
      }
      return
    }
    const dither = data.ObjectDithering ?? 0
    for (let z = gap / 2 - size / 2; z < size / 2; z += gap) {
      for (let x = gap / 2 - size / 2; x < size / 2; x += gap) attempt(x + (chance() - 0.5) * 2 * dither, z + (chance() - 0.5) * 2 * dither)
    }
  }

  /** Coastal cliffs stand in rows, each fitted to the end of the one before. */
  function placeCliffRows(rule: WorldRule) {
    const { data } = rule
    const chance = random(rule)
    const list = prefabsOf(data.ResourceFolder, rule).filter((x) => x.sockets.length === 2)
    const filter = spotFilter(data.Filter)
    if (!list.length) return
    const cells: number[] = []
    for (let i = 0; i < ground.res * ground.res; i++) if (ground.suitsCell(i, filter)) cells.push(i)
    shuffle(cells, chance)
    const socket = (prefab: PlacedPrefab, isMale: boolean) => prefab.sockets.find((x) => x.isMale === isMale)!.at
    const isGood = (x: number, z: number, cutoff: number) => {
      const height = ground.heightAt(x, z)
      return height >= data.MinTerrainHeight && height <= data.MaxTerrainHeight && ground.slopeAt(x, z) >= cutoff
    }
    let rows = 0
    for (const i of cells.slice(0, data.RetryMultiplier * data.TargetCount)) {
      if (rows >= data.TargetCount) break
      const [x, z] = ground.middleOf(i)
      if (!isGood(x, z, data.CutoffSlopeInitial)) continue
      const [nx, , nz] = ground.normalAt(x, z)
      const turn = (Math.atan2(nx, nz) * 180) / Math.PI
      const prefab = pick(list, chance)
      const first = fit(ground, prefab, x, z, { filter, anchorMode: data.AnchorModeInitial, filterMode: data.FilterModeInitial }, chance, { stance: standing(turn) })
      if (!first) continue
      const row = [{ prefab, spot: first }]
      for (const isMale of [true, false]) {
        let last = row[0]
        let lastTurn = turn
        for (let n = 0; n < 6; n++) {
          const end = carry(last.spot.stance, socket(last.prefab, isMale), last.spot.scale).map((v, k) => v + last.spot.position[k])
          const next = pick(list, chance)
          let best: { spot: Spot; turn: number; slope: number } | null = null
          for (let by = -30; by <= 30; by += 10) {
            const stance = standing(lastTurn + by)
            const own = carry(stance, socket(next, !isMale))
            const [px, pz] = [end[0] - own[0], end[2] - own[2]]
            if (!isGood(px, pz, data.CutoffSlopeRepeat) || !ground.suits(px, pz, filter)) continue
            const slope = ground.slopeAt(px, pz)
            if (best && best.slope >= slope) continue
            const spot = fit(ground, next, px, pz, { filter, anchorMode: data.AnchorModeRepeat, filterMode: data.FilterModeRepeat }, chance, { stance, y: last.spot.position[1] })
            if (spot) best = { spot, turn: lastTurn + by, slope }
          }
          if (!best) break
          last = { prefab: next, spot: best.spot }
          lastTurn = best.turn
          row.push(last)
        }
      }
      if (row.length < 2) continue
      rows++
      for (const x of row) {
        settleIn(ground, x.prefab, x.spot)
        put(x.prefab, x.spot, 'Decor')
      }
    }
  }
}

const EVERY = { shape: true, ground: true, topology: true }
const apart = (a: Place, b: Place) => flatDistance(a.spot.position, b.spot.position)
const turnOf = ({ front }: Stance) => (Math.atan2(front[0], front[2]) * 180) / Math.PI
const pick = <X>(list: X[], chance: () => number) => list[Math.floor(chance() * list.length)]

function shuffle<X>(list: X[], chance: () => number) {
  for (let i = list.length - 1; i > 0; i--) {
    const k = Math.floor(chance() * (i + 1))
    ;[list[i], list[k]] = [list[k], list[i]]
  }
}

/** Objects in the flat arrays a map file has. */
class ObjectList {
  private readonly ids: number[] = []
  private readonly places: number[] = []
  private readonly category: number[] = []
  private readonly categories: string[] = []

  get count() {
    return this.ids.length
  }

  add(path: string, category: string, position: Vec3, rotation: Vec3, scale: Vec3) {
    this.addId(prefabId(path), category, position, rotation, scale)
  }

  addId(id: number, category: string, position: Vec3, rotation: Vec3, scale: Vec3) {
    let at = this.categories.indexOf(category)
    if (at < 0) at = this.categories.push(category) - 1
    this.ids.push(id)
    this.places.push(...position, ...rotation, ...scale)
    this.category.push(at)
  }

  finish(): FileObjects {
    return { count: this.ids.length, ids: Uint32Array.from(this.ids), places: Float32Array.from(this.places), category: Uint16Array.from(this.category), categories: this.categories }
  }
}

/** A ring that nowhere goes somewhere only to come straight back. */
function withoutSpikes(ring: Vec3[]) {
  const out = ring.slice()
  for (let i = 0; i < out.length && out.length > 8; i++) {
    const [a, b, c] = [out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]]
    const [ax, az, bx, bz] = [b[0] - a[0], b[2] - a[2], c[0] - b[0], c[2] - b[2]]
    if (ax * bx + az * bz >= -0.1 * Math.hypot(ax, az) * Math.hypot(bx, bz) && Math.hypot(ax, az) > 0.5) continue
    out.splice(i, 1)
    i = Math.max(-1, i - 3)
  }
  return out
}
