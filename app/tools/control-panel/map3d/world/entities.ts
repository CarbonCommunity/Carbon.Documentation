import { entityDetails, type EntityKind, entityKinds, type EntityPlace, entityPlaces, searchEntities } from '../../../server/calls'
import type { ServerConnection } from '../../../server/types'
import { emptyPrefabs, eulerToQuaternion, type PrefabSet, type Vec3 } from './map-data'

/** What walks, drives, grows, gets looted or was built. The rest stands where the map put it. */
const PASSING_TYPES =
  /Player|Npc(?!AutoTurret|VendingMachine)|Scientist|Animal|Shopkeeper|Vendor|Security|MissionProvider|Tree|Bush|OreResource|ResourceEntity|Collectible|LootContainer|LockedCrate|SupplyDrop|JunkPile|Dropped|WorldItem|Corpse|Marker|Helicopter|Balloon|Bradley|CargoShip|CargoPlane|CH47|Fire(Ball|work)|Projectile|Explosive|BuildingBlock/i
const PASSING_PATHS = /\/(rust\.ai|radtown|plants|player|content\/vehicles|autospawn\/(resource|collectable|clutter|animals))\//i

/** The most places the server gives at once, and the most entities a search finds. */
const MAX_PLACES = 10_000
const MAX_FOUND = 200
/** Some prefabs have too many entities to search for, those are asked about one by one, up to this many. */
const MAX_ASKED = 500
/** Two of the same prefab this close together are the same object (m). */
const SAME_PLACE = 0.5
/** What is attached to something says where it is on that instead. It is off by more than this then (m). */
const ATTACHED = 0.05

interface Spawned {
  path: string
  position: Vec3
  /** Degrees. */
  rotation: Vec3
}

const isFixture = ({ name, type }: EntityKind) => name.endsWith('.prefab') && !PASSING_TYPES.test(type) && !PASSING_PATHS.test(name)

const distance = (a: ArrayLike<number>, b: Vec3, at = 0) => Math.hypot(a[at] - b[0], a[at + 1] - b[1], a[at + 2] - b[2])

/** Puts prefabs together of which the server gives all places in one answer. */
function batches(kinds: EntityKind[]) {
  const out: EntityKind[][] = []
  let room = 0
  for (const kind of [...kinds].sort((a, b) => a.count - b.count)) {
    if (kind.count > room) {
      out.push([])
      room = MAX_PLACES
    }
    out.at(-1)!.push(kind)
    room -= kind.count
  }
  return out
}

/** The shortest start of a path that a search finds everything for. Null when even the whole path is too many. */
function searchFor(path: string, kinds: EntityKind[]) {
  const lower = path.toLowerCase()
  for (let end = lower.indexOf('/', 'assets/'.length); ; end = lower.indexOf('/', end + 1)) {
    const text = end < 0 ? lower : lower.slice(0, end + 1)
    const count = kinds.reduce((sum, x) => sum + (x.name.toLowerCase().includes(text) ? x.count : 0), 0)
    if (count < MAX_FOUND) return text
    if (end < 0) return null
  }
}

/** Whether the map file has the same object at that place, which makes it one the map already shows. */
function worldLookup(world: PrefabSet | null) {
  const places = new Map<string, number[]>()
  for (let i = 0; world && i < world.count; i++) {
    const path = world.paths[world.pathIndex[i]].toLowerCase()
    const list = places.get(path)
    if (list) list.push(i)
    else places.set(path, [i])
  }
  return (path: string, position: Vec3) => !!places.get(path.toLowerCase())?.some((i) => distance(world!.positions, position, i * 3) < SAME_PLACE)
}

function toSet(list: Spawned[]): PrefabSet {
  const paths = [...new Set(list.map((x) => x.path))]
  const indices = new Map(paths.map((x, i) => [x, i]))
  const set = emptyPrefabs(paths, list.length, false)
  list.forEach(({ path, position, rotation }, i) => {
    set.pathIndex[i] = indices.get(path)!
    set.positions.set(position, i * 3)
    eulerToQuaternion(...rotation, set.rotations, i * 4)
  })
  set.scales.fill(1)
  return set
}

/**
 * What the server spawned as part of the map: recyclers, SAM sites, doors, lamps. The game's own bundles leave
 * these out of the monuments they belong to. Comes in two parts, as the last of it can take a while.
 */
export async function* loadFixtures(server: ServerConnection, world: PrefabSet | null): AsyncGenerator<PrefabSet> {
  const kinds = await entityKinds(server, {})
  const byId = new Map(kinds.map((x) => [x.prefabId, x]))
  const isInWorld = worldLookup(world)

  // Without an owner nobody placed it, so it came with the map.
  const waiting = new Map<string, EntityPlace>()
  for (const batch of batches(kinds.filter((x) => isFixture(x) && x.count <= MAX_PLACES))) {
    const { places } = await entityPlaces(server, {}, batch.map((x) => x.prefabId), MAX_PLACES)
    for (const place of places) {
      if (place.owner === '0' && !isInWorld(byId.get(place.prefabId)!.name, place.position)) waiting.set(place.netId, place)
    }
  }

  const take = (netId: string, position: Vec3, rotation: Vec3, out: Spawned[]) => {
    const place = waiting.get(netId)
    if (!place) return
    waiting.delete(netId)
    if (distance(position, place.position) < ATTACHED) out.push({ path: byId.get(place.prefabId)!.name, position, rotation })
  }

  // Only a search and an entity's details say which way it is turned.
  const found: Spawned[] = []
  const searches = new Set([...new Set([...waiting.values()].map((x) => x.prefabId))].map((x) => searchFor(byId.get(x)!.name, kinds)))
  for (const text of searches) {
    if (text === null) continue
    for (const { netId, position, rotation } of await searchEntities(server, MAX_FOUND, text)) take(netId, position, rotation, found)
  }
  yield toSet(found)

  const asked: Spawned[] = []
  for (const netId of [...waiting.keys()].slice(0, MAX_ASKED)) {
    // One that is gone by now gets no answer.
    const entity = await entityDetails(server, netId).catch(() => null)
    if (entity) take(netId, entity.position, entity.rotation, asked)
    else if (server.state.value.status !== 'online') break
  }
  yield toSet(asked)
}
