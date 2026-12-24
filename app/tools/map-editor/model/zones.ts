import type { Vec3 } from '../format/world-file'

export type ZoneShape = 'sphere' | 'box' | 'outline'
export type ZoneRule = 'noBuild' | 'noPvp' | 'noRaid' | 'noDecay' | 'noSleeperLoot' | 'noVehicles' | 'safeZone'
export type ZoneMarker = 'none' | 'name' | 'area' | 'both'

/** Scientists or animals that live in a zone. */
export interface ZoneNpcs {
  prefab: string
  count: number
  /** Minutes until the next one comes after one died, 0 is never. */
  respawnMinutes: number
}

/** An area with rules, enforced by Carbon. */
export interface MapZone {
  key: number
  kind: 'zone'
  /** Zones find each other by it. */
  name: string
  color: string
  shape: ZoneShape
  /** The middle of a sphere or box, and where players who are sent here arrive. */
  position: Vec3
  radius: number
  size: [number, number]
  /** Degrees, clockwise from above. */
  turn: number
  nodes: Vec3[]
  /** How far down and up a box or outline goes. */
  bottom: number
  top: number
  rules: ZoneRule[]
  radiation: number
  comfort: number
  /** Null leaves it to the weather. */
  temperature: number | null
  enter: string
  leave: string
  /** The name shows above the health of players who are in it. */
  status: boolean
  map: ZoneMarker
  /** The zone players are sent to when they stay. */
  target: string
  targetSeconds: number
  npcs: ZoneNpcs | null
}

/** The way it is in the file, where only what's set is written. */
export type ZoneFile = Pick<MapZone, 'name' | 'shape' | 'position'> & Partial<Omit<MapZone, 'key' | 'kind'>>

export const ZONE_RULES: { id: ZoneRule; name: string; short: string; about: string }[] = [
  { id: 'noBuild', name: 'No building', short: 'no building', about: 'Players can’t build or place anything.' },
  { id: 'noPvp', name: 'No PvP', short: 'no PvP', about: 'Players can’t hurt each other when one of them is in here. NPCs still can.' },
  { id: 'noRaid', name: 'No raiding', short: 'no raiding', about: 'Players can’t damage what others built.' },
  { id: 'noDecay', name: 'No decay', short: 'no decay', about: 'What players built stays without upkeep.' },
  { id: 'noSleeperLoot', name: 'No sleeper looting', short: 'no looting of sleepers', about: 'Nobody can loot players who are asleep.' },
  { id: 'noVehicles', name: 'No vehicles', short: 'no vehicles', about: 'Nobody can get in, and who drives in has to get out. Helicopters can pass.' },
  { id: 'safeZone', name: 'Safe zone', short: 'safe zone', about: 'Works like the Outpost: who pulls a weapon or attacks is hostile, and who sleeps here too long dies.' },
]

const NPC = 'assets/rust.ai/agents/'
export const ZONE_NPCS: { prefab: string; name: string }[] = [
  { prefab: `${NPC}npcplayer/humannpc/scientist/gen2/scientist2.prefab`, name: 'Scientists' },
  { prefab: `${NPC}npcplayer/humannpc/scientist/gen2/scientist2.shotgun.prefab`, name: 'Scientists with shotguns' },
  { prefab: `${NPC}npcplayer/humannpc/scientist/gen2/scientist2.heavy.prefab`, name: 'Heavy scientists' },
  { prefab: `${NPC}npcplayer/humannpc/tunneldweller/npc_tunneldweller.prefab`, name: 'Tunnel dwellers' },
  { prefab: 'assets/prefabs/npc/scarecrow/scarecrow.prefab', name: 'Scarecrows' },
  { prefab: `${NPC}wolf/wolf2.prefab`, name: 'Wolves' },
  { prefab: `${NPC}bear/bear.prefab`, name: 'Bears' },
  { prefab: `${NPC}bear/polarbear.prefab`, name: 'Polar bears' },
  { prefab: `${NPC}boar/boar.prefab`, name: 'Boars' },
  { prefab: `${NPC}stag/stag.prefab`, name: 'Stags' },
  { prefab: `${NPC}chicken/chicken.prefab`, name: 'Chickens' },
  { prefab: `${NPC}panther/panther.prefab`, name: 'Panthers' },
  { prefab: `${NPC}tiger/tiger.prefab`, name: 'Tigers' },
  { prefab: `${NPC}crocodile/crocodile.prefab`, name: 'Crocodiles' },
]

