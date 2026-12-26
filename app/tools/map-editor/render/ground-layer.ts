import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import { TerrainField, type TerrainPictures } from '../../control-panel/map3d/render/terrain-field'
import { TerrainMapKind } from '../../control-panel/map3d/world/map-data'
import type { MapDocument } from '../model/document'
import { FLOOR, GRID_NAMES, type GridName, HEIGHT, heightOf, type Rect } from '../model/grids'
import type { FineLand } from '../terrain/brush'
import type { LandTrial } from '../terrain/monument-land'
import type { LandPatch } from '../terrain/patch'
import { DirtyTiles } from './dirty-tiles'
import { GroundPainter } from './ground-painter'
import { uploadPart } from './upload'

/** Metres in a step of the file. */
const STEP = HEIGHT / 32766
const bytesOf = (data: ArrayBufferView) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

/** Where a map lies in the world, as the 3D map wants to know it. */
export const placeOf = (size: number) => ({ terrainPosition: [-size / 2, FLOOR, -size / 2] as [number, number, number], terrainSize: [size, HEIGHT, size] as [number, number, number], oceanLevel: 0 })

export function fieldOf({ grids, size }: Pick<MapDocument, 'grids' | 'size'>, ready?: TerrainPictures) {
  const data = (kind: TerrainMapKind, name: GridName, bytesPerElement: number) => ({ kind, res: grids[name].res, channels: grids[name].channels, bytesPerElement, data: bytesOf(grids[name].data) })
  const field = new TerrainField(placeOf(size), data(TerrainMapKind.Height, 'height', 2), ready)
  field.setSplat(data(TerrainMapKind.Splat, 'splat', 1))
  field.setBiome(data(TerrainMapKind.Biome, 'biome', 1))
  field.setTopology(data(TerrainMapKind.Topology, 'topology', 4))
  field.setAlpha(data(TerrainMapKind.Alpha, 'alpha', 1))
  field.setWater(data(TerrainMapKind.Water, 'water', 2))
  return field
}

/** How long catching up with a large change may take in one frame (ms). Undoing half a map then doesn't stop everything. */
const PATIENCE = 7
/** Grass grows again and shadows of what stands on the land are looked at this often while the land is being worked on (ms). */
const PAUSE = 180

type Area = { x0: number; z0: number; x1: number; z1: number }

/** Takes what changed in the grids over to the picture, once a frame. */
export class GroundLayer {
  /** The land as it is drawn, which the brushes work on directly. Its heights are finer than those of the file. */
  readonly land: FineLand
  /** Has to be read from the grids. */
  private readonly read: Record<GridName, DirtyTiles>
  /** Was changed by a brush already, and has to be drawn. */
  private readonly drawn: DirtyTiles
  private readonly macro: DirtyTiles
  private patch: LandPatch | null = null
  private patchRect: Rect | null = null
  private trial: LandTrial | null = null
  private tried: LandTrial['rects'] = []
  private readonly painter: GroundPainter
  /** Pieces that are on the graphics card, but without their normals or colors. */
  private readonly bare: Rect[] = []
  private changed: Area | null = null
  private told = 0

  constructor(
    private readonly document: MapDocument,
    private readonly scene: MapScene
  ) {
    const { grids, size } = document
    this.land = { heights: scene.field!.heights!, res: grids.height.res, size }
    this.read = Object.fromEntries(GRID_NAMES.map((name) => [name, new DirtyTiles(grids[name].res)])) as Record<GridName, DirtyTiles>
    this.painter = new GroundPainter(scene.renderer)
    this.drawn = new DirtyTiles(grids.height.res)
    this.macro = new DirtyTiles(grids.splat.res)
  }

  private isOwn = false

  change(name: GridName, rect: Rect) {
    // What a brush did to the land is in there already, and finer than the grid has it.
    if (!this.isOwn) this.read[name].mark(rect)
  }

  /** For brushes that changed `land` themselves. Tells the rest of the editor too. */
  readonly changedLand = (rect: Rect) => {
    this.drawn.mark(rect)
    this.isOwn = true
    this.document.touched('height', rect)
    this.isOwn = false
  }

  /** Shows a change of the land that isn't made yet. Null shows it as it is. */
  preview(patch: LandPatch | null) {
    if (!patch && !this.patch) return
    if (this.patchRect) this.read.height.mark(this.patchRect)
    this.patch = patch
    this.patchRect = patch?.rect ?? null
    if (patch) this.read.height.mark(patch.rect)
  }

  get isPreviewing() {
    return !!this.patch
  }

  /** Shows land with everything on it the way it would be. Call it again when that changed. Null shows it as it is. */
  try(trial: LandTrial | null, isQuick = false) {
    if (!trial && !this.trial) return
    this.trial = trial
    const before = this.tried
    this.tried = trial?.rects.slice() ?? []
    for (const { grid, rect } of [...before, ...this.tried]) if (!isQuick || grid === 'height') this.read[grid].mark(rect)
  }

  get isTrying() {
    return !!this.trial
  }

  /** Catches up with everything, before a brush reads the land. */
  settle() {
    this.preview(null)
    this.try(null)
    this.readHeights(() => false)
  }

  private readHeights(isLate: () => boolean) {
    const { heights, res } = this.land
    const { data } = this.document.grids.height
    const { patch, patchRect } = this
    // It has to be put back on whatever gets read below it.
    if (patchRect && this.read.height.has(patchRect)) this.read.height.mark(patchRect)
    const hasPatch = !!patchRect && this.read.height.has(patchRect)
    this.read.height.take((rect) => {
      for (let z = rect.z0; z <= rect.z1; z++) for (let i = z * res + rect.x0, end = z * res + rect.x1; i <= end; i++) heights[i] = FLOOR + data[i] * STEP
      this.drawn.mark(rect)
    }, patch ? undefined : isLate)
    if (patch && hasPatch) patch.draw(heights, res)
  }

