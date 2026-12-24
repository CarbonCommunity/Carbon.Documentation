import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import type { Vec3 } from '../format/world-file'
import type { MapObject } from './objects'
import { matrixOf, quaternionOf, rotationOf } from './transform'

/** The room an object takes up on the map, straight along its sides. */
export type BoundsOf = (object: MapObject) => Box3
/** 0 to 2 for x, y and z. */
export type Axis = 0 | 1 | 2

interface Unit {
  objects: MapObject[]
  box: Box3
}

/** Groups are moved as one. */
function unitsOf(objects: MapObject[], boundsOf: BoundsOf): Unit[] {
  const units = new Map<string, Unit>()
  for (const object of objects) {
    const id = object.group === undefined ? `o${object.key}` : `g${object.group}`
    const unit = units.get(id)
    if (unit) {
      unit.objects.push(object)
      unit.box.union(boundsOf(object))
    } else units.set(id, { objects: [object], box: boundsOf(object).clone() })
  }
  return [...units.values()]
}

const tidy = (value: number) => Math.round(value * 10000) / 10000
const moved = (object: MapObject, by: Vec3): MapObject => ({ ...object, position: object.position.map((v, i) => tidy(v + by[i])) as Vec3 })
const along = (axis: Axis, by: number): Vec3 => [axis === 0 ? by : 0, axis === 1 ? by : 0, axis === 2 ? by : 0]
const sizeOf = ({ box }: Unit, axis: Axis) => box.max.getComponent(axis) - box.min.getComponent(axis)
const middleAt = ({ box }: Unit, axis: Axis) => (box.max.getComponent(axis) + box.min.getComponent(axis)) / 2

/** Brings one side of everything, or the middle, to the same line. */
export function align(objects: MapObject[], boundsOf: BoundsOf, axis: Axis, side: -1 | 0 | 1) {
  const units = unitsOf(objects, boundsOf)
  const all = units.reduce((box, x) => box.union(x.box), new Box3())
  const at = (box: Box3) => (side < 0 ? box.min.getComponent(axis) : side > 0 ? box.max.getComponent(axis) : (box.min.getComponent(axis) + box.max.getComponent(axis)) / 2)
  const to = at(all)
  return units.flatMap((x) => x.objects.map((object) => moved(object, along(axis, to - at(x.box)))))
}

/** Leaves the outer two where they are, with the same room between all of them. */
export function distribute(objects: MapObject[], boundsOf: BoundsOf, axis: Axis) {
  const units = unitsOf(objects, boundsOf).sort((a, b) => middleAt(a, axis) - middleAt(b, axis))
  if (units.length < 3) return []
  const from = units[0].box.min.getComponent(axis)
  const to = units.at(-1)!.box.max.getComponent(axis)
  const gap = (to - from - units.reduce((sum, x) => sum + sizeOf(x, axis), 0)) / (units.length - 1)
  let at = from
  return units.flatMap((x) => {
    const by = at - x.box.min.getComponent(axis)
    at += sizeOf(x, axis) + gap
    return x.objects.map((object) => moved(object, along(axis, by)))
  })
}

/** One on top of the other, over the lowest one. */
export function stack(objects: MapObject[], boundsOf: BoundsOf) {
  const units = unitsOf(objects, boundsOf).sort((a, b) => a.box.min.y - b.box.min.y)
  if (units.length < 2) return []
  const [first] = units
  let top = first.box.min.y
  return units.flatMap((x) => {
    const by: Vec3 = [middleAt(first, 0) - middleAt(x, 0), top - x.box.min.y, middleAt(first, 2) - middleAt(x, 2)]
    top += sizeOf(x, 1)
    return x.objects.map((object) => moved(object, by))
  })
}

/** Next to each other along the side they are spread out most, touching or with a gap. */
export function lineUp(objects: MapObject[], boundsOf: BoundsOf, gap = 0) {
  const units = unitsOf(objects, boundsOf)
  if (units.length < 2) return []
  const spread = (axis: Axis) => Math.max(...units.map((x) => middleAt(x, axis))) - Math.min(...units.map((x) => middleAt(x, axis)))
  const axis: Axis = spread(0) >= spread(2) ? 0 : 2
  const other: Axis = axis ? 0 : 2
  units.sort((a, b) => middleAt(a, axis) - middleAt(b, axis))
  let at = units[0].box.min.getComponent(axis)
  const line = middleAt(units[0], other)
  return units.flatMap((x) => {
    const by = along(axis, at - x.box.min.getComponent(axis))
    by[other] = line - middleAt(x, other)
    at += sizeOf(x, axis) + gap
    return x.objects.map((object) => moved(object, by))
  })
}

/** To the other side of a line through the middle. Models can't be mirrored themselves, so they are turned the way the mirror shows them. */
export function mirror(objects: MapObject[], axis: 0 | 2) {
  const values = objects.map((x) => x.position[axis])
  const middle = (Math.min(...values) + Math.max(...values)) / 2
  const turn = new Quaternion()
  return objects.map((object): MapObject => {
    quaternionOf(object.rotation, turn)
    if (axis === 0) turn.set(turn.x, -turn.y, -turn.z, turn.w)
    else turn.set(-turn.x, -turn.y, turn.z, turn.w)
    return { ...object, position: object.position.map((v, i) => (i === axis ? tidy(middle * 2 - v) : v)) as Vec3, rotation: rotationOf(turn) }
  })
}

