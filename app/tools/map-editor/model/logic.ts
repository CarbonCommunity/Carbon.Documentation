import type { Vec3 } from '../format/world-file'
import { type MapZone, type ZoneFile, zoneFile, zoneItem } from './zones'

/**
 * What a map can hold besides what the game reads. It goes into the map file as a grid named `carbon`: the
 * game passes over names it doesn't know, and Carbon reads it when the server starts.
 */
export const LOGIC_MAP = 'carbon'
export const LOGIC_VERSION = 1
/** Carbon from before there were zones, settings of devices and pictures says so when it reads a map with some. */
const ZONES_VERSION = 2
/** The same for settings and routes of NPCs, and health. */
const NPCS_VERSION = 3

export const WIRE_COLORS = ['Gray', 'Red', 'Green', 'Blue', 'Yellow', 'Pink', 'Purple', 'Orange', 'White', 'LightBlue', 'Invisible'] as const
export type WireColor = (typeof WIRE_COLORS)[number]

export interface CargoPath {
  key: number
  kind: 'cargo'
  /** The ship follows these around, and then starts over. */
  nodes: Vec3[]
}

export interface BradleyPath {
  key: number
  kind: 'bradley'
  name: string
  nodes: Vec3[]
  /** The last point leads back to the first. */
  isLoop: boolean
  /** Minutes until a new one comes. 0 leaves it to the server's own setting. */
  respawnMinutes: number
}

export interface Connection {
  key: number
  kind: 'wire'
  from: number
  output: number
  to: number
  input: number
  color: WireColor
  /** Where the wire bends on the way, in the world. */
  points: Vec3[]
}

/** Settings of single devices, as they come from maps made with RustEdit. Carbon looks for the same names. */
export interface DeviceSettings {
  /** How long a door stays open, a button stays pressed, or a timer runs. */
  seconds?: number
  /** The card it takes: 1 green, 2 blue, 3 red. */
  level?: number
  frequency?: number
  /** Power a branch sends its second way. */
  branch?: number
  /** What a counter counts to. */
  target?: number
  passthrough?: boolean
  /** The name of a camera. */
  identifier?: string
  phoneName?: string
  /** What a door controller does with power: 0 closes, 1 opens, 2 turns it around. */
  action?: number
  /** What a turret holds. */
  weapon?: string
  endlessAmmo?: boolean
  peacekeeper?: boolean
  /** Which floor an elevator is, 0 is the lowest. */
  floor?: number
  isTop?: boolean
  /** 0 is twigs, 4 is armored. */
  grade?: number
}

/** How something a server spawns behaves. Only what isn't left to the game is set. */
export interface ObjectOptions {
  key: number
  kind: 'options'
  object: number
  /** Nothing can damage it. */
  isInvincible?: boolean
  /** Can't be picked up, turned or wired by players. */
  isLocked?: boolean
  /** Doors, switches and the like start this way. */
  isOn?: boolean
  /** Runs without power. */
  isPowered?: boolean
  code?: string
  skin?: string
  /** What is painted on a sign or a frame: PNG files as base64, one for each of its pictures. */
  pictures?: (string | null)[]
  /** Minutes until it's back after it's gone, 0 is never. Left out, the rules of the map say it. */
  respawnMinutes?: number
  /** The name of a loot profile. */
  loot?: string
  /** The name of a shop. */
  shop?: string
  device?: DeviceSettings
  /** How much damage it takes. NPCs have theirs in their settings. */
  health?: number
  /** The name of the settings an NPC has. */
  npc?: string
  /** The name of the route an NPC walks. */
  route?: string
}

/** What holds for everything placed on the map. The minutes are how long it takes to come back, 0 is never. */
export interface MapRules {
  lootMinutes: number
  resourceMinutes: number
  junkPileMinutes: number
  npcMinutes: number
  vehicleMinutes: number
  /** Nothing damages the rest: doors, furniture, lights. */
  protect: boolean
}

export const RULES: Readonly<MapRules> = { lootMinutes: 10, resourceMinutes: 15, junkPileMinutes: 30, npcMinutes: 10, vehicleMinutes: 30, protect: true }

export interface LootEntry {
  item: number
  min: number
  max: number
  /** How likely it is, compared to the others. */
  weight: number
  blueprint: boolean
}

export interface LootProfile {
  key: number
  kind: 'loot'
  name: string
  /** How many different items there are, at least and at most. */
  min: number
  max: number
  refreshMinutes: number
  /** It's still there after someone took everything. */
  stays: boolean
  items: LootEntry[]
}

export interface ShopOrder {
  item: number
  amount: number
  blueprint: boolean
  currency: number
  price: number
  stock: number
  refillMinutes: number
}

export interface Shop {
  key: number
  kind: 'shop'
  name: string
  /** Prices stay the same, no matter how much is sold. */
  fixedPrices: boolean
  orders: ShopOrder[]
}

