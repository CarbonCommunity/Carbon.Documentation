import type { MeshData } from './mesh'

/** Between the key of a mesh and the pose it is asked for in. */
const MARK = '|pose='
/** Bones of copies of the same thing differ by rounding alone: they share a mesh this way. */
const PRECISION = 1e4
const FIELDS = 12

/** The key of a mesh the way its bones stand (column-major, in the space of the object the mesh is on), for whoever draws it without a skeleton. */
export function posedKey(key: string, bones: number[][]): string {
  const rows = bones.map((x) => [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => Math.round(x[i] * PRECISION)).join(','))
  return `${key}${MARK}${rows.join(',')}`
}

/** Splits such a key again. The pose is null for a mesh as it is. */
export function poseOf(key: string): { key: string; pose: number[] | null } {
  const at = key.indexOf(MARK)
  return at < 0 ? { key, pose: null } : { key: key.slice(0, at), pose: key.slice(at + MARK.length).split(',').map((x) => Number(x) / PRECISION) }
}

/** Gives a mesh the shape its bones pull it into. Without a bone for every one it was made with it stays as it is. */
export function poseMesh(mesh: MeshData | null, pose: number[]): MeshData | null {
  const skin = mesh?.skin
  if (!mesh || !skin || skin.bindPoses.length === 0 || (pose.length / FIELDS) * 16 < skin.bindPoses.length) {
    return mesh
  }
  const { bindPoses, indices, weights } = skin
  const count = bindPoses.length / 16
  /** Mesh space to where the bone puts it: three columns and the offset. */
  const moves = new Float64Array(count * FIELDS)
  for (let b = 0; b < count; b++) {
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 3; row++) {
        let sum = column === 3 ? pose[b * FIELDS + 9 + row] : 0
        for (let k = 0; k < 3; k++) {
          sum += pose[b * FIELDS + k * 3 + row] * bindPoses[b * 16 + column * 4 + k]
        }
        moves[b * FIELDS + column * 3 + row] = sum
      }
    }
  }
  const move = new Float64Array(FIELDS)
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  const turn = (data: Float32Array | null, at: number) => {
    if (!data) {
      return
    }
    const [x, y, z] = [data[at], data[at + 1], data[at + 2]]
    const out = [0, 1, 2].map((row) => move[row] * x + move[3 + row] * y + move[6 + row] * z)
    const length = Math.hypot(...out) || 1
    for (let row = 0; row < 3; row++) {
      data[at + row] = out[row] / length
    }
  }
  const { positions, normals, tangents } = mesh
  for (let v = 0; v < mesh.vertexCount; v++) {
    move.fill(0)
    let total = 0
    for (let i = v * 4; i < v * 4 + 4; i++) {
      const weight = weights[i]
      const bone = indices[i]
      if (weight > 0 && bone < count) {
        total += weight
        for (let k = 0; k < FIELDS; k++) {
          move[k] += moves[bone * FIELDS + k] * weight
        }
      }
    }
    if (total > 0) {
      const at = v * 3
      const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]]
      for (let row = 0; row < 3; row++) {
        positions[at + row] = (move[row] * x + move[3 + row] * y + move[6 + row] * z + move[9 + row]) / total
      }
      turn(normals, at)
      turn(tangents, v * 4)
    }
    for (let row = 0; row < 3; row++) {
      low[row] = Math.min(low[row], positions[v * 3 + row])
      high[row] = Math.max(high[row], positions[v * 3 + row])
    }
  }
  if (mesh.vertexCount > 0) {
    mesh.boundsCenter = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2]
    mesh.boundsExtent = [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2]
  }
  delete mesh.skin
  return mesh
}
