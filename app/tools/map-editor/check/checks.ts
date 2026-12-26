import type { PrefabStamp } from '../../rust-files/world-rules'
import type { AssetClient } from '../../rust-files/client'
import type { Vec3 } from '../format/world-file'
import { digsAsFarAs } from '../generate/ground'
import type { MapDocument } from '../model/document'
import { heightOf } from '../model/grids'
import { T } from '../model/layers'
import type { MapObject } from '../model/objects'
import { type Prefabs, readableName } from '../model/prefabs'
import { flatDistance, isLoop, lengthOf, routeKind, routeLabel } from '../model/routes'
import { doesNothing, isCrossed, outlineOf, zonesIn } from '../model/zones'
import { findSeaFaults, measured, mendSea } from '../terrain/coast'
import { applyRoadbed } from '../terrain/roadbed'
import { findCulprits } from './culprits'
import { footingOf, layTopology, shapeLand } from './footing'
import { findInTheWay } from './on-roads'
import { checkPuzzles } from './puzzles'
import { checkRustEdit } from './rustedit'
import { seaAround } from './sea'
import { addTopology } from './topology'
import { doubledIn, findGaps, withoutDoubled } from './tracks'

export interface Finding {
  id: string
  /** Keeps a server from working, is worth a look, or is only good to know. */
  level: 'bad' | 'warn' | 'info'
  title: string
  text: string
  /** Above all others, however serious they are: it is about the whole map. */
  isFirst?: boolean
  /** The objects it is about, or places on the map. */
  keys?: number[]
  places?: Vec3[]
  fix?: { name: string; run: () => void | Promise<void> }
  /** What it is made up of, under headings. */
  lists?: { title: string; isGood: boolean; rows: { text: string; count?: number; keys?: number[] }[] }[]
}

export interface CheckSource {
  document: MapDocument
  prefabs: Prefabs
  client: AssetClient | null
  /** Lets the page draw when it had to wait for long enough. Throws when nobody wants to know any more. */
  breathe: () => Promise<void> | undefined
  onFinding: (finding: Finding) => void
  onPart: (text: string, part: number) => void
}

/** Stands in the sea on purpose. */
const AT_SEA = /oilrig|oil_rig|underwater|harbor|ferry|fishing_village|lighthouse|offshore|water_treatment|swamp|ghostship|iceberg|deepsea|floating/
/** More than this and joining takes players long (objects). */
const MANY = 120_000
/** Cells looked at in one go. */
const ROW = 16_384

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
/** "Gas station, Harbor and 3 more" */
function listed(names: string[], most = 3) {
  const all = [...new Set(names)]
  const some = all.slice(0, most)
  return all.length > most ? `${some.join(', ')} and ${all.length - most} more` : some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0]
}

/** Looks for what usually goes wrong with a map before a server runs it. */
export async function checkMap(source: CheckSource) {
  source.onPart('Looking at the objects', 0.02)
  await checkObjects(source)
  await checkCulprits(source)
  source.onPart('Looking at the land', 0.25)
  await checkLand(source)
  source.onPart('Looking at the roads', 0.5)
  await checkRoads(source)
  await checkTraffic(source)
  checkLogic(source)
  checkPuzzles(source)
  await checkRustEdit(source)
  await checkMonuments(source)
}

const removal = (document: MapDocument, keys: number[]) => ({ name: keys.length === 1 ? 'Delete it' : 'Delete them', run: () => document.edit('Delete what doesn’t work', () => document.change('objects', [], keys)) })