/** How some of the NPCs are. What is left out stays as the game has it. */
export interface NpcProfile {
  key: number
  kind: 'npc'
  name: string
  health?: number
  /** Only for NPCs with an inventory. The newer scientists have none. */
  outfit: { item: number; skin?: string }[]
  /** 0 is the one they have anyway. */
  weapon: number
  weaponSkin?: string
  /** How many times the damage they do, and how many times as far their shots go astray. */
  damage: number
  spread: number
  /** Metres. */
  sees?: number
  hears?: number
  /** How far they go after someone. */
  loses?: number
  /** How far they walk away from their place, 0 is not at all. A route goes first. */
  roams?: number
  /** The name of the loot in their corpses. */
  loot?: string
}

/** A way for NPCs to walk. When it isn't a loop they go back and forth. */
export interface NpcRoute {
  key: number
  kind: 'route'
  name: string
  nodes: Vec3[]
  isLoop: boolean
}

export type LogicItem = NpcProfile | NpcRoute | CargoPath | BradleyPath | Connection | ObjectOptions | LootProfile | Shop | MapZone | ({ key: number; kind: 'rules' } & MapRules)

interface ObjectRef {
  /** Its place in the file's list. */
  index: number
  prefab: number
  position: Vec3
}

/** The way it is in the file. WorldExtras in Carbon reads the same names. */
export interface LogicFile {
  version: number
  cargo?: Vec3[]
  bradley?: { name: string; loop: boolean; respawnMinutes: number; nodes: Vec3[] }[]
  connections?: { from: ObjectRef; output: number; to: ObjectRef; input: number; color: string; points: Vec3[] }[]
  entities?: { entity: ObjectRef; invincible?: boolean; locked?: boolean; on?: boolean; powered?: boolean; code?: string; skin?: string; pictures?: number[]; respawnMinutes?: number; loot?: string; shop?: string; device?: DeviceSettings; health?: number; npc?: string; route?: string }[]
  /** Each only once, however many signs have it. Entities have their places in here, -1 where they have none. */
  pictures?: string[]
  rules?: MapRules
  loot?: Omit<LootProfile, 'key' | 'kind'>[]
  shops?: Omit<Shop, 'key' | 'kind'>[]
  npcs?: Omit<NpcProfile, 'key' | 'kind'>[]
  routes?: { name: string; loop: boolean; nodes: Vec3[] }[]
  zones?: ZoneFile[]
  /** Only for the editor: which objects belong together. */
  groups?: number[][]
  /** The objects whose scale someone chose. Carbon tells players the size of those the server spawns. */
  scaled?: number[]
}

export interface Placed {
  key: number
  prefab: number
  position: Vec3
  scale: Vec3
  isScaled?: boolean
  group?: number
}

const round = (value: number) => Math.round(value * 1000) / 1000
const roundAll = (nodes: Vec3[]) => nodes.map((x) => x.map(round) as Vec3)

/** For files somebody made: a picture that can be shown and sent to players. */
export const isPicture = (x: unknown): x is string => typeof x === 'string' && /^iVBORw0KGgo[\w+/]+=*$/.test(x)

/** Puts each picture in a list once, and gives their places in it. */
function pictureList() {
  const list: string[] = []
  const places = new Map<string, number>()
  const placeOf = (picture: string | null) => {
    if (!picture) return -1
    let place = places.get(picture)
    if (place === undefined) places.set(picture, (place = list.push(picture) - 1))
    return place
  }
  return { list, placesOf: (pictures: (string | null)[]) => pictures.map(placeOf) }
}

function picturesAt(places: unknown, list: unknown): (string | null)[] | undefined {
  if (!Array.isArray(places) || !Array.isArray(list)) return undefined
  const pictures = places.map((x) => (isPicture(list[x]) ? list[x] : null))
  return pictures.some(Boolean) ? pictures : undefined
}

/** All of the logic as text, for where it's kept while someone works. */
export function packLogic(items: Iterable<LogicItem>): string {
  const { list, placesOf } = pictureList()
  const packed = Array.from(items, (x) => (x.kind === 'options' && x.pictures ? { ...x, pictures: placesOf(x.pictures) } : x))
  return JSON.stringify(list.length ? { items: packed, pictures: list } : packed)
}

export function unpackLogic(text: string): LogicItem[] {
  const packed = JSON.parse(text)
  if (Array.isArray(packed)) return packed
  return packed.items.map((x: any) => (x.pictures ? { ...x, pictures: picturesAt(x.pictures, packed.pictures) } : x))
}