export interface Shuffle {
  /** Up to this many degrees to either side. */
  turn: number
  /** Metres to any side. */
  move: number
  minSize: number
  maxSize: number
}

/** A little different each, so nothing looks copied. */
export function shuffle(objects: MapObject[], by: Shuffle, heightAt: (x: number, z: number) => number, shown: (object: MapObject) => MapObject) {
  const turn = new Quaternion()
  const own = new Quaternion()
  const up = new Vector3(0, 1, 0)
  return objects.map((object): MapObject => {
    let { position, rotation } = object
    if (by.turn) rotation = rotationOf(turn.setFromAxisAngle(up, ((Math.random() * 2 - 1) * by.turn * Math.PI) / 180).multiply(quaternionOf(rotation, own)))
    if (by.move) {
      const angle = Math.random() * Math.PI * 2
      const far = Math.sqrt(Math.random()) * by.move
      const [x, z] = [tidy(position[0] + Math.cos(angle) * far), tidy(position[2] + Math.sin(angle) * far)]
      position = [x, tidy(position[1] + heightAt(x, z) - heightAt(position[0], position[2])), z]
    }
    if (by.minSize === 1 && by.maxSize === 1) return { ...object, position, rotation }
    const size = by.minSize + Math.random() * Math.max(0, by.maxSize - by.minSize)
    return { ...object, position, rotation, scale: shown(object).scale.map((v) => tidy(v * size)) as Vec3, isScaled: true }
  })
}

export interface Repeat {
  pattern: 'row' | 'circle' | 'path'
  count: number
  /** Metres from one to the next. */
  gap: number
  /** Which way a row goes, in degrees from north. */
  direction: number
  /** Rows next to each other. */
  rows: number
  radius: number
  /** Everything on a circle looks at its middle, and along a road the way it goes. */
  turns: boolean
  followsGround: boolean
  path: number | null
  /** Metres from the middle of the road. */
  aside: number
  isBothSides: boolean
}

const MOST_COPIES = 2000

/** How far and how much the selection is moved for each copy, around the place its middle is at. */
export function stepsOf(by: Repeat, line: Vec3[] | null, middle: Vec3): Matrix4[] {
  const out: Matrix4[] = []
  const turned = (x: number, y: number, z: number, degrees: number) => new Matrix4().makeRotationY((degrees * Math.PI) / 180).setPosition(x, y, z)
  if (by.pattern === 'row') {
    const angle = (by.direction * Math.PI) / 180
    const [x, z] = [Math.sin(angle), Math.cos(angle)]
    for (let row = 0; row < by.rows; row++) for (let i = 0; i < by.count; i++) if (row || i) out.push(turned(x * by.gap * i + z * by.gap * row, 0, z * by.gap * i - x * by.gap * row, 0))
  } else if (by.pattern === 'circle') {
    // What is selected stays the first one, and the circle goes on from there.
    for (let i = 1; i < by.count; i++) {
      const angle = (i / by.count) * Math.PI * 2
      out.push(turned(by.radius * (Math.cos(angle) - 1), 0, -by.radius * Math.sin(angle), by.turns ? (angle * 180) / Math.PI : 0))
    }
  } else if (line && line.length > 1) {
    let next = by.gap / 2
    let gone = 0
    for (let i = 1; i < line.length && out.length < MOST_COPIES; i++) {
      const [a, b] = [line[i - 1], line[i]]
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
      const far = Math.hypot(dx, dz)
      if (far < 1e-6) continue
      for (; next <= gone + far; next += by.gap) {
        const t = (next - gone) / far
        const y = a[1] + (b[1] - a[1]) * t
        const heading = (Math.atan2(dx, dz) * 180) / Math.PI
        for (const side of by.isBothSides ? [1, -1] : [1]) {
          const aside = by.aside * side
          out.push(turned(a[0] + dx * t + (dz / far) * aside - middle[0], y - middle[1], a[2] + dz * t - (dx / far) * aside - middle[2], by.turns ? heading + (side < 0 ? 180 : 0) : 0))
        }
      }
      gone += far
    }
  }
  return out.slice(0, MOST_COPIES)
}

/** Where the objects are after a step, without keys of their own yet. */
export function stepped(objects: MapObject[], step: Matrix4, middle: Vec3, lift: number): MapObject[] {
  const about = new Matrix4().makeTranslation(middle[0], middle[1] + lift, middle[2]).multiply(step).multiply(new Matrix4().makeTranslation(-middle[0], -middle[1], -middle[2]))
  const turn = new Quaternion().setFromRotationMatrix(step)
  const at = new Vector3()
  const own = new Quaternion()
  const isTurned = Math.abs(turn.w) < 1 - 1e-9
  return objects.map((x) => ({ ...x, position: at.fromArray(x.position).applyMatrix4(about).toArray().map(tidy) as Vec3, rotation: isTurned ? rotationOf(own.multiplyQuaternions(turn, quaternionOf(x.rotation))) : x.rotation }))
}

const UNKNOWN = new Box3(new Vector3(-0.5, 0, -0.5), new Vector3(0.5, 1, 0.5))
const place = new Matrix4()
export const boundsIn = (object: MapObject, box: Box3 | null) => (box ?? UNKNOWN).clone().applyMatrix4(matrixOf(object, place))
