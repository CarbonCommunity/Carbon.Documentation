import type { MeshData } from './mesh'

/** The one model cables between poles are made of: a tube as long and as wide as it is scaled. */
const CABLE_MESH = '1x1_tube_uvs'
/** The settings of the one material it is used with (Custom/Wire), whose shader thins the tube and lets it sag. */
const DROP = 4.5
const THICKNESS = 0.04
const RADIUS = 0.01
/** How often the picture repeats along it. The game goes by its length. */
const REPEATS = 10

/** Gives a cable the shape the game's shader does. What isn't one stays as it is. */
export function shapeCable(mesh: MeshData | null): MeshData | null {
  if (mesh?.name !== CABLE_MESH || !mesh.normals) {
    return mesh
  }
  const { positions, normals, uv0 } = mesh
  for (let i = 0; i < positions.length; i += 3) {
    const along = positions[i + 2] + 0.5
    positions[i] = positions[i] * THICKNESS + normals[i] * RADIUS
    positions[i + 1] = positions[i + 1] * THICKNESS + normals[i + 1] * RADIUS - DROP * along * (1 - along)
    if (uv0) {
      const u = (i / 3) * 2
      const around = uv0[u + 1]
      uv0[u] = around
      uv0[u + 1] = along * REPEATS
    }
  }
  const radius = THICKNESS / 2 + RADIUS
  const low = -DROP / 4 - radius
  mesh.boundsCenter = [0, (low + radius) / 2, 0]
  mesh.boundsExtent = [radius, (radius - low) / 2, 0.5]
  return mesh
}