async function checkObjects({ document, prefabs, breathe, onFinding }: CheckSource) {
  const { objects, size } = document
  const outside: number[] = []
  const flat: number[] = []
  const twice: number[] = []
  const unknown: number[] = []
  const seen = new Set<string>()
  const isKnown = prefabs.isKnown.value
  let i = 0
  for (const x of objects.values()) {
    if (!(++i & 255)) await breathe()
    const { position: [px, py, pz], rotation: [rx, ry, rz], key, prefab } = x
    if (Math.abs(px) > size / 2 + 500 || Math.abs(pz) > size / 2 + 500 || py < -500 || py > 1000) outside.push(key)
    if (prefabs.shown(x).scale.some((v) => Math.abs(v) < 1e-4)) flat.push(key)
    const id = `${prefab}|${Math.round(px * 50)}|${Math.round(py * 50)}|${Math.round(pz * 50)}|${Math.round(rx)}|${Math.round(ry)}|${Math.round(rz)}`
    if (seen.has(id)) twice.push(key)
    seen.add(id)
    if (isKnown && !prefabs.pathOf(prefab)) unknown.push(key)
  }
  const remove = (keys: number[]) => removal(document, keys)
  if (unknown.length) onFinding({ id: 'unknown', level: 'bad', title: `${count(unknown.length, 'object is', 'objects are')} not in the game`, text: 'Your copy of Rust doesn’t know what they are. They were removed from the game, or the map is for another version. A server leaves them out.', keys: unknown, fix: remove(unknown) })
  if (outside.length) onFinding({ id: 'outside', level: 'warn', title: `${count(outside.length, 'object is', 'objects are')} far outside the map`, text: 'Nobody gets there, but every player loads them.', keys: outside, fix: remove(outside) })
  if (flat.length) onFinding({ id: 'flat', level: 'warn', title: `${count(flat.length, 'object has', 'objects have')} no size`, text: 'With a scale of 0 nobody can see or touch them.', keys: flat, fix: { name: 'Make them full size', run: () => document.edit('Make full size', () => document.change('objects', flat.map((key) => ({ ...objects.get(key)!, scale: objects.get(key)!.scale.map((v) => (Math.abs(v) < 1e-4 ? 1 : v)) as Vec3 })))) } })
  if (twice.length) onFinding({ id: 'twice', level: 'warn', title: `${count(twice.length, 'object is', 'objects are')} there twice`, text: 'They sit in exactly the same place as another of their kind. That flickers and costs players frames.', keys: twice, fix: { ...remove(twice), name: 'Delete the doubles' } })
  if (objects.size > MANY) onFinding({ id: 'many', level: 'warn', title: `${count(objects.size, 'object', 'objects')} is a lot`, text: `Above ${MANY.toLocaleString('en-US')} it takes players long to join, and older computers may not manage at all.` })
}

async function checkCulprits({ document, prefabs, client, breathe, onFinding }: CheckSource) {
  if (!client || !prefabs.isKnown.value) return
  const { splashes, vehicles, alive, quarries } = await findCulprits(document, prefabs, client, breathe)
  const named = (keys: number[]) => listed(keys.map((x) => readableName(prefabs.pathOf(document.objects.get(x)!.prefab)!)))
  if (splashes.length) onFinding({ id: 'splashes', level: 'bad', title: `${count(splashes.length, 'splash effect breaks', 'splash effects break')} the game for players`, text: `${named(splashes)}. Facepunch lists ${new Set(splashes.map((x) => document.objects.get(x)!.prefab)).size === 1 ? 'it' : 'them'} as broken on maps: everyone gets errors as soon as they join.`, keys: splashes, fix: removal(document, splashes) })
  const spawners = 'With Carbon that’s fine: your rules bring back what gets lost. On other servers it’s there once, and after an update of the game it can keep them from starting. The spawner prefabs are safer there.'
  if (vehicles.length) onFinding({ id: 'vehicles', level: 'info', title: `${count(vehicles.length, 'vehicle stands', 'vehicles stand')} on the map`, text: `${named(vehicles)}. ${spawners}`, keys: vehicles })
  if (alive.length) onFinding({ id: 'alive', level: 'info', title: `${count(alive.length, 'animal or NPC lives', 'animals or NPCs live')} on the map`, text: `${named(alive)}. ${spawners}`, keys: alive })
  if (quarries.length) onFinding({ id: 'quarries', level: 'info', title: `${count(quarries.length, 'quarry or pump jack stands', 'quarries or pump jacks stand')} on the map`, text: 'Some map makers think of these first when a server hangs while it starts, but nobody has shown that they are why. If yours does, try the map without them.', keys: quarries })
}

