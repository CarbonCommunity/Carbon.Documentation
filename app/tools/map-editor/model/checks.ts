import type { MapDocument } from './document'
import { T } from './layers'
import type { Prefabs } from './prefabs'
import { flatDistance, isLoop, routeKind } from './routes'
import { doesNothing, isCrossed, outlineOf, zonesIn } from './zones'

export interface Finding {
  level: 'bad' | 'warn' | 'good'
  text: string
  /** The objects it is about. */
  keys?: number[]
}

/** Looks for what usually goes wrong with a map before a server runs it. */
export function checkMap(document: MapDocument, prefabs: Prefabs): Finding[] {
  const out: Finding[] = []
  const add = (level: Finding['level'], text: string, keys?: number[]) => out.push({ level, text, keys })
  const { objects, paths, logic, size, grids } = document
  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

  const outside: number[] = []
  const flat: number[] = []
  const seen = new Map<string, number>()
  const twice: number[] = []
  const unknown: number[] = []
  let hasScaled = false
  for (const x of objects.values()) {
    if (Math.abs(x.position[0]) > size / 2 + 500 || Math.abs(x.position[2]) > size / 2 + 500 || x.position[1] < -500 || x.position[1] > 1000) outside.push(x.key)
    if (prefabs.shown(x).scale.some((v) => Math.abs(v) < 1e-4)) flat.push(x.key)
    hasScaled ||= !!x.isScaled && prefabs.isFixed(x.prefab)
    const id = `${x.prefab}|${x.position.map((v) => v.toFixed(2))}|${x.rotation.map((v) => v.toFixed(1))}`
    if (seen.has(id)) twice.push(x.key)
    seen.set(id, x.key)
    if (prefabs.isKnown.value && !prefabs.pathOf(x.prefab)) unknown.push(x.key)
  }
  if (unknown.length) add('bad', `${count(unknown.length, 'object has a prefab', 'objects have prefabs')} your copy of Rust doesn’t know. They were removed from the game, or the map is for another version. The server leaves them out.`, unknown)
  if (outside.length) add('warn', `${count(outside.length, 'object is', 'objects are')} far outside the map.`, outside)
  if (flat.length) add('warn', `${count(flat.length, 'object has', 'objects have')} a scale of 0, so nobody can see them.`, flat)
  if (twice.length) add('warn', `${count(twice.length, 'object is', 'objects are')} in exactly the same place as another of its kind.`, twice)

  let beach = 0
  let tiers = 0
  let offshore = 0
  const bits = grids.topology.data
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] & T.Beach) beach++
    if (bits[i] & (T.Tier0 | T.Tier1 | T.Tier2)) tiers++
    if (bits[i] & T.Ocean) offshore++
  }
  if (!beach) add('bad', 'There is no Beach topology, so players without a sleeping bag have nowhere to wake up. Paint some along the coast, or use “Paint by rules”.')
  if (!tiers) add('warn', 'There are no tiers. Loot and some spawns go by them. “Paint by rules” can add them.')
  if (!offshore) add('warn', 'There is no Ocean topology, so boats and fish don’t spawn.')

  const { res, data } = grids.height
  let edge = 0
  for (let i = 0; i < res; i++) for (const k of [i, (res - 1) * res + i, i * res, i * res + res - 1]) if (data[k] > 16383) edge++
  if (edge) add('warn', 'Land reaches the edge of the map. The cargo ship and boats need open sea all around.')
  if (size < 1000 || size > 6000) add('warn', `The map is ${size} m wide. Rust is made for 1,000 to 6,000.`)

  for (const path of paths.values()) if (routeKind(path) === 'ring' && !isLoop(path.nodes)) add('warn', `${path.name} is a ring road that doesn’t close. The travelling vendor needs a loop.`)
  for (const item of logic.values()) {
    if (item.kind === 'cargo') {
      const shallow = item.nodes.filter(([x, , z]) => Math.abs(x) < size / 2 && Math.abs(z) < size / 2 && document.heightAt(x, z) > -12).length
      if (shallow) add('warn', `The cargo ship’s route crosses shallow water or land at ${count(shallow, 'point', 'points')}.`)
    }
    if (item.kind === 'bradley' && item.nodes.some((x, i) => i && flatDistance(x, item.nodes[i - 1]) > 80)) add('warn', `${item.name} has points more than 80 m apart. Bradley drives straight between them, whatever is in the way.`)
  }
  const zones = zonesIn(logic.values())
  for (const zone of zones) {
    if (doesNothing(zone)) add('warn', `The zone “${zone.name}” does nothing. Give it rules under Logic, Zones, or delete it.`)
    if (zone.shape === 'outline' && isCrossed(outlineOf(zone))) add('warn', `The sides of the zone “${zone.name}” cross each other, so parts of it count as outside.`)
    if (zone.target && !zones.some((x) => x !== zone && x.name === zone.target)) add('warn', `The zone “${zone.name}” sends players to “${zone.target}”, which isn’t on the map.`)
  }
  if (hasScaled || logic.size) add('good', 'The map has parts only Carbon reads: ship routes, patrols, wires, zones, behavior or the scale of entities. Other servers load the rest.')
  if (!out.some((x) => x.level !== 'good')) add('good', 'Nothing found that would keep this map from working.')
  return out
}
