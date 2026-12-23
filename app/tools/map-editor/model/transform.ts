import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Vec3 } from '../format/world-file'
import type { MapObject } from './objects'

const euler = new Euler()
const quaternion = new Quaternion()
const position = new Vector3()
const scale = new Vector3()

/** Unity turns around z first, then x, then y. */
export function quaternionOf(rotation: Vec3, out = new Quaternion()) {
  return out.setFromEuler(euler.set(rotation[0] * MathUtils.DEG2RAD, rotation[1] * MathUtils.DEG2RAD, rotation[2] * MathUtils.DEG2RAD, 'YXZ'))
}

const angle = (value: number) => {
  const degrees = Math.round((((value * MathUtils.RAD2DEG) % 360) + 360) * 1000) / 1000
  return degrees >= 360 ? degrees - 360 : degrees
}

export function rotationOf(value: Quaternion): Vec3 {
  euler.setFromQuaternion(value, 'YXZ')
  return [angle(euler.x), angle(euler.y), angle(euler.z)]
}

type Placed = Pick<MapObject, 'position' | 'rotation' | 'scale'>

export const matrixOf = (object: Placed, out = new Matrix4()) => out.compose(position.fromArray(object.position), quaternionOf(object.rotation, quaternion), scale.fromArray(object.scale))

const tidy = (value: number) => Math.round(value * 10000) / 10000

export function placeOfMatrix(matrix: Matrix4): Placed {
  matrix.decompose(position, quaternion, scale)
  return { position: position.toArray().map(tidy) as Vec3, rotation: rotationOf(quaternion), scale: scale.toArray().map(tidy) as Vec3 }
}

/** Between the world of the map and three.js, which has z the other way around. The same both ways. */
const MIRROR = new Matrix4().makeScale(1, 1, -1)
export const mirrored = (matrix: Matrix4) => new Matrix4().multiplyMatrices(MIRROR, matrix).multiply(MIRROR)

/** The turn that makes something standing up follow a slope. */
export function leaning(rotation: Vec3, normal: Vec3): Vec3 {
  const lean = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), position.fromArray(normal))
  return rotationOf(lean.multiply(quaternionOf(rotation)))
}