  /** `isWorking` while a brush is down: then everything has to be seen at once. */
  update(isWorking = false) {
    if (this.trial) this.trial.within(() => this.catchUp(true))
    else this.catchUp(isWorking)
  }

  private catchUp(isWorking: boolean) {
    const start = performance.now()
    const isLate = isWorking || this.patch ? () => false : () => performance.now() - start > PATIENCE
    if (!this.read.height.isEmpty) this.readHeights(isLate)
    if (!this.drawn.isEmpty) {
      this.drawn.take((rect) => this.drawHeights(rect), isLate)
      this.painter.paintNormals(this.scene.field!, this.bare.splice(0))
    }
    for (const name of ['water', 'splat', 'biome', 'alpha', 'topology'] as const) {
      if (!this.read[name].isEmpty && !isLate()) this.read[name].take((rect) => this.draw(name, rect), isLate)
    }
    if (!this.macro.isEmpty) {
      this.macro.take((rect) => this.bare.push(rect))
      this.painter.paintColors(this.scene.field!, this.bare.splice(0))
    }
    this.tell(start)
  }

  /** What stands on the ground or throws a shadow on it takes longer to work out again. */
  private tell(now: number) {
    const { changed, scene } = this
    if (!changed || now - this.told < PAUSE) return
    this.told = now
    this.changed = null
    scene.grass?.refresh(changed.x0, changed.z0, changed.x1, changed.z1)
    scene.props.version++
  }

  private note(name: GridName, { x0, z0, x1, z1 }: Rect) {
    const { res } = this.document.grids[name]
    const { size } = this.document
    const world = (cell: number) => (cell / res - 0.5) * size
    const area = { x0: world(x0 - 1), z0: world(z0 - 1), x1: world(x1 + 2), z1: world(z1 + 2) }
    const all = this.changed
    if (name === 'height' || name === 'water') this.scene.water?.changed(area.x0, area.z0, area.x1, area.z1)
    if (name === 'topology') this.scene.water?.seaChanged()
    if (name === 'height' || name === 'alpha') this.scene.environment.landChanged()
    // Grass and shadows don't go by the water.
    if (name === 'water') return
    this.changed = all ? { x0: Math.min(all.x0, area.x0), z0: Math.min(all.z0, area.z0), x1: Math.max(all.x1, area.x1), z1: Math.max(all.z1, area.z1) } : area
  }

  private drawHeights(rect: Rect) {
    const { scene } = this
    const { renderer } = scene
    const field = scene.field!
    const { res } = this.land
    // The ground next to it leans another way now too.
    this.bare.push({ x0: Math.max(0, rect.x0 - 1), z0: Math.max(0, rect.z0 - 1), x1: Math.min(res - 1, rect.x1 + 1), z1: Math.min(res - 1, rect.z1 + 1) })
    uploadPart(renderer, field.heightTexture, rect, 'r32f')
    scene.terrain?.updateBounds(rect.x0, rect.z0, rect.x1, rect.z1)
    this.note('height', rect)
  }

  private draw(name: Exclude<GridName, 'height'>, rect: Rect) {
    const { grids } = this.document
    const { renderer } = this.scene
    const field = this.scene.field!
    const { res, data, channels } = grids[name]
    const { x0, z0, x1, z1 } = rect
    if (name === 'water') {
      const out = field.water!
      for (let z = z0; z <= z1; z++) for (let i = z * res + x0; i <= z * res + x1; i++) out[i] = heightOf(data[i])
      this.note(name, rect)
      return uploadPart(renderer, field.waterTexture!, rect, 'r32f')
    }
    this.note(name, rect)
    if (name === 'splat' || name === 'biome') {
      const textures = name === 'splat' ? field.splatTextures! : [field.biomeTexture!]
      textures.forEach((texture, t) => {
        const out = texture.image.data as Uint8Array
        for (let c = 0; c < 4 && t * 4 + c < channels; c++) {
          const from = (t * 4 + c) * res * res
          for (let z = z0; z <= z1; z++) for (let i = z * res + x0, end = z * res + x1; i <= end; i++) out[i * 4 + c] = data[from + i]
        }
        uploadPart(renderer, texture, rect, 'rgba8')
      })
      // Biomes may have cells of another size than the ground.
      const scale = grids.splat.res / res
      this.macro.mark({ x0: Math.floor(x0 * scale), z0: Math.floor(z0 * scale), x1: Math.min(grids.splat.res - 1, Math.ceil((x1 + 1) * scale) - 1), z1: Math.min(grids.splat.res - 1, Math.ceil((z1 + 1) * scale) - 1) })
      return
    }
    const texture = name === 'alpha' ? field.alphaTexture! : field.topologyTexture!
    const { data: out } = texture.image as { data: Uint8Array }
    const from = bytesOf(data)
    const width = name === 'alpha' ? 1 : 4
    for (let z = z0; z <= z1; z++) out.set(from.subarray((z * res + x0) * width, (z * res + x1 + 1) * width), (z * res + x0) * width)
    uploadPart(renderer, texture, rect, name === 'alpha' ? 'r8' : 'rgba8')
  }

  dispose() {
    this.painter.dispose()
  }
}
