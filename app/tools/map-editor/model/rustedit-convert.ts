import { prefabId } from '../../server/protocol'
import { hasLock, PASSWORD } from '../format/locked'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from './document'
import { type Connection, type DeviceSettings, isPicture, type LogicItem, type LootProfile, type NpcProfile, type ObjectOptions, type Shop, WIRE_COLORS } from './logic'
import type { MapObject } from './objects'
import { BLOCKS, finderOf, type OldThing, outputsOf, placeIn, plain, SECOND, setsOf, textOf } from './rustedit-data'
import { type NewRecord, type OldLoot, type OldPatrol, type OldShop, secondOf } from './rustedit-second'
import { flatDistance } from './routes'

/** What RustEdit's data holds, by number. */
export interface OldCounts {
  wires: number
  devices: number
  bradleys: number
  ship: number
  loot: number
  shops: number
  npcs: number
  vehicles: number
  /** Building blocks, which are twigs for a server without its extension. */
  blocks: number
  /** Things only RustEdit 2 has in its own data, and that aren't on the map otherwise. */
  objects: number
  /** Its data can't be read, or holds something nobody here knows. */
  isLocked: boolean
}

/** What moved, and what couldn't, with the objects it is about. */
export interface MoveReport {
  moved: { name: string; count: number; keys: number[] }[]
  left: { text: string; keys: number[] }[]
}

export interface MovePlan extends MoveReport {
  run: () => void
}

const TAKEN = [BLOCKS, ...['ioentitydata', 'bradleypathpoints', 'oceanpathpoints', 'lootcontainerdata', 'vendingdata', 'npcspawnpoints', 'vehiclespawnpoints'].map((x) => `rustedit:${x}`)]
/** Still pieces that look like building blocks, for servers without anything that builds real ones. */
const STAND_IN = '\u00bf\u00bf\u00a1\u00a1'
const NPC = 'assets/rust.ai/agents/npcplayer/humannpc/'
const SCIENTIST = `${NPC}scientist/gen2/scientist2.prefab`
const SCARECROW = 'assets/prefabs/npc/scarecrow/scarecrow.prefab'
/** In the order RustEdit numbers them. The older scientists only walk where a monument has a place for them, so newer ones come in for those. */
const NPCS = [SCIENTIST, `${NPC}scientist/scientistnpc_peacekeeper.prefab`, `${NPC}scientist/gen2/scientist2.heavy.prefab`, SCIENTIST, `${NPC}banditguard/npc_bandit_guard.prefab`, SCARECROW, SCARECROW]
const OLD_SCIENTIST = /\/scientistnpc_(?!peacekeeper|heavy)\w+\.prefab$/

const VENDING = /vending/i
const ELEVATOR = 'assets/prefabs/deployable/elevator/elevator.prefab'
/** Metres from one floor to the next. */
const FLOOR = 3
/** Where an elevator takes its power. The two before are to call it. */
const ELEVATOR_POWER = 2
/** A patrol whose ends are this close goes around, a wider gap only when it has others like it (m). */
const NEAR = 25

const all = (text: string, tag: string) => [...text.matchAll(new RegExp(`<${tag}>([^]*?)</${tag}>`, 'g'))].map((x) => x[1])
const value = (text: string, tag: string) => plain(text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? '').trim()
const number = (text: string, tag: string) => Number(value(text, tag)) || 0
const isTrue = (text: string, tag: string) => value(text, tag) === 'true'
const between = (text: string, name: string) => (number(text, `${name}Min`) + number(text, `${name}Max`)) / 2
const pointsIn = (text: string) => all(text, 'VectorData').flatMap((x): Vec3[] => {
  const place = placeIn(`<position>${x}</position>`)
  return place ? [place] : []
})
/** A place or an angle by its name. */
function vectorIn(text: string, tag: string): Vec3 | null {
  const part = text.match(new RegExp(`<${tag}>([^]*?)</${tag}>`))
  return part && placeIn(`<position>${part[1]}</position>`)
}
/** Crates and machines say in their category which one they have, after the third colon. */
const profileOf = ({ category }: MapObject) => category.split(':').slice(3).join(':')
/** Tenths are close enough for minutes. */
const minutes = (seconds: number) => Math.round(seconds / 6) / 10

