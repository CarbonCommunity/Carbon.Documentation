import { prefabId } from '../../server/protocol'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from './document'
import { type Connection, type DeviceSettings, type LogicItem, type LootProfile, type ObjectOptions, type Shop, WIRE_COLORS } from './logic'
import type { MapObject } from './objects'
import { finderOf, type OldThing, outputsOf, partsOf, placeIn, plain, type RustEditData, SECOND, setsOf, textOf } from './rustedit-data'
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
  /** Things only RustEdit 2 has in its own data, and that aren't on the map otherwise. */
  objects: number
  /** Its data can't be read, or holds something nobody here knows. */
  isLocked: boolean
}

const TAKEN = ['ioentitydata', 'bradleypathpoints', 'oceanpathpoints', 'lootcontainerdata', 'vendingdata', 'npcspawnpoints'].map((x) => `rustedit:${x}`)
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
/** Crates and machines say in their category which one they have, after the third colon. */
const profileOf = ({ category }: MapObject) => category.split(':').slice(3).join(':')
/** Tenths are close enough for minutes. */
const minutes = (seconds: number) => Math.round(seconds / 6) / 10

interface NewRecord {
  Type: string
  UniqueId: number
  PrefabID?: number
  Prefab?: string
  Position: { x: number; y: number; z: number }
  Rotation: { x: number; y: number; z: number }
  Scale: { x: number; y: number; z: number }
  RespawnDelayMin?: number
  RespawnDelayMax?: number
  OneTimeSpawn?: boolean
  Data?: {
    IOEntity?: { Outputs?: ({ ConnectedEntity: number; ConnectedSlot: number; WireColor: number } | null)[] }
    CardReader?: { AccessLevel: number; Duration: number }
    PressButton?: { PressDuration: number }
    DoorManipulator?: { Action: number }
    Telephone?: { PhoneName: string }
    BuildingBlock?: { Grade: number; Skin: number }
    Signage?: { Images?: unknown[] }
    [other: string]: unknown
  } | null
}

const KNOWN_PARTS = new Set(['entities', 'tropical', 'validator'])
const KNOWN_DATA = new Set(['IOEntity', 'CardReader', 'PressButton', 'DoorManipulator', 'Telephone', 'BuildingBlock', 'Signage', 'BaseCombatEntity', 'TerrainLayerModifier'])

/** What RustEdit 2 has in a map. Null when it is locked, or holds more than is known here. */
function recordsOf(map: RustEditData): NewRecord[] | null {
  const parts = partsOf(map)
  if (!parts.has('entities') || [...parts.keys()].some((x) => !KNOWN_PARTS.has(x))) return null
  try {
    const list = JSON.parse(new TextDecoder().decode(parts.get('entities')))
    return Array.isArray(list) && list.every((x) => x?.Position && (x.Type === 'Prefab' || x.Type === 'NPCSpawner')) ? list : null
  } catch {
    return null
  }
}

