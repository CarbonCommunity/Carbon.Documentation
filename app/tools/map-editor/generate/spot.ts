import type { PlacedPrefab, SpotFilter } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import type { Ground } from './ground'

type Three = [number, number, number]

/** Which way something stands: the directions of its right, its top and its front. */
export interface Stance {
  right: Three
  up: Three
  front: Three
}

export interface Spot {
  position: Vec3
  stance: Stance
  scale: Vec3
}

export const ANCHORS = { middle: 0, nearest: 1, highest: 2 } as const
/** Which places of a prefab a rule's filter counts for. */
const AT = { pivot: 1, anchors: 2, checks: 4 }

const RAD = Math.PI / 180
const cross = (a: Three, b: Three): Three => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const mix = (a: Three, b: Three, t: number): Three => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
function unit(v: Three): Three {
  const long = Math.hypot(...v)
  return long > 1e-6 ? [v[0] / long, v[1] / long, v[2] / long] : [0, 1, 0]
}

export function standing(turn: number): Stance {
  const [sin, cos] = [Math.sin(turn * RAD), Math.cos(turn * RAD)]
  return { right: [cos, 0, -sin], up: [0, 1, 0], front: [sin, 0, cos] }
}

/** Looking somewhere, with the top exactly where it is told to be. */
export function looking(front: Three, top: Three): Stance {
  const up = unit(top)
  let right = cross(up, front)
  if (Math.hypot(...right) < 1e-4) right = cross(up, [up[1], up[2], up[0]])
  right = unit(right)
  return { right, up, front: cross(right, up) }
}

/** The other way around of `anglesOf`. */
export function stanceOf([x, y, z]: Vec3): Stance {
  const [sx, sy, sz] = [x, y, z].map((v) => Math.sin(v * RAD))
  const [cx, cy, cz] = [x, y, z].map((v) => Math.cos(v * RAD))
  return {
    right: [cy * cz + sy * sx * sz, cx * sz, cy * sx * sz - sy * cz],
    up: [sy * sx * cz - cy * sz, cx * cz, sy * sz + cy * sx * cz],
    front: [sy * cx, -sx, cy * cx],
  }
}

/** Unity's angles, in degrees. */
export function anglesOf({ right, up, front }: Stance): Vec3 {
  const angle = (v: number) => Math.round((((v / RAD) % 360) + 360) * 100) / 100 % 360
  return [angle(Math.asin(Math.min(1, Math.max(-1, -front[1])))), angle(Math.atan2(front[0], front[2])), angle(Math.atan2(right[1], up[1]))]
}

/** Where a part of a prefab ends up, from its middle. */
export const carry = ({ right, up, front }: Stance, [x, y, z]: Vec3, scale: Vec3 = [1, 1, 1]): Three => {
  const [sx, sy, sz] = [x * scale[0], y * scale[1], z * scale[2]]
  return [right[0] * sx + up[0] * sy + front[0] * sz, right[1] * sx + up[1] * sy + front[1] * sz, right[2] * sx + up[2] * sy + front[2] * sz]
}

export interface SpotRule {
  filter: SpotFilter
  anchorMode: number
  /** Bits of `AT`. */
  filterMode: number
}

