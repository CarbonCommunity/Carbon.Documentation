import { Matrix4, Vector3 } from 'three'
import type { Vec3 } from '../format/world-file'
import { type Connection, type DeviceSettings, isPicture, type LogicItem, type ObjectOptions, WIRE_COLORS } from './logic'
import type { MapObject } from './objects'
import { matrixOf } from './transform'

type Place = Pick<MapObject, 'position' | 'rotation' | 'scale'>

/** The wires and settings of objects that get copied. They point at the objects by their place in the list. */
export type CarriedLogic = (Omit<Connection, 'key'> | Omit<ObjectOptions, 'key'>)[]

/** What there is between these objects. Wires to others stay behind. */
export function takeLogic(items: Iterable<LogicItem>, keys: number[]): CarriedLogic {
  const index = new Map(keys.map((key, i) => [key, i]))
  const taken: CarriedLogic = []
  for (const item of items) {
    if (item.kind === 'wire') {
      const from = index.get(item.from)
      const to = index.get(item.to)
      if (from !== undefined && to !== undefined) {
        const { key: _, ...rest } = item
        taken.push({ ...rest, from, to })
      }
    } else if (item.kind === 'options') {
      const object = index.get(item.object)
      if (object !== undefined) {
        const { key: _, ...rest } = item
        taken.push({ ...rest, object })
      }
    }
  }
  return taken
}

/** The same for the copies, with the bends of wires moved the way the objects were. */
export function giveLogic(logic: CarriedLogic, before: Place[], after: MapObject[], nextKey: () => number): LogicItem[] {
  if (!logic.length || !after.length) return []
  const move = matrixOf(after[0]).multiply(matrixOf(before[0]).invert())
  return logic.map((item) => {
    if (item.kind === 'options') return { ...item, key: nextKey(), object: after[item.object].key }
    return { ...item, key: nextKey(), from: after[item.from].key, to: after[item.to].key, points: moved(item.points, move) }
  })
}

const moved = (points: Vec3[], by: Matrix4) => points.map((x) => new Vector3(...x).applyMatrix4(by).toArray())

/** From a file somebody made: only what makes sense for this many objects. */
export function readLogic(value: unknown, count: number): CarriedLogic {
  if (!Array.isArray(value)) return []
  const isObject = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < count
  const isSocket = (x: unknown) => Number.isInteger(x) && (x as number) >= 0
  const isPoint = (x: unknown) => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v))
  const flag = (x: unknown) => (typeof x === 'boolean' ? x : undefined)
  const amount = (x: unknown) => (typeof x === 'number' && x >= 0 ? x : undefined)
  const text = (x: unknown) => (typeof x === 'string' ? x : undefined)
  const device = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (Object.fromEntries(Object.entries(x).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))) as DeviceSettings) : undefined)
  const pictures = (x: unknown) => (Array.isArray(x) && x.some(isPicture) ? x.map((v) => (isPicture(v) ? v : null)) : undefined)
  const logic: CarriedLogic = []
  for (const x of value) {
    if (x?.kind === 'wire' && isObject(x.from) && isObject(x.to) && isSocket(x.output) && isSocket(x.input)) {
      logic.push({ kind: 'wire', from: x.from, output: x.output, to: x.to, input: x.input, color: WIRE_COLORS.includes(x.color) ? x.color : 'Gray', points: Array.isArray(x.points) ? x.points.filter(isPoint) : [] })
    } else if (x?.kind === 'options' && isObject(x.object)) {
      logic.push({ kind: 'options', object: x.object, isInvincible: flag(x.isInvincible), isLocked: flag(x.isLocked), isOn: flag(x.isOn), isPowered: flag(x.isPowered), code: text(x.code), skin: text(x.skin), pictures: pictures(x.pictures), respawnMinutes: amount(x.respawnMinutes), loot: text(x.loot), shop: text(x.shop), device: device(x.device), health: amount(x.health) || undefined, npc: text(x.npc), route: text(x.route) })
    }
  }
  return logic
}