/** Whoever made the map keeps part of it to themselves. Such a map isn't opened at all, unless its lock is of a kind that isn't known. */
export const isClosed = ({ old, unknown }: MapDocument) => hasLock([...old.values()]) || unknown.some((x) => PASSWORD.test(x)) || [...old.values()].some((x) => x.name === SECOND && !secondOf(x))

/** Null when there is nothing of RustEdit's in the map that could run on a server. */
export function countOld(document: MapDocument): OldCounts | null {
  const counts: OldCounts = { wires: 0, devices: 0, bradleys: 0, ship: 0, loot: 0, shops: 0, npcs: 0, vehicles: 0, blocks: 0, objects: 0, isLocked: false }
  for (const map of document.old.values()) {
    if (map.name === SECOND) {
      const data = secondOf(map)
      if (!data) {
        counts.isLocked = true
        continue
      }
      for (const x of data.records) {
        if (x.Type === 'NPCSpawner') counts.npcs++
        else if (x.Type === 'Prefab') counts.objects++
        counts.wires += x.Data?.IOEntity?.Outputs?.filter(Boolean).length ?? 0
      }
      counts.loot += data.loot.length
      counts.shops += data.shops.length
      counts.bradleys += data.patrols.length
      if (data.ship.length) counts.ship = 1
    } else if (map.things) {
      const find = finderOf(map.things)
      for (const set of setsOf(map, document.objects.values()).values()) {
        for (const thing of set.keys()) {
          counts.devices++
          counts.wires += outputsOf(thing, find).filter((x) => x && set.has(x.thing)).length
        }
      }
    } else if (TAKEN.includes(map.name)) {
      const text = textOf(map)
      if (map.name.endsWith(':bradleypathpoints')) counts.bradleys += all(text, 'SerializedAPCPath').length
      else if (map.name.endsWith(':oceanpathpoints')) counts.ship ||= pointsIn(text).length > 2 ? 1 : 0
      else if (map.name.endsWith(':lootcontainerdata')) counts.loot += all(text, 'LootableContainerData').length
      else if (map.name.endsWith(':vendingdata')) counts.shops += all(text, 'VendingContainerData').length
      else if (map.name.endsWith(':vehiclespawnpoints')) counts.vehicles = all(text, 'PrefabData').length
      else if (map.name === BLOCKS) counts.blocks = all(text, 'BlockData').length
      else counts.npcs += all(text, 'SerializedNPCSpawner').length
    }
  }
  return Object.values(counts).some(Boolean) ? counts : null
}

function settingsOf({ path, text }: OldThing): DeviceSettings | undefined {
  const seconds = number(text, 'timerLength') || undefined
  const file = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (file.includes('cardreader')) return { level: number(text, 'accessLevel') + 1, seconds }
  if (/button|timerswitch/.test(file)) return seconds ? { seconds } : undefined
  if (/doormanipulator|doorcontroller/.test(file)) return value(text, 'doorEffect') && number(text, 'doorEffect') >= 0 ? { action: number(text, 'doorEffect') } : undefined
  if (/^rf|pager/.test(file)) return { frequency: number(text, 'frequency') }
  if (file.includes('branch')) return number(text, 'branchAmount') ? { branch: number(text, 'branchAmount') } : undefined
  if (file.includes('counter')) return { target: number(text, 'targetCounterNumber') || undefined, passthrough: isTrue(text, 'counterPassthrough') }
  if (/turret|sentry/.test(file)) return { weapon: value(text, 'autoTurretWeapon') || undefined, endlessAmmo: isTrue(text, 'unlimitedAmmo'), peacekeeper: isTrue(text, 'peaceKeeper') }
  if (value(text, 'rcIdentifier')) return { identifier: value(text, 'rcIdentifier') }
  return value(text, 'phoneName') ? { phoneName: value(text, 'phoneName') } : undefined
}