/** What a new zone starts with. */
export const ZONE_PRESETS: { id: string; name: string; about: string; zone: Partial<MapZone> }[] = [
  { id: 'empty', name: 'Nothing yet', about: 'Only a name. You set the rest.', zone: { name: 'Zone' } },
  { id: 'safe', name: 'Safe zone', about: 'Like the Outpost, with nothing built in it.', zone: { name: 'Safe zone', color: '#6fbf5b', rules: ['safeZone', 'noBuild', 'noSleeperLoot'], status: true, map: 'both', enter: 'Welcome to {zone}.', leave: 'You are leaving {zone}.' } },
  { id: 'build', name: 'No building', about: 'Keeps a place free.', zone: { name: 'No building', color: '#e0a040', rules: ['noBuild'] } },
  { id: 'peace', name: 'No PvP', about: 'Players can’t hurt each other or raid.', zone: { name: 'Peaceful zone', color: '#4aa8e0', rules: ['noPvp', 'noRaid', 'noSleeperLoot'], status: true, map: 'area' } },
  { id: 'radiation', name: 'Radiation', about: 'Needs good clothes.', zone: { name: 'Radiation', color: '#c8d43a', radiation: 25, rules: ['noBuild'], enter: 'The air here is radioactive.' } },
  { id: 'camp', name: 'Scientist camp', about: 'Five scientists that come back.', zone: { name: 'Scientist camp', color: '#e0584a', npcs: { prefab: ZONE_NPCS[0].prefab, count: 5, respawnMinutes: 15 }, map: 'name' } },
  { id: 'portal', name: 'Teleporter', about: 'Draw two, and players go from one to the other.', zone: { name: 'Teleporter', color: '#a678e8', targetSeconds: 3 } },
]

const EMPTY: Omit<MapZone, 'key' | 'kind' | 'shape' | 'position'> = {
  name: 'Zone', color: '#5fc4b8', radius: 0, size: [0, 0], turn: 0, nodes: [], bottom: 0, top: 0, rules: [], radiation: 0, comfort: 0, temperature: null,
  enter: '', leave: '', status: false, map: 'none', target: '', targetSeconds: 3, npcs: null,
}

/** A zone doesn't get smaller than this. */
export const LEAST = 1
/** How far a new zone goes over the highest and under the lowest ground in it. */
const ABOVE = 50
const BELOW = 10

type HeightAt = (x: number, z: number) => number

export const zonesIn = (items: Iterable<{ kind: string }>) => [...items].filter((x): x is MapZone => x.kind === 'zone')

export function freeZoneName(zones: MapZone[], wanted: string, own?: number) {
  const isTaken = (name: string) => zones.some((x) => x.key !== own && x.name.toLowerCase() === name.toLowerCase())
  // Teleporter 2 becomes Teleporter 3, not Teleporter 2 2.
  const base = isTaken(wanted) ? wanted.replace(/ \d+$/, '') : wanted
  let name = base
  for (let i = 2; isTaken(name); i++) name = `${base} ${i}`
  return name
}

export function newZone(key: number, zones: MapZone[], preset: string, shape: Pick<MapZone, 'shape' | 'position'> & Partial<MapZone>, heightAt: HeightAt): MapZone {
  const { zone } = ZONE_PRESETS.find((x) => x.id === preset) ?? ZONE_PRESETS[0]
  const made: MapZone = { ...EMPTY, ...structuredClone(zone), ...shape, key, kind: 'zone' }
  made.name = freeZoneName(zones, made.name)
  // Two teleporters that don't lead anywhere yet belong together.
  if (preset === 'portal') made.target = zones.findLast((x) => zone.color === x.color && x.targetSeconds > 0 && (!x.target || !zones.some((other) => other.name === x.target)))?.name ?? ''
  // Players walk into a teleporter, nobody should fly into one.
  return fitted(made, heightAt, preset === 'portal' ? 4 : ABOVE)
}

