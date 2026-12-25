import { ProtoReader } from '../format/protobuf'
import type { FileMap, Vec3 } from '../format/world-file'
import { partsOf } from './rustedit-data'

/** Something on the map that only RustEdit 2's own data has. Ones other than objects and NPCs are only counted. */
export interface NewRecord {
  Type: string
  UniqueId: number
  PrefabID?: number
  Prefab?: string
  Category?: string | number
  Position: { x: number; y: number; z: number }
  Rotation?: { x: number; y: number; z: number }
  Scale?: { x: number; y: number; z: number }
  RespawnDelayMin?: number
  RespawnDelayMax?: number
  InitialSpawn?: boolean
  OneTimeSpawn?: boolean
  MaxRoamDistance?: number
  SenseRange?: number
  ListenRange?: number
  TargetLostRange?: number
  WalkPathEntity?: number
  WalkPathSpline?: number
  AIZone?: number
  Health?: number
  DamageScale?: number
  AimConeScale?: number
  Loadouts?: unknown[] | null
  CorpseLoot?: string | null
  Data?: {
    IOEntity?: { Outputs?: ({ ConnectedEntity: number; ConnectedSlot: number; WireColor: number } | null)[] }
    BaseCombatEntity?: { Indestructible?: boolean; RespawnDelayMin?: number; RespawnDelayMax?: number }
    CardReader?: { AccessLevel?: number; Level?: number; Duration?: number }
    PressButton?: { PressDuration?: number }
    TimerSwitch?: { TimerLength?: number }
    RFBroadcaster?: { Frequency?: number }
    RFReceiver?: { Frequency?: number }
    ElectricalBranch?: { BranchAmount?: number }
    PowerCounter?: { Target?: number; Passthrough?: boolean }
    CCTV_RC?: { Identifier?: string }
    DoorManipulator?: { Action?: number }
    Telephone?: { PhoneName?: string }
    Elevator?: { Floors?: number }
    AutoTurret?: { WeaponShortname?: string; UnlimitedAmmo?: boolean; PeaceKeeper?: boolean }
    BuildingBlock?: { Grade?: number; Skin?: number }
    Signage?: { Images?: unknown[] }
    NPCVendingMachine?: { VendingProfile?: string }
    LootContainer?: { LootProfile?: string }
    [other: string]: unknown
  } | null
}

/** A list of loot or a shop, the same from both kinds of RustEdit. Items go by their short names. */
export interface OldLoot {
  name: string
  min: number
  max: number
  refresh: number
  respawn: number
  items: { name: string; min: number; max: number; isBlueprint: boolean; weight: number }[]
}

export interface OldShop {
  name: string
  hasFixedPrices: boolean
  orders: { sells: string; amount: number; isBlueprint: boolean; currency: string; price: number; isPaidInBlueprints: boolean; stock?: number; refillMinutes?: number }[]
}

export interface OldPatrol {
  nodes: Vec3[]
  /** Whether it says so itself. RustEdit 1 doesn't. */
  isLoop?: boolean
  respawnMinutes: number
  /** Has places to look around, or more than one Bradley. */
  hasMore: boolean
}

/** What an NPC wears and holds, by short names. */
export interface OldOutfit {
  name: string
  wear: { name: string; skin?: string }[]
  belt: { name: string; skin?: string }[]
  /** Has more in its bag. */
  hasMore: boolean
}

export interface OldRoute {
  /** The thing on the map it belongs to, and which of its paths this is. */
  entity: number
  index: number
  name: string
  nodes: Vec3[]
  isLoop: boolean
  /** Stops at the end, waits on the way, or has speeds. */
  hasMore: boolean
}

export interface SecondData {
  outfits: OldOutfit[]
  routes: OldRoute[]
  records: NewRecord[]
  loot: OldLoot[]
  shops: OldShop[]
  patrols: OldPatrol[]
  ship: Vec3[]
  /** What else is in there, in words. */
  others: string[]
}

type Read = (tag: number, reader: ProtoReader) => boolean

/** Goes through a message, and passes over what `read` doesn't want. */
function through(reader: ProtoReader, read: Read) {
  const one = (tag: number) => {
    if (!read(tag, reader)) reader.skip(tag)
  }
  return one
}
function whole(data: Uint8Array, read: Read) {
  const reader = new ProtoReader(data)
  const one = through(reader, read)
  while (reader.hasMore) one(reader.varint())
}
const inside = (reader: ProtoReader, read: Read) => reader.message(through(reader, read))

function place(reader: ProtoReader): Vec3 {
  const at: Vec3 = [0, 0, 0]
  inside(reader, (tag) => {
    const axis = [13, 21, 29].indexOf(tag)
    if (axis < 0) return false
    at[axis] = reader.float()
    return true
  })
  return at
}