/** The settings of something RustEdit 2 has, the way Carbon knows them. */
function settingsIn({ CardReader, PressButton, TimerSwitch, RFBroadcaster, RFReceiver, ElectricalBranch, PowerCounter, CCTV_RC, DoorManipulator, Telephone, AutoTurret, BuildingBlock }: NonNullable<NewRecord['Data']>): DeviceSettings | undefined {
  const device: DeviceSettings = {
    ...(CardReader && { level: CardReader.AccessLevel || (CardReader.Level ?? 0) + 1, seconds: CardReader.Duration || undefined }),
    ...(PressButton?.PressDuration && { seconds: PressButton.PressDuration }),
    ...(TimerSwitch?.TimerLength && { seconds: TimerSwitch.TimerLength }),
    ...((RFBroadcaster ?? RFReceiver) && { frequency: (RFBroadcaster ?? RFReceiver)!.Frequency ?? 0 }),
    ...(ElectricalBranch?.BranchAmount && { branch: ElectricalBranch.BranchAmount }),
    ...(PowerCounter && { target: PowerCounter.Target || undefined, passthrough: !!PowerCounter.Passthrough }),
    ...(CCTV_RC?.Identifier && { identifier: CCTV_RC.Identifier }),
    ...(DoorManipulator?.Action !== undefined && DoorManipulator.Action >= 0 && { action: DoorManipulator.Action }),
    ...(Telephone?.PhoneName && { phoneName: Telephone.PhoneName }),
    ...(AutoTurret && { weapon: AutoTurret.WeaponShortname || undefined, endlessAmmo: !!AutoTurret.UnlimitedAmmo, peacekeeper: !!AutoTurret.PeaceKeeper }),
    ...(BuildingBlock?.Grade !== undefined && { grade: BuildingBlock.Grade }),
  }
  return Object.keys(device).length ? device : undefined
}

const KNOWN_DATA = new Set(['IOEntity', 'BaseCombatEntity', 'CardReader', 'PressButton', 'TimerSwitch', 'RFBroadcaster', 'RFReceiver', 'ElectricalBranch', 'PowerCounter', 'CCTV_RC', 'DoorManipulator', 'Telephone', 'Elevator', 'AutoTurret', 'BuildingBlock', 'Signage', 'NPCVendingMachine', 'LootContainer', 'TerrainLayerModifier'])

/** What RustEdit starts an NPC with. Whoever left these alone gets what the game has. */
const NPC_START = { roams: 30, sees: 30, hears: 10, loses: 50 }
/** RustEdit's own spread of an NPC is a number of its own, and the game has 2. */
const NPC_SPREAD = 2

/** RustEdit names the outfits an NPC can have, and picks one of them. */
const outfitNames = (x: NewRecord) => (Array.isArray(x.Loadouts) ? x.Loadouts : []).flatMap((y) => {
  const name = typeof y === 'string' ? y : (y as { Filename?: unknown; Name?: unknown } | null)?.Filename ?? (y as { Name?: unknown } | null)?.Name
  return typeof name === 'string' && name ? [name] : []
})
/** An NPC without any settings of its own. */
const PLAIN_NPC = JSON.stringify({ outfit: [], weapon: 0, damage: 1, spread: 1 })

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
/** In seconds. Nothing when neither is set. */
const delayOf = (min = 0, max = 0) => (min > 0 || max > 0 ? minutes((min + Math.max(min, max)) / 2) : undefined)

type Options = Omit<ObjectOptions, 'key' | 'kind' | 'object'>

/**
 * How to make what RustEdit's extension did into what the editor and Carbon know. RustScape writes the same data.
 * Changes nothing yet: it tells what can come along and what can't. `run` does it as one step to undo, and takes
 * RustEdit's own data out, as a server with both would do everything twice.
 */