export function logicFile(items: Iterable<LogicItem>, objects: Placed[]): LogicFile {
  const index = new Map(objects.map((x, i) => [x.key, i]))
  const ref = (key: number): ObjectRef | null => {
    const at = index.get(key)
    return at === undefined ? null : { index: at, prefab: objects[at].prefab, position: objects[at].position }
  }
  const file: LogicFile = { version: LOGIC_VERSION, rules: { ...RULES } }
  const { list, placesOf } = pictureList()
  const needs = (version: number) => (file.version = Math.max(file.version, version))
  for (const item of items) {
    if (item.kind === 'cargo') {
      if (item.nodes.length > 2) file.cargo = roundAll(item.nodes)
    } else if (item.kind === 'bradley') {
      if (item.nodes.length > 1) (file.bradley ??= []).push({ name: item.name, loop: item.isLoop, respawnMinutes: item.respawnMinutes, nodes: roundAll(item.nodes) })
    } else if (item.kind === 'wire') {
      const from = ref(item.from)
      const to = ref(item.to)
      if (from && to) (file.connections ??= []).push({ from, output: item.output, to, input: item.input, color: item.color, points: roundAll(item.points) })
    } else if (item.kind === 'rules') {
      const { key: _, kind: __, ...rules } = item
      file.rules = rules
    } else if (item.kind === 'loot') {
      const { key: _, kind: __, ...loot } = item
      ;(file.loot ??= []).push({ ...loot, items: loot.items.filter((x) => x.item) })
    } else if (item.kind === 'shop') {
      const { key: _, kind: __, ...shop } = item
      ;(file.shops ??= []).push({ ...shop, orders: shop.orders.filter((x) => x.item && x.currency) })
    } else if (item.kind === 'zone') {
      needs(ZONES_VERSION)
      ;(file.zones ??= []).push(zoneFile(item))
    } else if (item.kind === 'npc') {
      needs(NPCS_VERSION)
      const { key: _, kind: __, ...npc } = item
      ;(file.npcs ??= []).push({ ...npc, outfit: npc.outfit.filter((x) => x.item) })
    } else if (item.kind === 'route') {
      if (item.nodes.length < 2) continue
      needs(NPCS_VERSION)
      ;(file.routes ??= []).push({ name: item.name, loop: item.isLoop, nodes: roundAll(item.nodes) })
    } else {
      const entity = ref(item.object)
      const { isInvincible, isLocked, isOn, isPowered, code, skin, pictures, respawnMinutes, loot, shop, device, health, npc, route } = item
      const options = { invincible: isInvincible, locked: isLocked, on: isOn, powered: isPowered, code: code || undefined, skin: skin || undefined, pictures: entity && pictures?.some(Boolean) ? placesOf(pictures) : undefined, respawnMinutes, loot, shop, device, health, npc, route }
      if (entity && (device || options.pictures)) needs(ZONES_VERSION)
      if (entity && (health !== undefined || npc || route)) needs(NPCS_VERSION)
      if (entity && Object.values(options).some((x) => x !== undefined)) (file.entities ??= []).push({ entity, ...options })
    }
  }
  if (list.length) file.pictures = list
  const groups = new Map<number, number[]>()
  objects.forEach((x, i) => {
    if (x.group === undefined) return
    const group = groups.get(x.group)
    if (group) group.push(i)
    else groups.set(x.group, [i])
  })
  const together = [...groups.values()].filter((x) => x.length > 1)
  if (together.length) file.groups = together
  const scaled = objects.flatMap((x, i) => (x.isScaled && x.scale.some((v) => v !== 1) ? [i] : []))
  if (scaled.length) file.scaled = scaled
  return file
}

/** Reads it back. Whatever points at objects that aren't there is left out. */
export function logicItems(file: LogicFile, keys: number[], nextKey: () => number): LogicItem[] {
  const items: LogicItem[] = []
  const color = (name: string) => (WIRE_COLORS.includes(name as WireColor) ? (name as WireColor) : 'Gray')
  if (file.cargo?.length) items.push({ key: nextKey(), kind: 'cargo', nodes: file.cargo })
  for (const x of file.bradley ?? []) items.push({ key: nextKey(), kind: 'bradley', name: x.name, isLoop: x.loop, respawnMinutes: x.respawnMinutes ?? 0, nodes: x.nodes })
  for (const x of file.connections ?? []) {
    const from = keys[x.from.index]
    const to = keys[x.to.index]
    if (from !== undefined && to !== undefined) items.push({ key: nextKey(), kind: 'wire', from, output: x.output, to, input: x.input, color: color(x.color), points: x.points ?? [] })
  }
  for (const x of file.entities ?? []) {
    const object = keys[x.entity.index]
    if (object !== undefined) items.push({ key: nextKey(), kind: 'options', object, isInvincible: x.invincible, isLocked: x.locked, isOn: x.on, isPowered: x.powered, code: x.code, skin: x.skin, pictures: picturesAt(x.pictures, file.pictures), respawnMinutes: x.respawnMinutes, loot: x.loot, shop: x.shop, device: x.device, health: x.health, npc: x.npc, route: x.route })
  }
  if (file.rules) items.push({ ...RULES, ...file.rules, key: nextKey(), kind: 'rules' })
  for (const x of file.loot ?? []) items.push({ ...x, key: nextKey(), kind: 'loot' })
  for (const x of file.shops ?? []) items.push({ ...x, key: nextKey(), kind: 'shop' })
  for (const x of file.npcs ?? []) items.push({ ...x, outfit: x.outfit ?? [], weapon: x.weapon ?? 0, damage: x.damage ?? 1, spread: x.spread ?? 1, key: nextKey(), kind: 'npc' })
  for (const x of file.routes ?? []) items.push({ key: nextKey(), kind: 'route', name: x.name, isLoop: x.loop, nodes: x.nodes })
  for (const x of file.zones ?? []) items.push(zoneItem(x, nextKey()))
  return items
}