function lootIn(data: Uint8Array) {
  const list: OldLoot[] = []
  whole(data, (tag, reader) => {
    if (tag !== 10) return false
    const loot: OldLoot = { name: '', min: 1, max: 1, refresh: 0, respawn: 0, items: [] }
    const times = [1, 1, 1, 1]
    inside(reader, (x) => {
      if (x === 10) loot.name = reader.string()
      else if (x === 18) {
        const item = { name: '', min: 0, max: 0, isBlueprint: false, weight: 1 }
        inside(reader, (y) => {
          if (y === 10) item.name = reader.string()
          else if (y === 16) item.min = reader.int32()
          else if (y === 24) item.max = reader.int32()
          else if (y === 32) item.isBlueprint = reader.bool()
          else if (y === 53) item.weight = reader.float()
          else return false
          return true
        })
        loot.items.push(item)
      } else if (x >= 24 && x <= 48 && x % 8 === 0) times[x / 8 - 3] = reader.int32()
      else if (x === 56) loot.min = reader.int32()
      else if (x === 64) loot.max = reader.int32()
      else return false
      return true
    })
    loot.respawn = (times[0] + times[1]) / 2
    loot.refresh = (times[2] + times[3]) / 2
    list.push(loot)
    return true
  })
  return list
}

function shopsIn(data: Uint8Array) {
  const list: OldShop[] = []
  whole(data, (tag, reader) => {
    if (tag !== 10) return false
    const shop: OldShop = { name: '', hasFixedPrices: false, orders: [] }
    inside(reader, (x) => {
      if (x === 10) shop.name = reader.string()
      else if (x === 24) shop.hasFixedPrices = reader.bool()
      else if (x === 18) {
        const order: OldShop['orders'][number] = { sells: '', amount: 1, isBlueprint: false, currency: '', price: 1, isPaidInBlueprints: false }
        let stock = -1
        let refill = 1
        let delay = 10
        inside(reader, (y) => {
          if (y === 10) order.sells = reader.string()
          else if (y === 16) order.amount = reader.int32()
          else if (y === 24) order.isBlueprint = reader.bool()
          else if (y === 34) order.currency = reader.string()
          else if (y === 40) order.price = reader.int32()
          else if (y === 48) order.isPaidInBlueprints = reader.bool()
          else if (y === 64) stock = reader.int32()
          else if (y === 72) refill = reader.int32()
          else if (y === 85) delay = reader.float()
          else return false
          return true
        })
        // Below zero is as many as the game wants. A few come back at a time there, and all of them at once here.
        if (stock > 0) Object.assign(order, { stock, refillMinutes: Math.max(1, Math.round((stock / Math.max(1, refill)) * delay / 60)) })
        shop.orders.push(order)
      } else return false
      return true
    })
    list.push(shop)
    return true
  })
  return list
}

function outfitsIn(data: Uint8Array) {
  const list: OldOutfit[] = []
  whole(data, (tag, reader) => {
    if (tag !== 10) return false
    const outfit: OldOutfit = { name: '', wear: [], belt: [], hasMore: false }
    inside(reader, (x) => {
      if (x === 10) outfit.name = reader.string()
      else if (x === 18 || x === 26) {
        const item = { slot: 0, name: '', skin: undefined as string | undefined }
        inside(reader, (y) => {
          if (y === 8) item.slot = reader.int32()
          else if (y === 18) item.name = reader.string()
          else if (y === 32) item.skin = String(reader.varint() || '') || undefined
          else return false
          return true
        })
        if (item.name) (x === 18 ? outfit.wear : outfit.belt).push(item)
      } else {
        outfit.hasMore ||= x === 34
        return false
      }
      return true
    })
    list.push(outfit)
    return true
  })
  return list
}

function routeIn(reader: ProtoReader) {
  const route: OldRoute = { entity: 0, index: 0, name: '', nodes: [], isLoop: false, hasMore: false }
  inside(reader, (x) => {
    if (x === 8) route.entity = reader.varint()
    else if (x === 16) route.index = reader.int32()
    else if (x === 26) route.name = reader.string()
    else if (x === 32) route.isLoop = reader.bool() || route.isLoop
    else if (x === 40) {
      // 0 walks back, 1 starts again, 2 stops.
      const end = reader.int32()
      route.isLoop ||= end === 1
      route.hasMore ||= end === 2
    } else if (x === 66) {
      inside(reader, (y) => {
        if (y === 10) route.nodes.push(place(reader))
        else if (y === 40) route.hasMore = reader.int32() > 0 || route.hasMore
        else return false
        return true
      })
    } else {
      route.hasMore ||= x === 82
      return false
    }
    return true
  })
  return route
}