export function planMove(document: MapDocument, itemOf: (name: string) => number | undefined, pathOf: (prefab: number) => string | undefined): MovePlan {
  if (isClosed(document)) throw new Error('Part of this map is locked or can’t be read here, so it can’t be converted.')
  const moved: MoveReport['moved'] = []
  const left: MoveReport['left'] = []
  const tell = (text: string, keys: number[] = []) => left.push({ text, keys })
  const objects: MapObject[] = []
  const gone: number[] = []
  const logic: LogicItem[] = []
  const options = new Map<number, Options>()
  const set = (key: number, change: Options) => options.set(key, { ...options.get(key), ...change })
  const place = (prefab: number, position: Vec3, rest: Partial<MapObject> = {}) => {
    const object: MapObject = { key: document.nextKey(), prefab, category: 'Decor', position, rotation: [0, 0, 0], scale: [1, 1, 1], ...rest }
    objects.push(object)
    return object
  }
  const named = [...document.old.values()]
  const textIn = (name: string) => {
    const map = named.find((x) => x.name === name || x.name === `rustedit:${name}`)
    return map ? textOf(map) : ''
  }
  const second = named.filter((x) => x.name === SECOND).map((map) => ({ map, data: secondOf(map) }))
  /** A map can have the same in both forms. Its extension goes by the newer one then. */
  const hasNew = (has: (x: NewRecord) => unknown) => second.some(({ data }) => data?.records.some(has))

  // ---------- Wires ----------

  const outputs = new Set<string>()
  const inputs = new Set<string>()
  for (const x of document.logic.values()) {
    if (x.kind !== 'wire') continue
    outputs.add(`${x.from}|${x.output}`)
    inputs.add(`${x.to}|${x.input}`)
  }
  const crowded: number[] = []
  const astray: number[] = []
  const wired = new Set<number>()
  let wires = 0
  const connect = (from: number, output: number, to: number, input: number, color: Connection['color'] = 'Gray') => {
    // One wire to each end, like in the game.
    if (outputs.has(`${from}|${output}`) || inputs.has(`${to}|${input}`)) return void crowded.push(to)
    outputs.add(`${from}|${output}`)
    inputs.add(`${to}|${input}`)
    wired.add(from).add(to)
    wires++
    logic.push({ key: document.nextKey(), kind: 'wire', from, output, to, input, color, points: [] })
  }
  /** The game has an elevator for each floor. RustEdit has one at the bottom that knows how many. */
  const stacks = new Map<number, MapObject[]>()
  const stack = (object: MapObject, floors: number) => {
    const [x, y, z] = object.position
    const all = Array.from({ length: Math.max(1, floors) }, (_, i) => (i ? place(object.prefab, [x, y + i * FLOOR, z], { rotation: object.rotation, category: object.category, group: object.group }) : object))
    all.forEach(({ key }, floor) => set(key, { isLocked: true, device: { floor, isTop: floor === all.length - 1 } }))
    stacks.set(object.key, all)
  }
  /** To the right floor, when it goes to an elevator. */
  const lead = (from: number, output: number, to: number, socket: number, color?: Connection['color']) => {
    const floors = stacks.get(to)
    if (!floors) return connect(from, output, to, socket, color)
    const floor = floors[Math.max(0, (socket - 1) >> 1)]
    if (floor) connect(from, output, floor.key, socket ? (socket - 1) & 1 : ELEVATOR_POWER, color)
    else astray.push(from)
  }
  const elevator = prefabId(ELEVATOR)
  for (const map of hasNew((x) => x.Data?.IOEntity) ? [] : named.filter((x) => x.things)) {
    const find = finderOf(map.things!)
    for (const things of setsOf(map, document.objects.values()).values()) {
      for (const [thing, object] of things) {
        if (thing.prefab === elevator) stack(object, number(thing.text, 'floors'))
        else set(object.key, { isLocked: true, device: settingsOf(thing) })
      }
      for (const [thing, object] of things) {
        outputsOf(thing, find).forEach((wire, output) => {
          const to = wire && things.get(wire.thing)
          if (wire && to) lead(object.key, output, to.key, wire.socket)
        })
      }
    }
  }

  // ---------- Loot and shops ----------

  const unknown = new Set<string>()
  const itemIn = (name: string) => {
    const item = itemOf(name)
    if (item === undefined) unknown.add(name)
    return item
  }
  const freeName = (kind: 'loot' | 'shop' | 'npc' | 'route', wanted: string) => {
    const taken = new Set([...document.logic.values(), ...logic].flatMap((x) => (x.kind === kind ? [x.name] : [])))
    let name = wanted
    for (let i = 2; taken.has(name); i++) name = `${wanted} ${i}`
    return name
  }
  const oldLoot = all(textIn('lootcontainerdata'), 'LootableContainerData').map((x): OldLoot => ({
    name: value(x, 'filename'), min: number(x, 'spawnAmountMin'), max: number(x, 'spawnAmountMax'), refresh: between(x, 'refreshRate'), respawn: between(x, 'respawnRate'),
    items: all(x, 'LootableItemData').map((y) => ({ name: value(y, 'shortname'), min: number(y, 'minimum'), max: number(y, 'maximum'), isBlueprint: isTrue(y, 'blueprint'), weight: 1 })),
  }))
  const loots = new Map<string, { name: string; respawnMinutes: number }>()
  for (const x of [...second.flatMap(({ data }) => data?.loot ?? []), ...oldLoot]) {
    if (loots.has(x.name)) continue
    const items = x.items.flatMap((y): LootProfile['items'] => {
      const item = itemIn(y.name)
      const min = Math.max(1, y.min)
      return item === undefined ? [] : [{ item, min, max: Math.max(min, y.max), weight: y.weight > 0 ? Math.round(y.weight * 1000) / 100 : 10, blueprint: y.isBlueprint }]
    })
    const name = freeName('loot', x.name || 'Loot')
    logic.push({ key: document.nextKey(), kind: 'loot', name, min: x.min, max: Math.max(x.min, x.max), refreshMinutes: Math.round(x.refresh), stays: false, items })
    loots.set(x.name, { name, respawnMinutes: x.respawn })
  }
  const oldShops = all(textIn('vendingdata'), 'VendingContainerData').map((x): OldShop => ({
    name: value(x, 'filename'), hasFixedPrices: true,
    orders: all(x, 'VendingItemData').map((y) => ({ sells: value(y, 'sellItemShortname'), amount: number(y, 'sellItemAmount'), isBlueprint: isTrue(y, 'sellItemBlueprint'), currency: value(y, 'currencyItemShortname'), price: number(y, 'currencyItemAmount'), isPaidInBlueprints: isTrue(y, 'currencyItemBlueprint') })),
  }))
  const shops = new Map<string, string>()
  let paidInBlueprints = 0
  for (const x of [...second.flatMap(({ data }) => data?.shops ?? []), ...oldShops]) {
    if (shops.has(x.name)) continue
    const orders = x.orders.flatMap((y): Shop['orders'] => {
      const item = itemIn(y.sells)
      const currency = itemIn(y.currency)
      if (item === undefined || currency === undefined) return []
      if (y.isPaidInBlueprints) {
        paidInBlueprints++
        return []
      }
      return [{ item, amount: Math.max(1, y.amount), blueprint: y.isBlueprint, currency, price: Math.max(1, y.price), stock: y.stock ?? 10, refillMinutes: y.refillMinutes ?? 10 }]
    })
    const name = freeName('shop', x.name || 'Shop')
    logic.push({ key: document.nextKey(), kind: 'shop', name, fixedPrices: x.hasFixedPrices, orders })
    shops.set(x.name, name)
  }
  const filled = new Set<number>()
  const sellers = new Set<number>()
  const nameless: number[] = []
  const fill = (key: number, profile: string) => {
    const found = loots.get(profile)
    if (!found) return void nameless.push(key)
    set(key, { loot: found.name, respawnMinutes: found.respawnMinutes })
    filled.add(key)
  }
  const stock = (key: number, profile: string) => {
    if (!shops.has(profile)) return void nameless.push(key)
    set(key, { shop: shops.get(profile) })
    sellers.add(key)
  }
  for (const object of document.objects.values()) {
    const profile = profileOf(object)
    if (!profile) continue
    const path = pathOf(object.prefab)
    const isShop = path ? VENDING.test(path) : !loots.has(profile)
    if (isShop && shops.has(profile)) stock(object.key, profile)
    else if (!isShop && loots.has(profile)) fill(object.key, profile)
  }

  // ---------- NPCs, vehicles and building blocks ----------

  const npcs: number[] = []
  const special: number[] = []
  let strangers = 0
  for (const x of hasNew((x) => x.Type === 'NPCSpawner') ? [] : all(textIn('npcspawnpoints'), 'SerializedNPCSpawner')) {
    const position = placeIn(x)
    const path = NPCS[number(x, 'npcType')]
    if (!position || !path) {
      strangers++
      continue
    }
    const { key } = place(prefabId(path), position)
    npcs.push(key)
    set(key, { respawnMinutes: minutes(between(x, 'respawn')) })
  }
  /** Something from a list in XML. */
  const fromList = (x: string) => {
    const position = vectorIn(x, 'position')
    const prefab = Number(value(x, 'id'))
    return position && prefab ? place(prefab, position, { category: value(x, 'category') || 'Decor', rotation: vectorIn(x, 'rotation') ?? [0, 0, 0], scale: vectorIn(x, 'scale') ?? [1, 1, 1] }) : null
  }
  // They come back as the rules of the map say.
  const vehicles = all(second.some((x) => x.data) ? '' : textIn('vehiclespawnpoints'), 'PrefabData').flatMap((x) => fromList(x)?.key ?? [])
  const blocks: number[] = []
  for (const x of all(textIn(BLOCKS), 'BlockData')) {
    const block = fromList(all(x, 'prefabData')[0] ?? '')
    if (!block) continue
    blocks.push(block.key)
    set(block.key, { device: { grade: number(x, 'grade') } })
  }
  if (blocks.length) for (const x of document.objects.values()) if (x.category === STAND_IN) gone.push(x.key)

  // ---------- RustEdit 2 ----------

  const outfits = new Map(second.flatMap(({ data }) => data?.outfits ?? []).map((x) => [x.name, x]))
  const oldRoutes = second.flatMap(({ data }) => data?.routes ?? [])
  const routes = new Map<string, string>()
  for (const x of oldRoutes) {
    const name = freeName('route', x.name || 'Route')
    logic.push({ key: document.nextKey(), kind: 'route', name, nodes: x.nodes, isLoop: x.isLoop })
    routes.set(`${x.entity}|${x.index}`, name)
  }
  /** Many NPCs have the same settings, so they share them here. */
  const presets = new Map<string, string>()
  const settled: number[] = []
  const walkers: number[] = []
  const manyOutfits: number[] = []
  const clothed: number[] = []
  /** The settings of an NPC, the clothes it can't have aside. */
  const settle = (x: NewRecord, key: number, hasOutfit: boolean) => {
    const other = (value: number | undefined, start: number) => (value !== undefined && value > 0 && value !== start ? value : undefined)
    const names = outfitNames(x)
    const outfit = outfits.get(names[0])
    const itemsOf = (list: { name: string; skin?: string }[] = []) => list.flatMap(({ name, skin }) => {
      const item = itemIn(name)
      return item === undefined ? [] : [{ item, skin }]
    })
    const [weapon] = itemsOf(outfit?.belt)
    const wear = itemsOf(outfit?.wear)
    const loot = x.CorpseLoot ? loots.get(x.CorpseLoot)?.name : undefined
    if (x.CorpseLoot && !loot) nameless.push(key)
    if (names.length > 1) manyOutfits.push(key)
    if (wear.length && !hasOutfit) clothed.push(key)
    const route = x.WalkPathEntity ? routes.get(`${x.WalkPathEntity}|${x.WalkPathSpline ?? 0}`) : undefined
    if (route) set(key, { route })
    if (route) walkers.push(key)
    if ((x.WalkPathEntity && !route) || x.AIZone || x.InitialSpawn === false) special.push(key)
    const npc: Omit<NpcProfile, 'key' | 'kind' | 'name'> = {
      health: other(x.Health, 0), outfit: hasOutfit ? wear : [], weapon: weapon?.item ?? 0, weaponSkin: weapon?.skin,
      damage: x.DamageScale || 1, spread: x.AimConeScale ? x.AimConeScale / NPC_SPREAD : 1,
      sees: other(x.SenseRange, NPC_START.sees), hears: other(x.ListenRange, NPC_START.hears), loses: other(x.TargetLostRange, NPC_START.loses),
      // The older ones don't walk by themselves.
      roams: hasOutfit ? x.MaxRoamDistance ?? NPC_START.roams : other(x.MaxRoamDistance, NPC_START.roams) ?? (x.MaxRoamDistance === 0 ? 0 : undefined),
      loot,
    }
    const same = JSON.stringify(npc)
    if (same === PLAIN_NPC) return
    let name = presets.get(same)
    if (!name) {
      name = freeName('npc', outfit?.name || x.CorpseLoot || 'NPC')
      presets.set(same, name)
      logic.push({ key: document.nextKey(), kind: 'npc', name, ...npc })
    }
    set(key, { npc: name })
    settled.push(key)
  }
    const placed: number[] = []
  const signs: number[] = []
  const unreadable: number[] = []
  const odd: number[] = []
  const others = new Set<string>()
  for (const { data } of second) {
    if (!data) continue
    for (const x of data.others) others.add(x)
    const vector = (x: NewRecord['Rotation'], or: Vec3): Vec3 => (x ? [x.x, x.y, x.z] : or)
    const made = new Map<number, number>()
    for (const x of data.records) {
      const rest = { rotation: vector(x.Rotation, [0, 0, 0]), scale: vector(x.Scale, [1, 1, 1]) }
      const position = vector(x.Position, [0, 0, 0])
      if (x.Type === 'NPCSpawner') {
        // The newer scientists walk better, but only the older ones can have an outfit.
        const isOld = !!x.Prefab && !x.Prefab.includes('/gen2/')
        const hasOutfit = isOld && !!outfits.get(outfitNames(x)[0])?.wear.length
        const path = !hasOutfit && OLD_SCIENTIST.test(x.Prefab ?? '') ? SCIENTIST : x.Prefab
        if (!path) {
          strangers++
          continue
        }
        const { key } = place(prefabId(path), position, rest)
        npcs.push(key)
        set(key, { respawnMinutes: x.OneTimeSpawn ? 0 : minutes(((x.RespawnDelayMin ?? 0) + (x.RespawnDelayMax ?? 0)) / 2) })
        settle(x, key, hasOutfit)
        continue
      }
      if (x.Type !== 'Prefab') {
        // Only the owner of a route that came along.
        if (x.Type === 'Spline' && oldRoutes.some((y) => y.entity === x.UniqueId)) continue
        others.add(x.Type === 'CH47LandingZone' ? 'landing zones of Chinooks' : x.Type === 'AIZone' ? 'AI zones' : `“${x.Type}”`)
        continue
      }
      const object = place(x.PrefabID!, position, { ...rest, category: String(x.Category ?? 'Decor') })
      const { key } = object
      placed.push(key)
      made.set(x.UniqueId, key)
      const settings = x.Data ?? {}
      const { IOEntity, BaseCombatEntity, Elevator, Signage, NPCVendingMachine, LootContainer } = settings
      if (Object.entries(settings).some(([name, x]) => x && !KNOWN_DATA.has(name))) odd.push(key)
      if (LootContainer?.LootProfile) fill(key, LootContainer.LootProfile)
      if (NPCVendingMachine?.VendingProfile) stock(key, NPCVendingMachine.VendingProfile)
      if (typeof BaseCombatEntity?.Indestructible === 'boolean') set(key, { isInvincible: BaseCombatEntity.Indestructible })
      const respawnMinutes = delayOf(BaseCombatEntity?.RespawnDelayMin, BaseCombatEntity?.RespawnDelayMax)
      if (respawnMinutes !== undefined) set(key, { respawnMinutes })
      const images = Signage?.Images ?? []
      if (images.some(Boolean)) {
        const pictures = images.map((image) => (isPicture(image) ? image : null))
        if (pictures.some(Boolean)) {
          set(key, { pictures })
          signs.push(key)
        }
        if (images.some((image, i) => image && !pictures[i])) unreadable.push(key)
      }
      if (x.PrefabID === elevator) stack(object, Elevator?.Floors ?? 1)
      else {
        const device = settingsIn(settings)
        if (IOEntity || device) set(key, { isLocked: true, device })
      }
    }
    for (const x of data.records) {
      x.Data?.IOEntity?.Outputs?.forEach((wire, output) => {
        const from = made.get(x.UniqueId)
        if (!wire || from === undefined) return
        const to = made.get(wire.ConnectedEntity)
        if (to === undefined) astray.push(from)
        else lead(from, output, to, wire.ConnectedSlot, WIRE_COLORS[wire.WireColor] ?? 'Gray')
      })
    }
  }

  // ---------- Bradleys and the ship ----------

  const oldPatrols = all(textIn('bradleypathpoints'), 'SerializedAPCPath').map((x): OldPatrol => ({ nodes: pointsIn(all(x, 'nodes')[0] ?? ''), respawnMinutes: 0, hasMore: pointsIn(all(x, 'interestNodes')[0] ?? '').length > 0 }))
  const newPatrols = second.flatMap(({ data }) => data?.patrols ?? [])
  const patrols = (newPatrols.length ? newPatrols : oldPatrols).filter((x) => x.nodes.length > 1)
  let last = [...document.logic.values()].filter((x) => x.kind === 'bradley').length
  for (const { nodes, isLoop, respawnMinutes } of patrols) {
    const widest = Math.max(...nodes.slice(1).map((x, i) => flatDistance(x, nodes[i])))
    const ends = flatDistance(nodes[0], nodes.at(-1)!)
    logic.push({ key: document.nextKey(), kind: 'bradley', name: `Bradley ${++last}`, nodes, isLoop: isLoop ?? (nodes.length > 2 && ends <= Math.max(NEAR, widest)), respawnMinutes })
  }
  const old = pointsIn(textIn('oceanpathpoints'))
  const ship = second.find(({ data }) => data?.ship.length)?.data!.ship ?? (old.length > 2 ? old : [])
  let hasShip = false
  if (ship.length) {
    if ([...document.logic.values()].some((x) => x.kind === 'cargo')) tell('The route of the old cargo ship, as the map already has one.')
    else {
      logic.push({ key: document.nextKey(), kind: 'cargo', nodes: ship })
      hasShip = true
    }
  }

  // ---------- All of it ----------

  const known = new Map([...document.logic.values()].flatMap((x): [number, ObjectOptions][] => (x.kind === 'options' ? [[x.object, x]] : [])))
  for (const [object, change] of options) logic.push({ ...(known.get(object) ?? { key: document.nextKey(), kind: 'options', object }), ...change })
  const taken = [...named.filter((x) => TAKEN.includes(x.name)), ...second.filter((x) => x.data).map((x) => x.map)]
  const run = () => document.edit('Convert to Carbon', () => {
    document.change('objects', objects, gone)
    document.change('logic', logic)
    document.change('old', [], taken.map((x) => x.key))
  })

  const note = (name: string, n: number, keys: Iterable<number> = []) => n && moved.push({ name, count: n, keys: [...keys] })
  note('Objects', placed.length, placed)
  note('Wires', wires, wired)
  note('Building blocks', blocks.length, blocks)
  note('NPCs', npcs.length, npcs)
  note('Settings of NPCs', presets.size, settled)
  note('Routes of NPCs', routes.size, walkers)
  note('Vehicles', vehicles.length, vehicles)
  note('Loot lists', loots.size, filled)
  note('Shops', shops.size, sellers)
  note('Pictures on signs', signs.length, signs)
  note('Bradley routes', patrols.length)
  note('Cargo ship route', Number(hasShip))

  if (patrols.some((x) => x.hasMore)) tell('The places Bradley stops to look around, and more than one on the same route. One drives there and looks around all along it.')
  if (crowded.length) tell(`${count(crowded.length, 'wire', 'wires')} into a socket that already has one. Only one fits.`, crowded)
  if (astray.length) tell(`${count(astray.length, 'wire', 'wires')} to something that isn’t on the map.`, astray)
  if (nameless.length) tell(`Loot or shops of ${count(nameless.length, 'object', 'objects')} that name a list the map doesn’t have.`, nameless)
  if (unknown.size) tell(`Items the game no longer has: ${[...unknown].map((x) => x || 'one without a name').join(', ')}.`)
  if (paidInBlueprints) tell(`${count(paidInBlueprints, 'order', 'orders')} paid for with a blueprint.`)
  if (strangers) tell(`${count(strangers, 'NPC', 'NPCs')} of a kind that isn’t known.`)
  if (special.length) tell(`AI zones, missing paths, or not being there from the start, of ${count(special.length, 'NPC', 'NPCs')}. The rest of them comes along.`, special)
  if (manyOutfits.length) tell(`More than one outfit to pick from, of ${count(manyOutfits.length, 'NPC', 'NPCs')}. They have the first.`, manyOutfits)
  if (clothed.length) tell(`Clothes of ${count(clothed.length, 'newer scientist', 'newer scientists')}, which can’t change theirs. The weapons come along.`, clothed)
  if ([...outfits.values()].some((x) => x.hasMore)) tell('What NPCs carry besides their clothes and a weapon.')
  if (oldRoutes.some((x) => x.hasMore)) tell('Stops, waits and speeds on the paths of NPCs. They walk all the way, and turn around at the end.')
  if (unreadable.length) tell(`Pictures on ${count(unreadable.length, 'sign', 'signs')} that can’t be read. Choose them again afterwards.`, unreadable)
  if (odd.length) tell(`Some settings of ${count(odd.length, 'object', 'objects')}.`, odd)
  if (others.size) tell(`Other things of RustEdit 2: ${[...others].join(', ')}.`)
  const stays = named.filter((x) => !taken.includes(x) && x.data.length).map((x) => `“${x.name.replace('rustedit:', '')}”`)
  if (stays.length) tell(`Other data of RustEdit, which stays in the map: ${stays.join(', ')}.`)
  return { moved, left, run }
}