/** Less of the map than this being open sea is too little for the routes of ships. Maps that run well have at least a quarter. */
const LITTLE_SEA = 0.05

/** Less water than this missing isn't worth a word (m²). */
const LEAST_WATER = 600
const spanned = (area: number) => (area < 100_000 ? `${(Math.round(area / 100) * 100).toLocaleString('en-US')} m²` : `${(area / 1e6).toFixed(2)} km²`)

async function checkLand({ document, breathe, onFinding }: CheckSource) {
  const { grids, size } = document
  if (size < 1000 || size > 6000) onFinding({ id: 'size', level: 'bad', title: `A map of ${size.toLocaleString('en-US')} m`, text: 'Rust is made for maps from 1,000 to 6,000 m. Others may not start, or have holes in their edges.' })

  const { height, topology } = grids
  const bits = topology.data
  const heights = height.data
  let beach = 0
  let tiers = 0
  let sea = 0
  let land = 0
  let blocked = 0
  const step = (height.res - 1) / topology.res
  const zero = 16383
  for (let i = 0; i < bits.length; i++) {
    if (!(i % ROW)) await breathe()
    const own = bits[i]
    const x = i % topology.res
    const z = (i / topology.res) | 0
    const high = heights[((z + 0.5) * step | 0) * height.res + ((x + 0.5) * step | 0)]
    if (high > zero) {
      land++
      if (own & T.Monument) blocked++
      if (own & T.Beach) beach++
    }
    if (own & (T.Tier0 | T.Tier1 | T.Tier2)) tiers++
    if (own & T.Ocean) sea++
  }
  const cell = (size / topology.res) ** 2
  if (land && beach * cell < 2500) {
    onFinding({ id: 'beach', level: 'bad', title: beach ? 'There is hardly any beach' : 'Players can’t wake up anywhere', text: 'Whoever has no sleeping bag wakes up where the topology says Beach. Without it the server puts everyone in the same place.', fix: { name: 'Mark the beaches', run: () => addTopology(document, 'Mark the beaches', { topology: true, tiers: false }, T.Beach | T.Beachside) } })
  }
  if (land && !tiers) onFinding({ id: 'tiers', level: 'warn', title: 'The map has no tiers', text: 'Loot along the roads and some monuments go by how hard a place is. Without tiers all of it is the same.', fix: { name: 'Add tiers', run: () => addTopology(document, 'Add tiers', { topology: false, tiers: true }, T.Tier0 | T.Tier1 | T.Tier2) } })
  if (!sea) onFinding({ id: 'sea', level: 'warn', title: 'The game doesn’t know where the sea is', text: 'Without Ocean topology there are no boats, fish or sharks.', fix: { name: 'Mark the sea', run: () => addTopology(document, 'Mark the sea', { topology: true, tiers: false }, T.Ocean | T.Oceanside | T.Offshore) } })
  if (sea) {
    const faults = await findSeaFaults(grids, breathe)
    const dry = measured(document, faults.dry, false)
    if (dry.area > 40_000) onFinding({ id: 'dry', level: 'warn', title: 'Some land counts as sea', text: `About ${spanned(dry.area)} of dry land has Ocean topology. Boats and fish may turn up there.`, places: dry.places, fix: { name: 'Make it land', run: () => mendSea(document, 'dry') } })
    const unmarked = measured(document, faults.unmarked)
    if (unmarked.area > LEAST_WATER) onFinding({ id: 'unmarked-sea', level: 'warn', title: 'Water is missing in the sea', text: `About ${spanned(unmarked.area)} next to the sea are below it, but have no Ocean topology. The game leaves out the water there.`, places: unmarked.places, fix: { name: 'Mark it as sea', run: () => mendSea(document, 'unmarked') } })
    const hollow = measured(document, faults.hollow)
    if (hollow.area > LEAST_WATER) onFinding({ id: 'hollow', level: 'info', title: 'Some ground below the sea stays dry', text: `About ${spanned(hollow.area)} are lower than the sea, but it can’t get there and there is no lake. That is fine for a canyon. With Ocean topology it fills up to the height of the sea.`, places: hollow.places, fix: { name: 'Fill it with sea', run: () => mendSea(document, 'hollow') } })
  }

  if (!land) onFinding({ id: 'no-land', level: 'bad', title: 'There is no land', text: 'Players have nowhere to wake up, and the server may never finish working out where its ships go.' })
  const open = await seaAround(document, breathe)
  if (land && open < LITTLE_SEA) onFinding({ id: 'little-sea', level: 'warn', title: open ? 'There is hardly any open sea' : 'There is no open sea', text: 'When it starts, the server looks for a route around the island for the cargo ship. Without deep water along the edges it may never find one, and hangs there. Lower the land around the island.' })

  const { res, data } = height
  let edge = 0
  let highest = -Infinity
  let at = 0
  for (let i = 0; i < res; i++) {
    for (const k of [i, (res - 1) * res + i, i * res, i * res + res - 1]) {
      if (data[k] <= zero) continue
      edge++
      if (data[k] > highest) [highest, at] = [data[k], k]
    }
  }
  if (edge) onFinding({ id: 'edge', level: 'warn', title: 'Land reaches the edge of the map', text: 'It ends there in a wall. The cargo ship and boats also need open sea all around.', places: [[document.coordinate(at % res, res), heightOf(highest), document.coordinate((at / res) | 0, res)]] })
  if (land) onFinding({ id: 'room', level: land > 0 && blocked / land > 0.6 ? 'warn' : 'info', title: `${Math.round((1 - blocked / land) * 100)}% of the land is outside of monuments`, text: `That is ${((land - blocked) * cell / 1e6).toFixed(1)} km² of ${(land * cell / 1e6).toFixed(1)} km². Players can’t build in monuments.` })
}