/** Null when there is nothing of RustEdit's in the map that could run on a server. */
export function countOld(document: MapDocument): OldCounts | null {
  const counts: OldCounts = { wires: 0, devices: 0, bradleys: 0, ship: 0, loot: 0, shops: 0, npcs: 0, objects: 0, isLocked: false }
  for (const map of document.old.values()) {
    if (map.name === SECOND) {
      const records = recordsOf(map)
      if (!records) counts.isLocked = true
      for (const x of records ?? []) {
        if (x.Type === 'NPCSpawner') counts.npcs++
        else counts.objects++
        counts.wires += x.Data?.IOEntity?.Outputs?.filter(Boolean).length ?? 0
      }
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
      if (map.name.endsWith(':bradleypathpoints')) counts.bradleys = all(text, 'SerializedAPCPath').length
      else if (map.name.endsWith(':oceanpathpoints')) counts.ship = pointsIn(text).length > 2 ? 1 : 0
      else if (map.name.endsWith(':lootcontainerdata')) counts.loot = all(text, 'LootableContainerData').length
      else if (map.name.endsWith(':vendingdata')) counts.shops = all(text, 'VendingContainerData').length
      else counts.npcs = all(text, 'SerializedNPCSpawner').length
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

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/**
 * Makes what RustEdit's extension did into what the editor and Carbon know, and takes RustEdit's own data out, as a
 * server with both would do everything twice. It is one step to undo. Tells what couldn't come along.
 */
export function takeOver(document: MapDocument, itemOf: (name: string) => number | undefined, pathOf: (prefab: number) => string | undefined): string[] {
  const left: string[] = []
  const objects: MapObject[] = []
  const logic: LogicItem[] = []
  const options = new Map<number, Omit<ObjectOptions, 'key' | 'kind' | 'object'>>()
  const set = (key: number, change: Omit<ObjectOptions, 'key' | 'kind' | 'object'>) => options.set(key, { ...options.get(key), ...change })
  const place = (prefab: number, position: Vec3, rest: Partial<MapObject> = {}) => {
    const object: MapObject = { key: document.nextKey(), prefab, category: 'Decor', position, rotation: [0, 0, 0], scale: [1, 1, 1], ...rest }
    objects.push(object)
    return object
  }
  const named = [...document.old.values()]
  const textIn = (name: string) => {
    const map = named.find((x) => x.name === `rustedit:${name}`)
    return map ? textOf(map) : ''
  }

  // ---------- Wires ----------

  const outputs = new Set<string>()
  const inputs = new Set<string>()
  for (const x of document.logic.values()) {
    if (x.kind !== 'wire') continue
    outputs.add(`${x.from}|${x.output}`)
    inputs.add(`${x.to}|${x.input}`)
  }
  let crowded = 0
  let astray = 0
  const connect = (from: number, output: number, to: number, input: number, color: Connection['color'] = 'Gray') => {
    // One wire to each end, like in the game.
    if (outputs.has(`${from}|${output}`) || inputs.has(`${to}|${input}`)) {
      crowded++
      return
    }
    outputs.add(`${from}|${output}`)
    inputs.add(`${to}|${input}`)
    logic.push({ key: document.nextKey(), kind: 'wire', from, output, to, input, color, points: [] })
  }
  const elevator = prefabId(ELEVATOR)
  for (const map of named.filter((x) => x.things)) {
    const find = finderOf(map.things!)
    for (const things of setsOf(map, document.objects.values()).values()) {
      // The game has an elevator for each floor. RustEdit has one at the bottom that knows how many.
      const floors = new Map<OldThing, MapObject[]>()
      for (const [thing, object] of things) {
        if (thing.prefab === elevator) {
          const [x, y, z] = object.position
          const stack = Array.from({ length: Math.max(1, number(thing.text, 'floors')) }, (_, i) => (i ? place(elevator, [x, y + i * FLOOR, z], { rotation: object.rotation, category: object.category, group: object.group }) : object))
          stack.forEach(({ key }, floor) => set(key, { isLocked: true, device: { floor, isTop: floor === stack.length - 1 } }))
          floors.set(thing, stack)
        } else set(object.key, { isLocked: true, device: settingsOf(thing) })
      }
      for (const [thing, object] of things) {
        outputsOf(thing, find).forEach((wire, output) => {
          const to = wire && things.get(wire.thing)
          if (!wire || !to) return
          const stack = floors.get(wire.thing)
          if (!stack) return connect(object.key, output, to.key, wire.socket)
          const floor = stack[Math.max(0, (wire.socket - 1) >> 1)]
          if (floor) connect(object.key, output, floor.key, wire.socket ? (wire.socket - 1) & 1 : ELEVATOR_POWER)
          else astray++
        })
      }
    }
  }

  // ---------- Bradleys and the ship ----------

  const paths = all(textIn('bradleypathpoints'), 'SerializedAPCPath')
  const routes = paths.map((x) => pointsIn(all(x, 'nodes')[0] ?? ''))
  let patrols = [...document.logic.values()].filter((x) => x.kind === 'bradley').length
  for (const nodes of routes) {
    if (nodes.length < 2) continue
    const widest = Math.max(...nodes.slice(1).map((x, i) => flatDistance(x, nodes[i])))
    const ends = flatDistance(nodes[0], nodes.at(-1)!)
    logic.push({ key: document.nextKey(), kind: 'bradley', name: `Bradley ${++patrols}`, nodes, isLoop: nodes.length > 2 && ends <= Math.max(NEAR, widest), respawnMinutes: 0 })
  }
  const ship = pointsIn(textIn('oceanpathpoints'))
  if (ship.length > 2) {
    if ([...document.logic.values()].some((x) => x.kind === 'cargo')) left.push('The route of RustEdit’s cargo ship, as the map already has one.')
    else logic.push({ key: document.nextKey(), kind: 'cargo', nodes: ship })
  }

  // ---------- Loot and shops ----------

  const unknown = new Set<string>()
  const itemIn = (text: string, tag: string) => {
    const name = value(text, tag)
    const item = itemOf(name)
    if (item === undefined) unknown.add(name)
    return item
  }
  const freeName = (kind: 'loot' | 'shop', wanted: string) => {
    const taken = new Set([...document.logic.values(), ...logic].flatMap((x) => (x.kind === kind ? [x.name] : [])))
    let name = wanted
    for (let i = 2; taken.has(name); i++) name = `${wanted} ${i}`
    return name
  }
  const loots = new Map<string, { name: string; respawnMinutes: number }>()
  for (const x of all(textIn('lootcontainerdata'), 'LootableContainerData')) {
    const old = value(x, 'filename')
    if (loots.has(old)) continue
    const items = all(x, 'LootableItemData').flatMap((y): LootProfile['items'] => {
      const item = itemIn(y, 'shortname')
      const min = Math.max(1, number(y, 'minimum'))
      return item === undefined ? [] : [{ item, min, max: Math.max(min, number(y, 'maximum')), weight: 10, blueprint: isTrue(y, 'blueprint') }]
    })
    const name = freeName('loot', old || 'Loot')
    const min = number(x, 'spawnAmountMin')
    logic.push({ key: document.nextKey(), kind: 'loot', name, min, max: Math.max(min, number(x, 'spawnAmountMax')), refreshMinutes: Math.round(between(x, 'refreshRate')), stays: false, items })
    loots.set(old, { name, respawnMinutes: between(x, 'respawnRate') })
  }
  const shops = new Map<string, string>()
  let paidInBlueprints = 0
  for (const x of all(textIn('vendingdata'), 'VendingContainerData')) {
    const old = value(x, 'filename')
    if (shops.has(old)) continue
    const orders = all(x, 'VendingItemData').flatMap((y): Shop['orders'] => {
      const item = itemIn(y, 'sellItemShortname')
      const currency = itemIn(y, 'currencyItemShortname')
      if (item === undefined || currency === undefined) return []
      if (isTrue(y, 'currencyItemBlueprint')) {
        paidInBlueprints++
        return []
      }
      return [{ item, amount: Math.max(1, number(y, 'sellItemAmount')), blueprint: isTrue(y, 'sellItemBlueprint'), currency, price: Math.max(1, number(y, 'currencyItemAmount')), stock: 10, refillMinutes: 10 }]
    })
    const name = freeName('shop', old || 'Shop')
    logic.push({ key: document.nextKey(), kind: 'shop', name, fixedPrices: true, orders })
    shops.set(old, name)
  }
  for (const object of document.objects.values()) {
    const profile = profileOf(object)
    if (!profile) continue
    const path = pathOf(object.prefab)
    const isShop = path ? VENDING.test(path) : !loots.has(profile)
    if (isShop && shops.has(profile)) set(object.key, { shop: shops.get(profile) })
    else if (!isShop && loots.has(profile)) {
      const { name, respawnMinutes } = loots.get(profile)!
      set(object.key, { loot: name, respawnMinutes })
    }
  }

  // ---------- NPCs ----------

  let strangers = 0
  for (const x of all(textIn('npcspawnpoints'), 'SerializedNPCSpawner')) {
    const position = placeIn(x)
    const path = NPCS[number(x, 'npcType')]
    if (!position || !path) strangers++
    else set(place(prefabId(path), position).key, { respawnMinutes: minutes(between(x, 'respawn')) })
  }

  // ---------- RustEdit 2 ----------

  let pictures = 0
  let odd = 0
  const second = named.filter((x) => x.name === SECOND).map((map) => ({ map, records: recordsOf(map) }))
  for (const { records } of second) {
    const vector = ({ x, y, z }: NewRecord['Position']): Vec3 => [x, y, z]
    const made = new Map<number, number>()
    for (const x of records ?? []) {
      const rest = { rotation: vector(x.Rotation), scale: vector(x.Scale) }
      if (x.Type === 'NPCSpawner') {
        const path = OLD_SCIENTIST.test(x.Prefab ?? '') ? SCIENTIST : x.Prefab
        if (!path) strangers++
        else set(place(prefabId(path), vector(x.Position), rest).key, { respawnMinutes: x.OneTimeSpawn ? 0 : minutes(((x.RespawnDelayMin ?? 0) + (x.RespawnDelayMax ?? 0)) / 2) })
        continue
      }
      const { key } = place(x.PrefabID!, vector(x.Position), rest)
      made.set(x.UniqueId, key)
      const { IOEntity, CardReader, PressButton, DoorManipulator, Telephone, BuildingBlock, Signage } = x.Data ?? {}
      if (Object.keys(x.Data ?? {}).some((name) => !KNOWN_DATA.has(name))) odd++
      if (Signage?.Images?.some(Boolean)) pictures++
      const device: DeviceSettings = {
        ...(CardReader && { level: CardReader.AccessLevel, seconds: CardReader.Duration || undefined }),
        ...(PressButton?.PressDuration && { seconds: PressButton.PressDuration }),
        ...(DoorManipulator && { action: DoorManipulator.Action }),
        ...(Telephone?.PhoneName && { phoneName: Telephone.PhoneName }),
        ...(BuildingBlock && { grade: BuildingBlock.Grade }),
      }
      const hasDevice = Object.keys(device).length > 0
      if (IOEntity || hasDevice) set(key, { isLocked: true, device: hasDevice ? device : undefined })
    }
    for (const x of records ?? []) {
      x.Data?.IOEntity?.Outputs?.forEach((wire, output) => {
        if (!wire) return
        const to = made.get(wire.ConnectedEntity)
        if (to === undefined) astray++
        else connect(made.get(x.UniqueId)!, output, to, wire.ConnectedSlot, WIRE_COLORS[wire.WireColor] ?? 'Gray')
      })
    }
  }

  // ---------- All of it ----------

  const known = new Map([...document.logic.values()].flatMap((x): [number, ObjectOptions][] => (x.kind === 'options' ? [[x.object, x]] : [])))
  for (const [object, change] of options) logic.push({ ...(known.get(object) ?? { key: document.nextKey(), kind: 'options', object }), ...change })
  const gone = [...named.filter((x) => TAKEN.includes(x.name)), ...second.filter((x) => x.records).map((x) => x.map)]
  document.edit('Use RustEdit’s data with Carbon', () => {
    document.change('objects', objects)
    document.change('logic', logic)
    document.change('old', [], gone.map((x) => x.key))
  })

  if (paths.some((x) => pointsIn(all(x, 'interestNodes')[0] ?? '').length)) left.push('The places Bradley stops to look around. It now does so all along its route.')
  if (crowded) left.push(`${count(crowded, 'wire', 'wires')} into a socket that already has one. Only one fits.`)
  if (astray) left.push(`${count(astray, 'wire', 'wires')} to something that isn’t on the map.`)
  if (unknown.size) left.push(`Items the game no longer has: ${[...unknown].map((x) => x || 'one without a name').join(', ')}.`)
  if (paidInBlueprints) left.push(`${count(paidInBlueprints, 'order', 'orders')} paid for with a blueprint.`)
  if (strangers) left.push(`${count(strangers, 'NPC', 'NPCs')} of a kind that isn’t known.`)
  if (pictures) left.push(`Pictures on ${count(pictures, 'sign', 'signs')}.`)
  if (odd) left.push(`Some settings of ${count(odd, 'object', 'objects')}.`)
  if (named.some((x) => x.name === 'rustedit:vehiclespawnpoints')) left.push('Vehicles. They stay in RustEdit’s own data.')
  if (second.some((x) => !x.records)) left.push('What RustEdit 2 has locked. It stays in the map as it was.')
  return left
}
