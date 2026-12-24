import * as THREE from 'three'

/** Something with a box, in the map's space. */
export interface Boxed {
  matrix: THREE.Matrix4
  box: THREE.Box3
}

/** Sides count as in line with others when they are turned at most this far away from them (as a cosine). */
const STRAIGHT = 0.9995
/** Sides at most this far apart (m) count as next to each other. */
const NEXT = 0.35

const turn = new THREE.Quaternion()
const place = new THREE.Vector3()
const size = new THREE.Vector3()
const frame = new THREE.Matrix4()
const inverse = new THREE.Matrix4()
const inside = new THREE.Matrix4()
const axis = new THREE.Vector3()

/**
 * How far to move something so that it sits flush against what is around it: side to side, in line with it, or with
 * its middle on an edge, the way walls stand on foundations. Null when nothing is close.
 */
export function snapTo(moved: Boxed, others: Boxed[], reach: number) {
  let best: { by: THREE.Vector3; score: number } | null = null
  const own = new THREE.Box3()
  for (const other of others) {
    other.matrix.decompose(place, turn, size)
    frame.compose(place, turn, ONE)
    inside.multiplyMatrices(inverse.copy(frame).invert(), moved.matrix)
    // Turned any other way, no two sides would meet.
    if (![0, 1, 2].every((i) => {
      axis.setFromMatrixColumn(inside, i).normalize()
      return Math.max(Math.abs(axis.x), Math.abs(axis.y), Math.abs(axis.z)) > STRAIGHT
    })) continue
    own.copy(moved.box).applyMatrix4(inside)
    const [low, high] = [size.clone().multiply(other.box.min), size.clone().multiply(other.box.max)]
    const by = new THREE.Vector3()
    let found = 0
    let far = 0
    const middle = new THREE.Vector3().setFromMatrixPosition(inside)
    for (let i = 0; i < 3; i++) {
      const [min, max] = [Math.min(low.getComponent(i), high.getComponent(i)), Math.max(low.getComponent(i), high.getComponent(i))]
      const [a, b] = [own.min.getComponent(i), own.max.getComponent(i)]
      // Not even near on this side: then the others don't matter either.
      if (a > max + reach || b < min - reach) {
        found = -9
        break
      }
      const at = middle.getComponent(i)
      let least = reach
      let step = 0
      for (const to of [max - a, min - b, min - a, max - b, max - at, min - at, -at]) {
        if (Math.abs(to) >= least) continue
        least = Math.abs(to)
        step = to
      }
      if (least >= reach) continue
      by.setComponent(i, step)
      found++
      far += least
    }
    if (found < 1) continue
    by.applyQuaternion(turn)
    const score = far - found * reach * 0.5
    if (by.lengthSq() < reach * reach * 3 && score < (best?.score ?? Infinity)) best = { by, score }
  }
  return best?.by ?? null
}

const ONE = new THREE.Vector3(1, 1, 1)

/** Models of building pieces stick out a little here and there. Their pieces are 3 m wide, so their sides are where those meet. */
export function snapBox(path: string, box: THREE.Box3) {
  if (!/\/building core\/|\/building\/parts\/static\//.test(path)) return box
  const near = (v: number) => (Math.abs(v - Math.round(v / 1.5) * 1.5) < NEXT ? Math.round(v / 1.5) * 1.5 : v)
  return new THREE.Box3(new THREE.Vector3(near(box.min.x), near(box.min.y), near(box.min.z)), new THREE.Vector3(near(box.max.x), near(box.max.y), near(box.max.z)))
}
