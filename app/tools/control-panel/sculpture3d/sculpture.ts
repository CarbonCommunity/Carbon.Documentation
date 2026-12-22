import { lz4Decompress } from '../../rust-files/unity/lz4'

/** How far every point of a grid is from the surface: under 128 is inside. */
export interface Sculpture {
  size: [x: number, y: number, z: number]
  field: Uint8Array
}

export interface SculptureMesh {
  positions: Float32Array<ArrayBuffer>
  normals: Float32Array<ArrayBuffer>
  indices: Uint32Array<ArrayBuffer>
}

const SURFACE = 128
/** The game takes no more than this either. */
const MAX_BYTES = 655_360

/** A sculpture as Rust stores it: a small protobuf message (1 is the size, 2 the grid) behind LZ4. */
export function readSculpture(file: Uint8Array): Sculpture {
  const data = lz4Decompress(file, MAX_BYTES)
  const view = new DataView(data.buffer)
  let size: Sculpture['size'] | undefined
  let field: Uint8Array | undefined
  let at = 0
  const length = () => {
    let value = 0
    for (let shift = 0; shift < 28; shift += 7) {
      const byte = data[at++]
      value |= (byte & 127) << shift
      if (byte < 128) return value
    }
    throw new Error('This isn’t a sculpture')
  }
  while (!size || !field) {
    const tag = data[at++]
    if (tag !== 10 && tag !== 18) throw new Error('This isn’t a sculpture')
    const end = length() + at
    if (tag === 18) field = data.subarray(at, end)
    else {
      size = [0, 0, 0]
      for (let i = at; i + 5 <= end; i += 5) size[(data[i] >> 3) - 1] = view.getFloat32(i + 1, true)
    }
    at = end
  }
  if (size.some((x) => !Number.isInteger(x) || x < 2) || size[0] * size[1] * size[2] !== field.length) throw new Error('This sculpture is damaged')
  return { size, field }
}

/** The surface of a sculpture, one cell of the grid as a unit and standing on zero. One corner for every cell the surface goes through, in the middle of where it does. */
export function meshOf({ size: [width, height, depth], field }: Sculpture): SculptureMesh {
  const layer = width * height
  const valueAt = (x: number, y: number, z: number) => field[x + y * width + z * layer]
  const corners = new Int32Array(field.length).fill(-1)
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  for (let z = 0; z < depth - 1; z++) {
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const sum = [0, 0, 0]
        let crossings = 0
        // The twelve edges of the cell: along each axis, from four corners.
        for (let axis = 0; axis < 3; axis++) {
          for (let i = 0; i < 4; i++) {
            const from = [0, 0, 0]
            from[(axis + 1) % 3] = i & 1
            from[(axis + 2) % 3] = i >> 1
            const to = [...from]
            to[axis] = 1
            const a = valueAt(x + from[0], y + from[1], z + from[2])
            const b = valueAt(x + to[0], y + to[1], z + to[2])
            if (a < SURFACE === b < SURFACE) continue
            from[axis] = (SURFACE - a) / (b - a)
            for (let j = 0; j < 3; j++) sum[j] += from[j]
            crossings++
          }
        }
        if (crossings === 0) continue
        const [u, v, w] = sum.map((value) => value / crossings)
        // Away from the inside is where the distance grows.
        const slope = [0, 0, 0]
        for (let i = 0; i < 8; i++) {
          const [cx, cy, cz] = [i & 1, (i >> 1) & 1, i >> 2]
          const value = valueAt(x + cx, y + cy, z + cz)
          const [fx, fy, fz] = [cx ? u : 1 - u, cy ? v : 1 - v, cz ? w : 1 - w]
          slope[0] += (cx ? value : -value) * fy * fz
          slope[1] += (cy ? value : -value) * fx * fz
          slope[2] += (cz ? value : -value) * fx * fy
        }
        const steepness = Math.hypot(...slope) || 1
        corners[x + y * width + z * layer] = positions.length / 3
        // Unity is left-handed, so Z is the other way round here.
        positions.push(x + u - (width - 1) / 2, y + v, (depth - 1) / 2 - z - w)
        normals.push(slope[0] / steepness, slope[1] / steepness, -slope[2] / steepness)
      }
    }
  }

  // Every edge of the grid the surface goes through joins the four cells around it.
  const steps = [1, width, layer]
  for (let z = 0; z < depth - 1; z++) {
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const at = x + y * width + z * layer
        const isInside = field[at] < SURFACE
        for (let axis = 0; axis < 3; axis++) {
          if (isInside === field[at + steps[axis]] < SURFACE) continue
          const [i, j] = [(axis + 1) % 3, (axis + 2) % 3]
          const place = [x, y, z]
          if (place[i] === 0 || place[j] === 0) continue
          const quad = [corners[at], corners[at - steps[i]], corners[at - steps[i] - steps[j]], corners[at - steps[j]]]
          if (quad.includes(-1)) continue
          const [a, b, c, d] = isInside ? quad.reverse() : quad
          indices.push(a, b, c, a, c, d)
        }
      }
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) }
}