async function checkRoads({ document, breathe, onFinding }: CheckSource) {
  const { grids, size, paths } = document
  const { res, data } = grids.topology
  const topologyAt = ([x, , z]: Vec3) => {
    const cx = Math.floor((x / size + 0.5) * res)
    const cz = Math.floor((z / size + 0.5) * res)
    return cx < 0 || cz < 0 || cx >= res || cz >= res ? 0 : data[cz * res + cx]
  }
  const wet: { name: string; at: Vec3 }[] = []
  const bare: { key: number; name: string; at: Vec3 }[] = []
  let hasRing = false
  for (const path of paths.values()) {
    await breathe()
    const kind = routeKind(path)
    // Some maps have short pieces that only are called one.
    const isRing = kind === 'ring' && lengthOf(path.nodes) > 400
    if (isRing) hasRing = true
    if (isRing && !isLoop(path.nodes)) {
      const [first, last] = [path.nodes[0], path.nodes.at(-1)!]
      const isClose = path.nodes.length > 3 && flatDistance(first, last) < 40
      onFinding({ id: `ring-${path.key}`, level: 'warn', title: `${path.name} is a ring road that isn’t closed`, text: `The travelling vendor needs a loop to drive on. Its ends are ${Math.round(flatDistance(first, last)).toLocaleString('en-US')} m apart.`, places: [first, last], fix: isClose ? { name: 'Close it', run: () => document.edit('Close the ring road', () => document.change('paths', [{ ...path, start: false, end: false, nodes: [...path.nodes, [...first] as Vec3] }])) } : undefined })
    }
    const isRoad = kind === 'ring' || kind === 'road' || kind === 'trail'
    if (!isRoad && kind !== 'rail') continue
    const under = path.nodes.filter((x) => x[1] < -0.5 && document.heightAt(x[0], x[2]) < -0.5)
    if (under.length > 2) wet.push({ name: path.name, at: under[under.length >> 1] })
    const bit = kind === 'rail' ? T.Rail : T.Road
    // Bridges and tunnels have none, so only roads that lie on the land count.
    const onLand = path.nodes.filter((x) => Math.abs(x[1] - document.heightAt(x[0], x[2])) < 2)
    const missing = onLand.filter((x) => !(topologyAt(x) & bit))
    if (onLand.length > 5 && missing.length > onLand.length * 0.6) bare.push({ key: path.key, name: path.name, at: missing[missing.length >> 1] })
  }
  if (paths.size && !hasRing) onFinding({ id: 'no-ring', level: 'info', title: 'There is no ring road', text: 'The travelling vendor only drives on one, so he doesn’t come. Draw one with Roads if you want him.' })
  if (wet.length) onFinding({ id: 'wet', level: 'warn', title: `${count(wet.length, 'road goes', 'roads go')} under water`, text: `${listed(wet.map((x) => x.name))}. Cars stop there and Bradley and the vendor get stuck. Move the points, or raise the land.`, places: wet.map((x) => x.at) })
  if (bare.length) {
    onFinding({ id: 'bare', level: 'warn', title: `The game doesn’t know of ${count(bare.length, 'road', 'roads')}`, text: `${listed(bare.map((x) => x.name))} without topology. No barrels and signs spawn along them, and trees grow on them.`, places: bare.map((x) => x.at), fix: { name: 'Mark them', run: () => document.edit('Mark roads', () => {
      for (const { key } of bare) if (paths.has(key)) applyRoadbed(document, paths.get(key)!, { shape: false, ground: false, topology: true })
    }) } })
  }
}

