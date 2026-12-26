import type { PlacedPrefab, WorldRule, WorldRules } from '../../rust-files/world-rules'
import type { MadeMonument } from './custom-monument'

/** What somebody wants different in the rules a world is made by. The editor's own generator and Rust's both go by it. */
export interface WorldPlan {
  /** By the key of the rule, see `keysOf`. */
  rules: Record<string, RuleChange>
  /** By path. */
  prefabs: Record<string, PrefabChange>
  customs: CustomMonument[]
  /** How much of each there is, in percent. Only Rust's own generator has these. */
  tiers?: number[]
  biomes?: number[]
}

export interface RuleChange {
  isOff?: boolean
  /** Numbers by where they are in the rule, like Filter.BiomeType or Side.0.Density. */
  fields: Record<string, number>
}

export interface PrefabChange {
  isOff?: boolean
  count?: number
  /** Bits of the tiers it may be in. */
  tier?: number
  priority?: number
  minWorldSize?: number
}

/** One of the prefabs somebody saved, as a monument for the generator. */
export interface CustomMonument {
  id: string
  /** Which of the saved prefabs. */
  prefab: string
  /** The rule that finds a place for it. */
  rule: string
  /** The path of the one it takes the place of. */
  replaces?: string
  count: number
  tier: number
  priority: number
  minWorldSize: number
  /** Metres from its middle that belong to it. 0 goes by what it is made of. */
  radius: number
  /** How uneven the land may be, in metres. */
  slack: number
  /** The land that was saved with it, a flat place, or whatever is there. */
  land: 'saved' | 'flat' | 'none'
  /** What comes in from the north, east, south and west: a type of link, or -1. */
  ways: number[]
  keepsBuildersOut: boolean
}

export const TIER_NAMES = ['Tier 0', 'Tier 1', 'Tier 2']
export const EVERY_TIER = 7
export const PLAIN_TIERS = [30, 30, 40]
/** From arid to arctic. Jungle has no share of its own. */
export const PLAIN_BIOMES = [40, 15, 15, 30]

export const emptyPlan = (): WorldPlan => ({ rules: {}, prefabs: {}, customs: [] })

/** What a rule is called: its script and name, with a number when there are more of them. The mod in the server has the same names. */
export function keysOf(rules: Pick<WorldRule, 'script' | 'name'>[]) {
  const counts = new Map<string, number>()
  return rules.map(({ script, name }) => {
    const key = `${script}/${name}`
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    return count === 1 ? key : `${key}#${count}`
  })
}

/** A number in the settings of a rule. Undefined when there is none there. */
export function fieldOf(data: any, path: string): number | undefined {
  const value = path.split('.').reduce((x, part) => x?.[part], data)
  return typeof value === 'number' ? value : typeof value === 'boolean' ? Number(value) : undefined
}

function setField(data: any, path: string, value: number) {
  const parts = path.split('.')
  const last = parts.pop()!
  const on = parts.reduce((x, part) => x?.[part], data)
  if (on && last in on) on[last] = value
}

const isEmpty = (x: RuleChange) => !x.isOff && !Object.keys(x.fields).length

/** How much is different, for a word about it on a button. */
export const countChanges = (plan: WorldPlan) =>
  Object.values(plan.rules).filter((x) => !isEmpty(x)).length + Object.values(plan.prefabs).filter((x) => Object.values(x).some((v) => v !== undefined && v !== false)).length + plan.customs.length + (plan.tiers ? 1 : 0) + (plan.biomes ? 1 : 0)