// ---------- Shapes ----------

const RAD = Math.PI / 180
/** From the sides of a box to the map. */
export const turned = (turn: number, x: number, z: number): [number, number] => [x * Math.cos(turn * RAD) + z * Math.sin(turn * RAD), z * Math.cos(turn * RAD) - x * Math.sin(turn * RAD)]

/** The way around a zone from above. */
export function outlineOf({ shape, position: [x, , z], radius, size: [width, depth], turn, nodes }: MapZone): [number, number][] {
  if (shape === 'outline') return nodes.map((p) => [p[0], p[2]])
  if (shape === 'box') return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => turned(turn, (a * width) / 2, (b * depth) / 2)).map(([a, b]) => [x + a, z + b])
  return Array.from({ length: 64 }, (_, i) => [x + Math.sin((i / 32) * Math.PI) * radius, z + Math.cos((i / 32) * Math.PI) * radius])
}

export function isIn(outline: [number, number][], x: number, z: number) {
  let inside = false
  for (let i = 0, last = outline.length - 1; i < outline.length; last = i++) {
    const [ax, az] = outline[last]
    const [bx, bz] = outline[i]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside
  }
  return inside
}

export function areaOf(outline: [number, number][]) {
  let sum = 0
  for (let i = 0, last = outline.length - 1; i < outline.length; last = i++) sum += outline[last][0] * outline[i][1] - outline[i][0] * outline[last][1]
  return Math.abs(sum) / 2
}