/** What stands on roads and tracks, and tracks that don't go on. */
async function checkTraffic({ document, prefabs, client, breathe, onFinding, onPart }: CheckSource) {
  const doubled = doubledIn(document)
  if (doubled.length) onFinding({ id: 'doubled', level: 'warn', title: `${count(doubled.length, 'road or track has', 'roads or tracks have')} a point twice`, text: `${listed(doubled.map((x) => x.path.name))}. There the game can’t tell which way it goes, and what drives on it may get stuck.`, places: doubled.flatMap((x) => x.at), fix: { name: 'Take out the doubles', run: () => document.edit('Take out doubled points', () => document.change('paths', doubled.flatMap(({ path }) => (document.paths.has(path.key) ? [withoutDoubled(document.paths.get(path.key)!)] : [])))) } })
  if (!client || !prefabs.isKnown.value) return
  const gaps = await findGaps(document, prefabs, breathe)
  if (gaps.length) onFinding({ id: 'gaps', level: 'warn', title: `${count(gaps.length, 'gap', 'gaps')} in the train tracks`, text: 'The track stops there and goes on a little further. Trains can’t get across. Move the end of one onto the first point of the other.', places: gaps.map(({ a, b }) => a.map((v, i) => (v + b[i]) / 2) as Vec3) })
  onPart('Looking at what stands on the roads', 0.52)
  const { road, rail } = await findInTheWay(document, prefabs, client, breathe)
  const named = (keys: number[]) => listed(keys.map((x) => readableName(prefabs.pathOf(document.objects.get(x)!.prefab)!)))
  if (rail.length) onFinding({ id: 'on-rails', level: 'warn', title: `${count(rail.length, 'rock, tree or ore is', 'rocks, trees or ores are')} on the train tracks`, text: `${named(rail)}. Trains may get stuck on ${rail.length === 1 ? 'it' : 'them'}. Move ${rail.length === 1 ? 'it' : 'them'} aside, or the track.`, keys: rail })
  if (road.length) onFinding({ id: 'on-roads', level: 'warn', title: `${count(road.length, 'rock, tree or ore is', 'rocks, trees or ores are')} on a road`, text: `${named(road)}. Cars, Bradley and the travelling vendor may get stuck there.`, keys: road })
}

