import { Bot, BrickWall, Car, CircleDashed, Container, Gift, PawPrint, Trees, UserRound, Zap } from '@lucide/vue'
import type { Component } from 'vue'
import type { Entity, EntityKind } from '../../server/calls'

export interface Category {
  id: string
  label: string
  icon: Component
  /** Of its dots on the map. */
  color: string
  /** Matched against the class and the path of the prefab. */
  pattern: RegExp
}

/** What admins look for, roughly. The first that fits wins, so the narrow ones come first. */
export const CATEGORIES: Category[] = [
  { id: 'players', label: 'Players', icon: UserRound, color: '#ffffff', pattern: /^BasePlayer |player\/player\.prefab/ },
  { id: 'defences', label: 'Traps and turrets', icon: Bot, color: '#ff5a4e', pattern: /turret|SamSite|sam_site|sam_static|guntrap|beartrap|landmine|teslacoil|barricade|spikes|BaseTrap/i },
  { id: 'vehicles', label: 'Vehicles', icon: Car, color: '#4fb6ff', pattern: /content\/vehicles\/(?!.*(storage|\.item))|minicopter\.entity|BaseVehicle|Helicopter|HotAirBalloon|bradley|cargo|ch47/i },
  { id: 'creatures', label: 'Animals and NPCs', icon: PawPrint, color: '#ff9ad5', pattern: /rust\.ai\/|NPC|scarecrow|BaseAnimal|\/animals\// },
  { id: 'loot', label: 'Loot', icon: Gift, color: '#ffd23e', pattern: /LootContainer|LockedCrate|DroppedItem|WorldItem|SupplyDrop|corpse|\/radtown\/|loot-barrel|item_drop/i },
  { id: 'nature', label: 'Nature', icon: Trees, color: '#8fdc6a', pattern: /TreeEntity|BushEntity|OreResource|ResourceEntity|Collectible|\/autospawn\/|\/plants?\//i },
  { id: 'power', label: 'Electricity and pipes', icon: Zap, color: '#c79bff', pattern: /IOEntity|playerioents|electric|windmill|generator|solarpanel|light\.deployed|CeilingLight|battery/i },
  { id: 'storage', label: 'Storage and crafting', icon: Container, color: '#ff9d42', pattern: /Storage|BuildingPrivlidge|BaseOven|Workbench|Locker|VendingMachine|Fridge|cupboard|furnace|campfire|box\./i },
  { id: 'building', label: 'Buildings', icon: BrickWall, color: '#d3c4ae', pattern: /BuildingBlock|building core|building boat|prefabs\/building|\bDoor\b|wall\.|SimpleBuilding/ },
  { id: 'other', label: 'Everything else', icon: CircleDashed, color: '#a9a49c', pattern: /./ },
]

const known = new Map<string, Category>()

export function categoryOf({ name, type }: Pick<EntityKind, 'name' | 'type'>) {
  const text = `${type} ${name}`
  let category = known.get(text)
  if (!category) known.set(text, (category = CATEGORIES.find((x) => x.pattern.test(text)) ?? CATEGORIES.at(-1)!))
  return category
}

/** "autoturret_deployed" to "Autoturret", "box.wooden.large" to "Box wooden large". */
export function titleOf(shortName: string) {
  const words = shortName.split(/[._\s-]+/).filter((x) => x && !/^(deployed|entity|prefab)$/i.test(x))
  const text = words.join(' ').replace(/^(\S+)npc\b/i, '$1') || shortName
  return text[0].toUpperCase() + text.slice(1)
}

/** Kinds that have every word, the best fit first: by title, then name and class, then the path. */
export function searchKinds(kinds: EntityKind[], text: string) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const byCount = (a: EntityKind, b: EntityKind) => b.count - a.count || a.shortName.localeCompare(b.shortName)
  if (words.length === 0) return [...kinds].sort(byCount)
  const rank = (kind: EntityKind) => {
    const title = titleOf(kind.shortName).toLowerCase()
    const names = `${title} ${kind.shortName} ${kind.type} ${categoryOf(kind).label}`.toLowerCase()
    const all = `${names} ${kind.name.toLowerCase()}`
    if (!words.every((x) => all.includes(x))) return 0
    return title.startsWith(words[0]) ? 3 : words.every((x) => names.includes(x)) ? 2 : 1
  }
  return kinds
    .map((kind) => ({ kind, rank: rank(kind) }))
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank || byCount(a.kind, b.kind))
    .map((x) => x.kind)
}

/** How strong a full wall of each grade is. The server doesn't say the grade itself. */
const GRADES: Record<number, string> = { 10: 'twig', 250: 'wood', 500: 'stone', 1000: 'metal', 2000: 'toptier' }

/** The prefabs an entity can be drawn with, best first. */
export function modelPaths({ name, type, combat }: Pick<Entity, 'name' | 'type' | 'combat'>) {
  const grade = type === 'BuildingBlock' && combat && GRADES[Math.round(combat.maxHealth)]
  return grade ? [name.replace(/\.prefab$/, `.${grade}.prefab`), name] : [name]
}

/**
 * What a scientist wears, by the item's short name. The game dresses them when they spawn, so their prefab
 * has nothing to draw. Null for everyone else.
 */
export function outfitOf({ shortName, player }: Pick<Entity, 'shortName' | 'player'>) {
  const kind = /scientist.*?(heavy|arctic|nvgm|peacekeeper)|scientist/i.exec(shortName)
  if (!kind || (!player && !/^scientistnpc/i.test(shortName))) return null
  if (kind[1]?.toLowerCase() === 'heavy') return ['scientistsuit_heavy']
  return [kind[1] ? `hazmatsuit_scientist_${kind[1].toLowerCase()}` : 'hazmatsuit_scientist']
}

type Vector = [number, number, number]

/** Turned the way Unity does it: around Z, then X, then Y. */
function turned([x, y, z]: Vector, degrees: Vector): Vector {
  const [a, b, c] = degrees.map((value) => (value * Math.PI) / 180)
  ;[x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)]
  ;[y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
  ;[z, x] = [z * Math.cos(b) - x * Math.sin(b), z * Math.sin(b) + x * Math.cos(b)]
  return [x, y, z]
}

/** Where it is in the world. What sits on something else only knows its place on that. */
export function worldPosition({ position, parent }: Entity): Vector {
  if (!parent) return position
  const [x, y, z] = worldPosition(parent)
  const [right, up, forward] = turned(position, worldRotationOf(parent))
  return [x + right, y + up, z + forward]
}

/** Only exact for one level, which is nearly all there is. */
const worldRotationOf = ({ rotation, parent }: Entity): Vector => (parent ? [rotation[0], rotation[1] + worldRotationOf(parent)[1], rotation[2]] : rotation)