/** The sides of an outline must not cross, or it isn't clear what is inside. */
export function isCrossed(outline: [number, number][]) {
  const side = (a: number[], b: number[], c: number[]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  const count = outline.length
  for (let i = 0; i < count; i++) {
    for (let k = i + 2; k < count; k++) {
      if (!i && k === count - 1) continue
      const [a, b, c, d] = [outline[i], outline[i + 1], outline[k], outline[(k + 1) % count]]
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true
    }
  }
  return false
}

/** The middle of the ground an outline covers. */
export function middleOfOutline(outline: [number, number][]): [number, number] {
  let [sum, x, z] = [0, 0, 0]
  const [ox, oz] = outline[0]
  for (let i = 0, last = outline.length - 1; i < outline.length; last = i++) {
    const [ax, az, bx, bz] = [outline[last][0] - ox, outline[last][1] - oz, outline[i][0] - ox, outline[i][1] - oz]
    const part = ax * bz - bx * az
    sum += part
    x += (ax + bx) * part
    z += (az + bz) * part
  }
  return Math.abs(sum) < 1e-6 ? [ox, oz] : [ox + x / (3 * sum), oz + z / (3 * sum)]
}

/** The lowest and the highest ground in a zone. */
export function groundIn(zone: MapZone, heightAt: HeightAt): [number, number] {
  const outline = outlineOf(zone)
  const xs = outline.map((x) => x[0])
  const zs = outline.map((x) => x[1])
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  let [low, high] = [Infinity, -Infinity]
  const note = (x: number, z: number) => {
    const y = heightAt(x, z)
    low = Math.min(low, y)
    high = Math.max(high, y)
  }
  for (const [x, z] of outline) note(x, z)
  for (let i = 1; i < 24; i++) {
    for (let k = 1; k < 24; k++) {
      const [x, z] = [x0 + ((x1 - x0) * i) / 24, z0 + ((z1 - z0) * k) / 24]
      if (isIn(outline, x, z)) note(x, z)
    }
  }
  return [low, high]
}

const round = (x: number, step = 0.1) => Number((Math.round(x / step) * step).toFixed(3))

/** From well under the ground to well over it. Above the sea, the water counts as ground. */
export function fitted(zone: MapZone, heightAt: HeightAt, above = ABOVE): MapZone {
  if (zone.shape === 'sphere') return zone
  const [low, high] = groundIn(zone, heightAt)
  return { ...zone, bottom: round(low - BELOW), top: round(Math.max(high, 0) + above) }
}

/** Another place or size, as far over and under the ground as before. */
export function reshaped(zone: MapZone, change: Partial<MapZone>, heightAt: HeightAt): MapZone {
  const next = { ...zone, ...change }
  if (next.shape === 'outline') {
    const [x, z] = middleOfOutline(outlineOf(next))
    next.position = [x, heightAt(x, z), z]
  }
  if (next.shape === 'sphere') return next
  const [low, high] = groundIn(zone, heightAt)
  const [newLow, newHigh] = groundIn(next, heightAt)
  return { ...next, bottom: round(zone.bottom + newLow - low), top: round(zone.top + Math.max(newHigh, 0) - Math.max(high, 0)) }
}

export function movedTo(zone: MapZone, x: number, z: number, heightAt: HeightAt): MapZone {
  const [dx, dz] = [x - zone.position[0], z - zone.position[2]]
  // A ball keeps its height over the ground too.
  const y = heightAt(x, z) + (zone.shape === 'sphere' ? zone.position[1] - heightAt(zone.position[0], zone.position[2]) : 0)
  return reshaped(zone, { position: [x, y, z], nodes: zone.nodes.map(([a, , b]) => [a + dx, heightAt(a + dx, b + dz), b + dz]) }, heightAt)
}

// ---------- In words ----------

const npcName = (prefab: string) => ZONE_NPCS.find((x) => x.prefab === prefab)?.name ?? 'NPCs'

/** What a zone does, for lists. */
export function zoneText({ rules, radiation, comfort, temperature, target, npcs, enter, leave, status, map }: MapZone) {
  const parts = ZONE_RULES.filter((x) => rules.includes(x.id)).map((x) => x.short)
  if (radiation) parts.push('radiation')
  if (comfort) parts.push('comfort')
  if (temperature !== null) parts.push(`${temperature} °C`)
  if (target) parts.push(`to ${target}`)
  if (npcs?.count) parts.push(`${npcs.count} ${npcName(npcs.prefab).toLowerCase()}`)
  if (!parts.length && (enter || leave)) parts.push('messages')
  if (!parts.length && (status || map !== 'none')) parts.push('only its name')
  const text = parts.join(', ')
  return text ? text[0].toUpperCase() + text.slice(1) : 'Does nothing yet'
}
export const doesNothing = (zone: MapZone) => zoneText(zone) === 'Does nothing yet'

// ---------- The file ----------

const exact = (x: number) => Math.round(x * 1000) / 1000
const all = (x: Vec3) => x.map(exact) as Vec3

export function zoneFile(zone: MapZone): ZoneFile {
  const { name, color, shape, position, radius, size, turn, nodes, bottom, top, rules, radiation, comfort, temperature, enter, leave, status, map, target, targetSeconds, npcs } = zone
  return {
    name, color, shape, position: all(position),
    ...(shape === 'sphere' ? { radius: exact(radius) } : { bottom: exact(bottom), top: exact(top) }),
    ...(shape === 'box' && { size: [exact(size[0]), exact(size[1])], turn: exact(turn) }),
    ...(shape === 'outline' && { nodes: nodes.map(all) }),
    ...(rules.length && { rules }),
    ...(radiation && { radiation }),
    ...(comfort && { comfort }),
    ...(temperature !== null && { temperature }),
    ...(enter && { enter }),
    ...(leave && { leave }),
    ...(status && { status }),
    ...(map !== 'none' && { map }),
    ...((target || targetSeconds !== EMPTY.targetSeconds) && { target, targetSeconds }),
    ...(npcs?.count && { npcs }),
  }
}

export const zoneItem = (zone: ZoneFile, key: number): MapZone => ({ ...EMPTY, ...zone, key, kind: 'zone' })