function checkLogic({ document, onFinding }: CheckSource) {
  const { size } = document
  const zones = zonesIn(document.logic.values())
  for (const zone of zones) {
    const places = [zone.position]
    if (doesNothing(zone)) onFinding({ id: `zone-idle-${zone.key}`, level: 'warn', title: `The zone “${zone.name}” does nothing`, text: 'Give it rules under Logic, Zones, or delete it.', places })
    if (zone.shape === 'outline' && isCrossed(outlineOf(zone))) onFinding({ id: `zone-crossed-${zone.key}`, level: 'warn', title: `The sides of the zone “${zone.name}” cross each other`, text: 'Parts of it count as outside. Move its corners so no two sides cross.', places })
    if (zone.target && !zones.some((x) => x !== zone && x.name === zone.target)) onFinding({ id: `zone-target-${zone.key}`, level: 'warn', title: `The zone “${zone.name}” leads nowhere`, text: `It sends players to “${zone.target}”, which isn’t on the map.`, places })
  }
  const items = [...document.logic.values()]
  const names = (kind: 'npc' | 'route' | 'loot') => new Set(items.flatMap((x) => (x.kind === kind ? [x.name] : [])))
  const known = { npc: names('npc'), route: names('route'), loot: names('loot') }
  const lost = items.flatMap((x) => (x.kind === 'options' && ((x.npc && !known.npc.has(x.npc)) || (x.route && !known.route.has(x.route))) ? [x.object] : []))
  if (lost.length) onFinding({ id: 'npc-lost', level: 'warn', title: `${count(lost.length, 'NPC has', 'NPCs have')} settings or a route that isn’t there`, text: 'They are as the game has them. Pick others for them, or make them again under Logic, NPCs.', keys: lost })
  const empty = items.flatMap((x) => (x.kind === 'npc' && x.loot && !known.loot.has(x.loot) ? [x.name] : []))
  if (empty.length) onFinding({ id: 'npc-loot', level: 'warn', title: 'Corpses of NPCs have loot that isn’t there', text: `${listed(empty)}. Pick another one under Logic, NPCs.` })
  for (const item of items) {
    if (item.kind === 'route') {
      const wet = item.nodes.filter(([x, y, z]) => y < -0.5 && document.heightAt(x, z) < -0.5)
      if (wet.length) onFinding({ id: `route-${item.key}`, level: 'warn', title: `The NPC route “${item.name}” goes through water`, text: `NPCs can’t swim to ${count(wet.length, 'point', 'points')} of it, and turn around or stop there.`, places: wet })
    }
    if (item.kind === 'cargo') {
      const shallow = item.nodes.filter(([x, , z]) => Math.abs(x) < size / 2 && Math.abs(z) < size / 2 && document.heightAt(x, z) > -12)
      if (shallow.length) onFinding({ id: 'ship', level: 'warn', title: 'The cargo ship runs aground', text: `Its route crosses land or shallow water at ${count(shallow.length, 'point', 'points')}. It goes through, but looks wrong and players get stuck on it.`, places: shallow })
    }
    if (item.kind === 'bradley') {
      const gaps = item.nodes.filter((x, i) => i && flatDistance(x, item.nodes[i - 1]) > 80)
      if (gaps.length) onFinding({ id: `bradley-${item.key}`, level: 'warn', title: `${item.name} has points far apart`, text: 'Bradley drives straight from one to the next, whatever is in the way. Put one at least every 80 m.', places: gaps })
    }
  }
  if (document.logic.size) onFinding({ id: 'carbon', level: 'info', title: 'Some of it needs Carbon', text: 'Ship routes, patrols, wires, loot, shops and rules only work on a server with Carbon. Others load the rest of the map.' })
}

