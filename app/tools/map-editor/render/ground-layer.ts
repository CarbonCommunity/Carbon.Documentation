import type * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import { TerrainMapKind } from '../../control-panel/map3d/world/map-data'
import type { MapDocument } from '../model/document'
import { FLOOR, type GridName, HEIGHT, heightOf, join, type Rect } from '../model/grids'
import { uploadPart } from './upload'

const bytesOf = (data: ArrayBufferView) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

/** Where a map lies in the world, as the 3D map wants to know it. */
export const placeOf = (size: number) => ({ terrainPosition: [-size / 2, FLOOR, -size / 2] as [number, number, number], terrainSize: [size, HEIGHT, size] as [number, number, number], oceanLevel: 0 })

export function fieldOf({ grids, size }: MapDocument) {
  const data = (kind: TerrainMapKind, name: GridName, bytesPerElement: number) => ({ kind, res: grids[name].res, channels: grids[name].channels, bytesPerElement, data: bytesOf(grids[name].data) })
  const field = new TerrainField(placeOf(size), data(TerrainMapKind.Height, 'height', 2))
  field.setSplat(data(TerrainMapKind.Splat, 'splat', 1))
  field.setBiome(data(TerrainMapKind.Biome, 'biome', 1))
  field.setTopology(data(TerrainMapKind.Topology, 'topology', 4))
  field.setAlpha(data(TerrainMapKind.Alpha, 'alpha', 1))
  field.setWater(data(TerrainMapKind.Water, 'water', 2))
  return field
}

/** Takes what changed in the grids over to the picture, once a frame. */
export class GroundLayer {
  private readonly dirty = new Map<GridName, Rect>()

  constructor(
    private readonly document: MapDocument,
    private readonly scene: MapScene
  ) {}

  change(name: GridName, rect: Rect) {
    this.dirty.set(name, join(this.dirty.get(name) ?? null, rect))
  }

  update() {
    if (!this.dirty.size) return
    const { grids, size } = this.document
    const { scene } = this
    const field = scene.field!
    const { renderer } = scene
    let changed: { x0: number; z0: number; x1: number; z1: number } | null = null
    for (const [name, rect] of this.dirty) {
      const { res, data, channels } = grids[name]
      const { x0, z0, x1, z1 } = rect
      const world = (cell: number) => (cell / res - 0.5) * size
      const area = { x0: world(x0 - 1), z0: world(z0 - 1), x1: world(x1 + 2), z1: world(z1 + 2) }
      if (name === 'height' || name === 'water') scene.water?.changed(area.x0, area.z0, area.x1, area.z1)
      if (name !== 'water') changed = changed ? { x0: Math.min(changed.x0, area.x0), z0: Math.min(changed.z0, area.z0), x1: Math.max(changed.x1, area.x1), z1: Math.max(changed.z1, area.z1) } : area
      if (name === 'height' || name === 'water') {
        const out = name === 'height' ? field.heights! : field.water!
        for (let z = z0; z <= z1; z++) for (let i = z * res + x0; i <= z * res + x1; i++) out[i] = heightOf(data[i])
        uploadPart(renderer, name === 'height' ? field.heightTexture : field.waterTexture!, rect, 'r32f')
        if (name === 'height') {
          const around = { x0: Math.max(0, x0 - 1), z0: Math.max(0, z0 - 1), x1: Math.min(res - 1, x1 + 1), z1: Math.min(res - 1, z1 + 1) }
          field.paintNormals(field.normalTexture.image.data as Uint8Array, around.x0, around.z0, around.x1, around.z1)
          uploadPart(renderer, field.normalTexture, around, 'rgba8')
          scene.terrain?.updateBounds(x0, z0, x1, z1)
        }
      } else if (name === 'splat' || name === 'biome') {
        const textures = name === 'splat' ? field.splatTextures! : [field.biomeTexture!]
        textures.forEach((texture, t) => {
          const out = texture.image.data as Uint8Array
          for (let c = 0; c < 4 && t * 4 + c < channels; c++) {
            const from = (t * 4 + c) * res * res
            for (let z = z0; z <= z1; z++) for (let i = z * res + x0; i <= z * res + x1; i++) out[i * 4 + c] = data[from + i]
          }
          uploadPart(renderer, texture, rect, 'rgba8')
        })
        const macro = field.macroTexture as THREE.DataTexture
        // Biomes may have cells of another size than the ground.
        const scale = grids.splat.res / res
        const part = { x0: Math.floor(x0 * scale), z0: Math.floor(z0 * scale), x1: Math.min(grids.splat.res - 1, Math.ceil((x1 + 1) * scale) - 1), z1: Math.min(grids.splat.res - 1, Math.ceil((z1 + 1) * scale) - 1) }
        field.paintMacro(macro.image.data as Uint8Array, part.x0, part.z0, part.x1, part.z1)
        uploadPart(renderer, macro, part, 'rgba8')
      } else {
        const texture = name === 'alpha' ? field.alphaTexture! : field.topologyTexture!
        const { data: out } = texture.image as { data: Uint8Array }
        const from = bytesOf(data)
        const width = name === 'alpha' ? 1 : 4
        for (let z = z0; z <= z1; z++) out.set(from.subarray((z * res + x0) * width, (z * res + x1 + 1) * width), (z * res + x0) * width)
        uploadPart(renderer, texture, rect, name === 'alpha' ? 'r8' : 'rgba8')
      }
    }
    this.dirty.clear()
    if (changed) scene.grass?.refresh(changed.x0, changed.z0, changed.x1, changed.z1)
    scene.props.version++
  }
}