/** The rules with everything in a plan done to them. What was given stays as it is. */
export function applyPlan({ rules, prefabs }: WorldRules, plan: WorldPlan, customs: MadeMonument[]): WorldRules {
  const nextPrefabs: Record<string, PlacedPrefab> = { ...prefabs }
  for (const [path, { count, tier, priority, minWorldSize }] of Object.entries(plan.prefabs)) {
    const old = prefabs[path]
    if (old) nextPrefabs[path] = { ...old, count: count ?? old.count, tier: tier ?? old.tier, priority: priority ?? old.priority, minWorldSize: minWorldSize ?? old.minWorldSize }
  }
  for (const x of customs) nextPrefabs[x.placed.path] = x.placed

  const keys = keysOf(rules)
  const nextRules = rules.flatMap((rule, i): WorldRule[] => {
    const change = plan.rules[keys[i]]
    if (change?.isOff) return []
    const own = customs.filter((x) => x.rule === keys[i])
    const replaced = new Set(own.map((x) => x.replaces))
    const data = change ? structuredClone(rule.data) : rule.data
    for (const [path, value] of Object.entries(change?.fields ?? {})) setField(data, path, value)
    const folders = Object.fromEntries(Object.entries(rule.folders).map(([folder, paths]) => [folder, [
      ...paths.filter((x) => !plan.prefabs[x]?.isOff && plan.prefabs[x]?.count !== 0 && !replaced.has(x)),
      ...own.filter((x) => x.folder === folder).map((x) => x.placed.path),
    ]]))
    return [{ ...rule, data, folders }]
  })
  return { rules: nextRules, prefabs: nextPrefabs }
}

// ---------- Plans in files ----------

const isRecord = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x)
const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const numbers = (x: unknown, count: number) => (Array.isArray(x) && x.length === count && x.every((v) => number(v) !== undefined && v >= 0) && x.some(Boolean) ? (x as number[]) : undefined)
const without = <X extends object>(x: X) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as X

/** From a file or an older version of the editor: only what makes sense. */
export function readPlan(value: unknown): WorldPlan {
  const plan = emptyPlan()
  if (!isRecord(value)) return plan
  if (isRecord(value.rules)) {
    for (const [key, x] of Object.entries(value.rules)) {
      if (!isRecord(x)) continue
      const fields = isRecord(x.fields) ? Object.fromEntries(Object.entries(x.fields).filter(([, v]) => number(v) !== undefined)) : {}
      const change: RuleChange = without({ isOff: x.isOff === true || undefined, fields })
      if (!isEmpty(change)) plan.rules[key] = change
    }
  }
  if (isRecord(value.prefabs)) {
    for (const [path, x] of Object.entries(value.prefabs)) {
      if (!isRecord(x)) continue
      const change: PrefabChange = without({ isOff: x.isOff === true || undefined, count: number(x.count), tier: number(x.tier), priority: number(x.priority), minWorldSize: number(x.minWorldSize) })
      if (Object.keys(change).length) plan.prefabs[path] = change
    }
  }
  for (const x of Array.isArray(value.customs) ? value.customs : []) {
    if (!isRecord(x) || typeof x.prefab !== 'string' || typeof x.rule !== 'string') continue
    plan.customs.push(without({
      id: typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : crypto.randomUUID(),
      prefab: x.prefab,
      rule: x.rule,
      replaces: typeof x.replaces === 'string' ? x.replaces : undefined,
      count: Math.min(100, Math.max(1, Math.round(number(x.count) ?? 1))),
      tier: number(x.tier) ?? EVERY_TIER,
      priority: Math.min(4, Math.max(0, Math.round(number(x.priority) ?? 2))),
      minWorldSize: number(x.minWorldSize) ?? 0,
      radius: Math.max(0, number(x.radius) ?? 0),
      slack: Math.max(0.5, number(x.slack) ?? 6),
      land: x.land === 'flat' || x.land === 'none' ? x.land : 'saved',
      ways: Array.isArray(x.ways) && x.ways.length === 4 ? x.ways.map((v: unknown) => number(v) ?? -1) : [-1, -1, -1, -1],
      keepsBuildersOut: x.keepsBuildersOut !== false,
    }))
  }
  plan.tiers = numbers(value.tiers, 3)
  plan.biomes = numbers(value.biomes, 4)
  return without(plan)
}