async function checkMonuments({ document, prefabs, client, breathe, onFinding, onPart }: CheckSource) {
  const monuments: { object: MapObject; path: string; name: string }[] = []
  let i = 0
  for (const object of document.objects.values()) {
    if (!(++i & 2047)) await breathe()
    const path = prefabs.pathOf(object.prefab)
    if (path && /\/autospawn\/monument\//.test(path)) monuments.push({ object, path, name: readableName(path) })
  }
  if (!client || !prefabs.isKnown.value) {
    onFinding({ id: 'files', level: 'info', title: 'Prefabs and monuments weren’t checked', text: 'That needs Rust’s files. Open Rust’s folder, then check again.' })
    return
  }
  const stamps = new Map<string, PrefabStamp | null>()
  const paths = [...new Set(monuments.map((x) => x.path))]
  const stood: { object: MapObject; path: string; name: string; reach: number }[] = []
  const loose: (typeof monuments[number] & { by: number; stamp: PrefabStamp })[] = []
  const wet: typeof monuments = []
  const bare: (typeof monuments[number] & { stamp: PrefabStamp })[] = []
  let done = 0
  for (const path of paths) {
    onPart('Looking at the monuments', 0.55 + (0.45 * done++) / paths.length)
    const stamp = await client.stamp(path).catch(() => null)
    stamps.set(path, stamp)
    if (!stamp) continue
    const reach = digsAsFarAs(stamp)
    for (const x of monuments) {
      if (x.path !== path) continue
      await breathe()
      if (reach > 12) stood.push({ ...x, reach })
      const footing = footingOf(stamp, x.object, document)
      if (!footing) continue
      const isAtSea = AT_SEA.test(path)
      if (!isAtSea && footing.height < -1.5) wet.push(x)
      else if (Math.abs(footing.by) > 4) loose.push({ ...x, by: footing.by, stamp })
      if (footing.isMarked === false) bare.push({ ...x, stamp })
    }
  }
  const keysOf = (list: { object: MapObject }[]) => list.map((x) => x.object.key)
  if (wet.length) onFinding({ id: 'monuments-wet', level: 'warn', title: `${count(wet.length, 'monument is', 'monuments are')} under water`, text: `${listed(wet.map((x) => x.name))}. Raise ${wet.length === 1 ? 'it' : 'them'} with the land, or move ${wet.length === 1 ? 'it' : 'them'} to higher ground.`, keys: keysOf(wet) })
  if (loose.length) {
    const some = loose.slice(0, 3).map((x) => `${x.name} ${x.by < 0 ? 'hangs about' : 'is buried about'} ${Math.round(Math.abs(x.by))} m ${x.by < 0 ? 'above' : 'under'} the ground`)
    onFinding({ id: 'monuments-loose', level: 'warn', title: `The land doesn’t fit ${count(loose.length, 'monument', 'monuments')}`, text: `${some.join('. ')}${loose.length > 3 ? `, and ${loose.length - 3} more` : ''}.`, keys: keysOf(loose), fix: { name: 'Shape the land', run: () => shapeLand(document, loose) } })
  }
  if (bare.length) onFinding({ id: 'monuments-bare', level: 'warn', title: `The game doesn’t know of ${count(bare.length, 'monument', 'monuments')}`, text: `${listed(bare.map((x) => x.name))} without topology. Trees and animals spawn inside, and players can build there.`, keys: keysOf(bare), fix: { name: 'Mark them', run: () => layTopology(document, bare) } })

  const close: { a: string; b: string; keys: number[] }[] = []
  for (let a = 0; a < stood.length; a++) {
    await breathe()
    for (let b = a + 1; b < stood.length; b++) {
      const [one, two] = [stood[a], stood[b]]
      const gap = flatDistance(one.object.position, two.object.position)
      if (gap > 1 && gap < Math.max(one.reach, two.reach) * 0.72) close.push({ a: one.name, b: two.name, keys: [one.object.key, two.object.key] })
    }
  }
  if (close.length) onFinding({ id: 'monuments-close', level: 'warn', title: `${count(close.length, 'pair of monuments stands', 'pairs of monuments stand')} in each other`, text: `${close.slice(0, 3).map((x) => `${x.a} and ${x.b}`).join('. ')}${close.length > 3 ? `, and ${close.length - 3} more` : ''}. Move one of them away.`, keys: [...new Set(close.flatMap((x) => x.keys))] })
}