/** Puts the points in the order their links lead through them. Null when the way forks, as a patrol here has only one. */
function inOrder(nodes: { at: Vec3; links: number[] }[]): { nodes: Vec3[]; isLoop: boolean } | null {
  const near = nodes.map(() => new Set<number>())
  nodes.forEach(({ links }, i) => {
    for (const to of links) {
      if (to === i || !nodes[to]) continue
      near[i].add(to)
      near[to].add(i)
    }
  })
  if (nodes.length < 2 || near.some((x) => !x.size || x.size > 2)) return null
  const ends = near.flatMap((x, i) => (x.size === 1 ? [i] : []))
  const order = [ends[0] ?? 0]
  const seen = new Set(order)
  for (let next: number | undefined = order[0]; next !== undefined; ) {
    next = [...near[next]].find((x) => !seen.has(x))
    if (next !== undefined) seen.add(next) && order.push(next)
  }
  return order.length === nodes.length ? { nodes: order.map((i) => nodes[i].at), isLoop: !ends.length } : null
}

function pathsIn(data: Uint8Array) {
  const patrols: OldPatrol[] = []
  const ships: Vec3[][] = []
  const routes: OldRoute[] = []
  let forked = 0
  let others = 0
  whole(data, (tag, reader) => {
    if (tag === 18) {
      const ship: Vec3[] = []
      inside(reader, (x) => x === 10 && ship.push(place(reader)) > 0)
      ships.push(ship)
    } else if (tag === 26) {
      const nodes: { at: Vec3; links: number[] }[] = []
      let looks = 0
      let bradleys = 1
      let respawnMinutes = 0
      inside(reader, (x) => {
        if (x === 10) {
          const node = { at: [0, 0, 0] as Vec3, links: [] as number[] }
          inside(reader, (y) => {
            if (y === 10) node.at = place(reader)
            else if (y === 16) node.links.push(reader.int32())
            else if (y === 18) {
              const packed = new ProtoReader(reader.data())
              while (packed.hasMore) node.links.push(packed.int32())
            } else return false
            return true
          })
          nodes.push(node)
        } else if (x === 18) {
          looks++
          return false
        } else if (x === 34) {
          inside(reader, (y) => {
            if (y === 8) bradleys = reader.int32()
            else if (y === 21) respawnMinutes = reader.float()
            else return false
            return true
          })
        } else return false
        return true
      })
      const way = inOrder(nodes)
      if (way) patrols.push({ ...way, respawnMinutes: Math.max(0, Math.round(respawnMinutes)), hasMore: looks > 0 || bradleys > 1 })
      else if (nodes.length) forked++
    } else if (tag === 50) routes.push(routeIn(reader))
    else {
      if (tag === 34 || tag === 42) others++
      return false
    }
    return true
  })
  return { patrols, ship: ships.find((x) => x.length > 2) ?? [], ships: ships.length, routes: routes.filter((x) => x.nodes.length > 1), forked, others }
}

const isPlace = (x: unknown) => ['x', 'y', 'z'].every((axis) => Number.isFinite((x as Record<string, unknown> | null)?.[axis]))
const NOTHING = new Set(['entities', 'tropical', 'validator'])
const PARTS: Record<string, string> = { worldPrefabs: 'settings of single objects', CustomTopologyLayer: 'topology layers of its own' }

const known = new WeakMap<Uint8Array, SecondData | null>()

/** What RustEdit 2 has in a map. Null when it is locked, or written in a way nobody here knows. */
export function secondOf(map: FileMap): SecondData | null {
  let found = known.get(map.data)
  if (found === undefined) known.set(map.data, (found = readSecond(map)))
  return found
}

function readSecond(map: FileMap): SecondData | null {
  const parts = partsOf(map)
  const data: SecondData = { outfits: [], routes: [], records: [], loot: [], shops: [], patrols: [], ship: [], others: [] }
  try {
    const list = JSON.parse(parts.has('entities') ? new TextDecoder().decode(parts.get('entities')) : '[]')
    if (!Array.isArray(list) || !list.every((x) => typeof x?.Type === 'string' && isPlace(x.Position) && (x.Type !== 'Prefab' || Number.isInteger(x.PrefabID)))) return null
    data.records = list
    for (const [name, part] of parts) {
      if (NOTHING.has(name)) continue
      if (name === 'lootprofiles') data.loot = lootIn(part)
      else if (name === 'vendingprofiles') data.shops = shopsIn(part)
      else if (name === 'loadoutprofiles') data.outfits = outfitsIn(part)
      else if (name === 'ServerPaths') {
        const { patrols, ship, ships, routes, forked, others } = pathsIn(part)
        Object.assign(data, { patrols, ship, routes })
        if (ships > 1) data.others.push('more than one route for the ship')
        if (forked) data.others.push('Bradley routes that fork')
        if (others) data.others.push('stops of the ship and curves')
      } else if (part.length) data.others.push(PARTS[name] ?? `“${name}”`)
    }
  } catch {
    return null
  }
  return data
}