/** Finds out whether and how a prefab can stand somewhere, by everything its own scripts ask for. */
export function fit(ground: Ground, prefab: PlacedPrefab, x: number, z: number, rule: SpotRule, random: () => number, fixed: { stance?: Stance; y?: number } = {}): Spot | null {
  let stance = fixed.stance ?? standing(0)
  let size = 1
  const scale: Vec3 = [1, 1, 1]
  if (!fixed.stance && prefab.rotate) {
    const [min, max] = prefab.rotate
    const [rx, ry, rz] = [0, 1, 2].map((i) => min[i] + (max[i] - min[i]) * random())
    stance = standing(ry)
    if (rx || rz) stance = tilted(stance, rx, rz)
  }
  if (prefab.scale) {
    const [min, max] = prefab.scale
    size = random()
    for (let i = 0; i < 3; i++) scale[i] = Math.round((min[i] + (max[i] - min[i]) * size) * 1000) / 1000
  }
  let y = fixed.y ?? ground.heightAt(x, z)
  if (prefab.align && !fixed.stance) {
    const normal = ground.normalAt(x, z)
    const { normal: byNormal, gradient } = prefab.align
    const down = normal[1] > 0.99999 ? ([1, 0, 0] as Three) : cross(normal, cross(normal, [0, 1, 0]))
    stance = looking(mix(stance.front, down, gradient), mix(stance.up, normal, byNormal))
  }
  if (prefab.swims) y = 0
  const wantsAnchors = rule.filterMode & AT.anchors
  if (prefab.anchors.length) {
    const tilt = (Math.acos(Math.min(1, stance.up[1])) / RAD) / 90
    let sum = 0
    let low = -Infinity
    let high = Infinity
    for (const { at, extents, offset, radius, slopeScale } of prefab.anchors) {
      const [ax, ay, az] = carry(stance, at, scale)
      const [px, pz] = [x + ax, z + az]
      if (wantsAnchors && !ground.suits(px, pz, rule.filter)) return null
      const more = 1 + slopeScale * tilt
      const reach = extents * scale[1] * more
      const sink = offset * scale[1] * more
      const height = ground.heightAt(px, pz)
      let [least, most] = [height, height]
      if (radius > 0) {
        for (const [ox, oz] of [[-radius, 0], [radius, 0], [0, -radius], [0, radius]]) {
          const near = ground.heightAt(px + ox, pz + oz)
          least = Math.min(least, near)
          most = Math.max(most, near)
        }
      }
      sum += height - ay
      low = Math.max(low, most - sink - reach - ay)
      high = Math.min(high, least - sink + reach - ay)
      if (high < low) return null
    }
    // Nothing of it belongs right at the water line.
    if (high > 1 && low < 1) low = 1
    y = rule.anchorMode === ANCHORS.highest ? high : Math.min(high, Math.max(low, rule.anchorMode === ANCHORS.nearest ? y : sum / prefab.anchors.length))
  }
  for (const { at, filter, checksBlocked, radius } of prefab.filters) {
    const [ax, , az] = carry(stance, at, scale)
    if (!ground.suits(x + ax, z + az, filter, checksBlocked, radius)) return null
  }
  for (const { at, extents, turns } of prefab.checks) {
    const [ax, ay, az] = turns ? carry(stance, at, scale) : at
    if (rule.filterMode & AT.checks && !ground.suits(x + ax, z + az, rule.filter)) return null
    if (Math.abs(ground.heightAt(x + ax, z + az) - y - ay) > extents) return null
  }
  return { position: [x, y, z], stance, scale }
}

function tilted({ right, up, front }: Stance, rx: number, rz: number): Stance {
  const about = (a: Three, b: Three, angle: number): [Three, Three] => {
    const [sin, cos] = [Math.sin(angle * RAD), Math.cos(angle * RAD)]
    return [a.map((v, i) => v * cos + b[i] * sin) as Three, b.map((v, i) => v * cos - a[i] * sin) as Three]
  }
  const [nextUp, nextFront] = about(up, front, rx)
  const [nextRight, last] = about(right, nextUp, rz)
  return { right: nextRight, up: last, front: nextFront }
}

/** Leaves what a prefab does to the ground around it. */
export function settleIn(ground: Ground, prefab: PlacedPrefab, { position: [x, y, z], stance, scale }: Spot) {
  const size = Math.max(...scale)
  for (const change of prefab.changes) {
    const [ax, ay, az] = carry(stance, change.at, scale)
    ground.apply(change, x + ax, y + ay, z + az, change.radius * size, change.fade * size)
  }
}
