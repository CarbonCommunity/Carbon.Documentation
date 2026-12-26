import * as THREE from 'three'
import type { AssetClient } from '../../rust-files/client'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { Placement } from '../../control-panel/map3d/render/prop-renderer'
import type { PrefabSet } from '../../control-panel/map3d/world/map-data'
import type { MapDocument } from '../model/document'
import { EffectLayer, type PlacedEffect } from './effect-layer'
import type { GrowthLayer } from './growth-layer'
import type { SpawnLayer } from './spawn-layer'
import type { Vec3 } from '../format/world-file'
import type { MapObject } from '../model/objects'
import { matrixOf, quaternionOf } from '../model/transform'
import type { Prefabs } from '../model/prefabs'
import type { Skins } from '../model/skins'
import { splitSkin } from '../../rust-files/skin'
import type { Shapes } from '../../control-panel/map3d/render/shapes'
import { ZoneLayer } from '../../control-panel/map3d/render/zone-layer'

const MARKER_COLORS: Record<string, string> = { Monument: '#ff5b38', Decor: '#8fae6a', Dungeon: '#8b7fd0', Road: '#a09a92', River: '#4aa3d8', Powerline: '#d8c14a' }
const markerColors = new Map<string, THREE.Color>()
function markerColor(category: string) {
  let color = markerColors.get(category)
  if (!color) markerColors.set(category, (color = new THREE.Color(MARKER_COLORS[category.split(' ')[0]] ?? '#d9d3ca')))
  return color
}

const PICK_TIME = 250
/** Nobody waits longer than this for a map to be there (ms). */
const START_TIME = 60_000
/** Blocks and zones are worked out this long a frame (ms). */
const MARKS_TIME = 1.5
/** Objects worked on between looks at the time. */
const MARKS_STEP = 128
/** While files are read there is news all the time. It shows at most this often (ms). */
const MARKS_NEWS = 400

const FULL: Vec3 = [1, 1, 1]
/** Metres a click looks past the middles of a prefab's parts, and how much farther for one whose real size isn't known yet. */
const PART_REACH = 12
const UNREAD_REACH = 45
/** How long changes may take in a frame (ms). */
const FLUSH_SHARE = 4
/** Metres between the places cells are looked up at. No cell is smaller. */
const CELL_STEP = 90
const largest = (scale: readonly number[]) => Math.max(Math.abs(scale[0]), Math.abs(scale[1]), Math.abs(scale[2]))

/** Everything placed on the map, drawn from the game's files, or as plain blocks without them. */
export class ObjectLayer {
  /** Blocks for what can't be drawn any other way. */
  readonly markers = new THREE.Group()
  /** Once the game's files are open. */
  zones: ZoneLayer | null = null
  effects: EffectLayer | null = null
  /** What grows by itself. The scene gets it together with the placed ones of the same prefab. */
  growth: GrowthLayer | null = null
  /** What the server puts there by itself. */
  spawns: SpawnLayer | null = null
  /** All of them, or only those of what is selected. */
  private showsZones = false
  private picked: ReadonlySet<number> = new Set<number>()
  private isPickDirty = false
  private zoneRange = Infinity
  private marks: THREE.InstancedMesh | null = null
  private markKeys: number[] = []
  /** The keys of a prefab's objects by stream cell. */
  private readonly cells = new Map<string, Map<number, Set<number>>>()
  /** Where each object is drawn now. With a skin, the path is one of its own (`lookOf`). */
  private readonly homes = new Map<number, { path: string; cell: number }>()
  private readonly dirty = new Map<string, Set<number>>()
  /** Prefabs whose last change the scene is still busy with. The next one has to wait, or both would stay in the picture. */
  private readonly busy = new Map<string, Promise<void>>()
  /** Not drawn here: those someone hid, and those that are drawn by whoever moves them for now. */
  private lifted: ReadonlySet<number> = new Set<number>()
  private held: ReadonlySet<number> = new Set<number>()
  private hidden: ReadonlySet<number> = new Set<number>()
  /** The largest any object of a prefab is, against the prefab itself. */
  private readonly sizes = new Map<string, number>()
  private isStreaming = false
  private isGone = false
  private isMarksDirty = true
  /** Blocks and zones being worked out, a little every frame. */
  private marking: Generator<void, void> | null = null
  private marked = -Infinity
  /** Objects whose prefab the game's files don't have, once the rest is drawn from those. */
  private readonly unknown = new Set<number>()
  private checked = 0

  constructor(
    private readonly document: MapDocument,
    private readonly scene: MapScene,
    private readonly prefabs: Prefabs,
    private readonly skins: Skins,
    private readonly shapes: () => Shapes | null
  ) {
    this.markers.name = 'Markers'
    scene.root.add(this.markers)
  }

  /** For what can't be seen in the game. */
  useZones(client: AssetClient) {
    this.zones?.dispose()
    this.zones = new ZoneLayer(client, () => (this.hasNews = true))
    this.zones.group.visible = this.isEditing
    this.zones.setRange(this.zoneRange)
    this.scene.root.add(this.zones.group)
    this.effects?.dispose()
    this.effects = new EffectLayer(client, this.scene, () => (this.hasNews = true))
    this.scene.root.add(this.effects.group)
  }

  /** All zones up to `range`, or only those of what is selected. On foot there are none. */
  setZonesShown(isShown: boolean, range: number, isEditing: boolean) {
    if (isShown !== this.showsZones) this.isMarksDirty = true
    this.showsZones = isShown
    this.isEditing = isEditing
    this.zoneRange = isShown ? range : Infinity
    this.zones?.setRange(this.zoneRange)
    if (this.zones) this.zones.group.visible = isEditing
  }

  private isEditing = true

  showZonesOf(keys: ReadonlySet<number>) {
    this.picked = keys
    this.isPickDirty = true
  }

  /** The scene has everything to begin with, and takes changes. */
  get isReady() {
    return this.isStreaming
  }

  private get loader() {
    return this.isStreaming ? this.scene.loader : null
  }

  /** The placed prefabs the way the scene wants them to begin with. */
  start(): PrefabSet {
    // Changes may have come in already, and all of it is looked at again here.
    for (const x of [this.cells, this.homes, this.dirty, this.sizes]) x.clear()
    const objects: MapObject[] = []
    this.unknown.clear()
    for (const object of this.document.objects.values()) {
      // Those that are hidden come once they are shown again.
      if (this.lifted.has(object.key)) continue
      if (this.prefabs.pathOf(object.prefab)) objects.push(object)
      else this.unknown.add(object.key)
    }
    const paths: string[] = []
    const known = new Map<string, number>()
    const set: PrefabSet = { paths, count: objects.length, pathIndex: new Int32Array(objects.length), positions: new Float32Array(objects.length * 3), rotations: new Float32Array(objects.length * 4), scales: new Float32Array(objects.length * 3), categories: null }
    const quaternion = new THREE.Quaternion()
    const loader = this.scene.loader!
    objects.forEach((object, i) => {
      const path = this.lookOf(object)!
      let index = known.get(path)
      if (index === undefined) known.set(path, (index = paths.push(path) - 1))
      set.pathIndex[i] = index
      set.positions.set(object.position, i * 3)
      quaternionOf(object.rotation, quaternion).toArray(set.rotations, i * 4)
      set.scales.set(this.prefabs.shown(object).scale, i * 3)
      this.put(object, path, loader.cellOf(object.position[0], object.position[2]))
    })
    return set
  }

  /** The scene has everything from `start`. From here on changes go to it. */
  begin() {
    this.isStreaming = true
    this.isMarksDirty = true
  }

  /** The game's files were closed. All of it is drawn as blocks, until `start`. */
  unload() {
    this.isStreaming = false
    this.zones?.dispose()
    this.effects?.dispose()
    this.zones = this.effects = this.growth = this.spawns = null
    for (const x of [this.cells, this.homes, this.dirty, this.busy, this.sizes, this.unknown]) x.clear()
    this.missing = 0
    this.marking = null
    this.isMarksDirty = true
  }

  /** Everything placed that isn't out of the picture. */
  *all() {
    for (const [key, { path }] of this.homes) {
      const object = this.document.objects.get(key)
      if (object) yield { key, path: splitSkin(path).name, matrix: matrixOf(this.prefabs.shown(object)) }
    }
  }

  /** What an object is drawn with. */
  private lookOf({ key, prefab }: MapObject) {
    return this.skins.lookOf(key, this.prefabs.pathOf(prefab))
  }

  private put(object: MapObject, path: string, cell: number) {
    this.homes.set(object.key, { path, cell })
    const size = largest(this.prefabs.shown(object).scale)
    if (size > (this.sizes.get(path) ?? 0)) this.sizes.set(path, size)
    let cells = this.cells.get(path)
    if (!cells) this.cells.set(path, (cells = new Map()))
    const keys = cells.get(cell)
    if (keys) keys.add(object.key)
    else cells.set(cell, new Set([object.key]))
  }

  /** Has the scene fetch a prefab in a cell again. */
  spoil(path: string, cell: number) {
    const cells = this.dirty.get(path)
    if (cells) cells.add(cell)
    else this.dirty.set(path, new Set([cell]))
  }

  change(items: { key: number }[]) {
    this.isMarksDirty = true
    this.effects?.change()
    const { loader } = this.scene
    if (!loader) return
    for (const { key } of items) this.place(key)
  }

  private place(key: number) {
    const loader = this.scene.loader!
    const old = this.homes.get(key)
    if (old) {
      this.cells.get(old.path)?.get(old.cell)?.delete(key)
      this.homes.delete(key)
      this.spoil(old.path, old.cell)
    }
    const object = this.document.objects.get(key)
    const own = object && !this.lifted.has(key) && this.prefabs.pathOf(object.prefab)
    const path = own && this.lookOf(object)
    if (object && !this.lifted.has(key) && !path) this.unknown.add(key)
    else this.unknown.delete(key)
    if (!path) return this.spawns?.remove(key)
    if (this.spawns?.has(own)) this.spawns.place(key, own, matrixOf(this.prefabs.shown(object)))
    else this.spawns?.remove(key)
    const cell = loader.cellOf(object.position[0], object.position[2])
    this.put(object, path, cell)
    this.spoil(path, cell)
  }

  /** Takes objects out of the picture while something else draws them. Lifting nothing puts them back. */
  lift(keys: Iterable<number>) {
    this.held = new Set(keys)
    return this.lacking()
  }

  /** Takes objects out of the picture until they are shown again. */
  hide(keys: ReadonlySet<number>) {
    this.hidden = keys
    return this.lacking()
  }

  private lacking() {
    const before = this.lifted
    this.lifted = this.held.size && this.hidden.size ? new Set([...this.held, ...this.hidden]) : this.held.size ? this.held : this.hidden
    this.isMarksDirty = true
    this.effects?.change()
    if (!this.scene.loader) return Promise.resolve()
    const paths = new Set<string>()
    const place = (key: number) => {
      this.place(key)
      const object = this.document.objects.get(key)
      const path = object && this.lookOf(object)
      if (path) paths.add(path)
    }
    for (const key of before) if (!this.lifted.has(key)) place(key)
    for (const key of this.lifted) if (!before.has(key)) place(key)
    return this.settle([...paths])
  }

  /** Resolves once these objects are drawn the way they are now, textures and all. */
  async whenDrawn(keys: Iterable<number>) {
    // Of a map that is still being opened nothing is there yet.
    const until = performance.now() + START_TIME
    while (!this.isGone && !this.isStreaming && this.prefabs.isKnown.value && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 50))
    if (this.isGone) return
    const paths = new Set<string>()
    for (const key of keys) {
      const home = this.homes.get(key)
      if (home) paths.add(home.path)
    }
    await this.settle([...paths])
    await Promise.all([...paths].map((x) => this.scene.loader?.whenTextured(x)))
  }

  /** Resolves once the scene shows the last changes of these prefabs. */
  async settle(paths: string[]) {
    for (;;) {
      this.flush(Infinity)
      const waits = paths.flatMap((x) => this.busy.get(x) ?? [])
      if (!waits.length) return
      await Promise.all(waits)
    }
  }

  /** What changed goes to the scene. Of a lot, as much as fits in this many ms, and the rest with the next frames. */
  private flush(share: number) {
    const { loader } = this
    if (!loader || !this.dirty.size) return
    const until = performance.now() + share
    for (const [path, cells] of this.dirty) {
      if (this.busy.has(path)) continue
      const all = new Map<number, Placement[]>()
      for (const cell of cells) {
        const keys = [...(this.cells.get(path)?.get(cell) ?? [])]
        const placed: Placement[] = keys.map((key) => {
          const object = this.document.objects.get(key)!
          return { matrix: matrixOf(this.prefabs.shown(object)).toArray(new Float32Array(16)), biome: this.scene.field!.dominantBiome(object.position[0], object.position[2]) }
        })
        all.set(cell, placed.concat(this.growth?.at(path, cell) ?? [], this.spawns?.at(path, cell) ?? []))
      }
      this.dirty.delete(path)
      const work: Promise<void> = loader.setPlacements(path, all).catch(() => {}).finally(() => this.busy.get(path) === work && this.busy.delete(path))
      this.busy.set(path, work)
      if (performance.now() > until) break
    }
  }

  update(seconds: number) {
    this.flush(FLUSH_SHARE)
    this.effects?.update(seconds, () => this.placedEffects())
    // Which prefabs draw nothing only turns out as they are read.
    if (this.isStreaming && performance.now() - this.checked > 2000) {
      this.checked = performance.now()
      const { loader } = this.scene
      if (loader && this.zones) for (const path of this.cells.keys()) {
        const { name } = splitSkin(path)
        if (loader.isUnseen(path)) void this.zones.read(name)
        else if (loader.isSeen(path)) void this.zones.read(name, true)
        if (loader.isBare(path)) void this.effects?.read(name)
      }
      const { missing } = loader ?? { missing: 0 }
      if (missing !== this.missing) {
        this.missing = missing
        this.hasNews = true
      }
    }
    const now = performance.now()
    // Never over again halfway: with changes every frame it wouldn't get to the end.
    if (!this.marking && (this.isMarksDirty || (this.hasNews && now - this.marked > MARKS_NEWS))) {
      this.isMarksDirty = this.hasNews = this.isPickDirty = false
      this.marking = this.drawMarks()
    } else if (!this.marking && this.isPickDirty) {
      this.isPickDirty = false
      if (!this.showsZones && this.zones) this.marking = this.showPicked(this.zones)
    }
    while (this.marking && performance.now() - now < MARKS_TIME) {
      if (this.marking.next().done) {
        this.marking = null
        this.marked = now
      }
    }
  }

  private missing = 0
  /** More was read of what prefabs look like. */
  private hasNews = false

  /** The keys of what is drawn as a block. Goes by prefab, as there are far fewer of those than objects. */
  private *markedKeys(): Iterable<number> {
    if (!this.isStreaming) {
      for (const key of this.document.objects.keys()) if (!this.lifted.has(key)) yield key
      return
    }
    yield* this.unknown
    for (const [path, cells] of this.cells) {
      if ((this.showsZones && this.zones?.has(splitSkin(path).name)) || !(this.scene.loader?.isEmpty(path) || this.effects?.has(splitSkin(path).name))) continue
      for (const keys of cells.values()) yield* keys
    }
  }

  /** Where effects are that are all there is of a prefab. */
  private *placedEffects(): Iterable<PlacedEffect> {
    for (const [look, cells] of this.cells) {
      const path = splitSkin(look).name
      if (!this.effects!.has(path)) continue
      for (const keys of cells.values()) {
        for (const key of keys) {
          const object = this.document.objects.get(key)
          if (object) yield { key, path, position: object.position, matrix: () => matrixOf(this.prefabs.shown(object)) }
        }
      }
    }
  }

  /** How wide its block is (m). Next to an effect it is only there to be clicked. */
  private blockOf({ category, prefab }: MapObject) {
    if (!this.isStreaming) return category === 'Monument' ? 8 : 2.2
    const path = this.prefabs.pathOf(prefab)
    return path && this.effects?.has(path) ? 0.3 : category === 'Monument' ? 8 : 0.8
  }

  private *showPicked(zones: ZoneLayer): Generator<void, void> {
    yield* zones.set(this.zonedObjects())
    this.scene.props.version++
  }

  private *zonedObjects() {
    if (!this.showsZones) {
      for (const key of this.picked) {
        const object = this.lifted.has(key) || this.hidden.has(key) ? undefined : this.document.objects.get(key)
        const path = object && this.prefabs.pathOf(object.prefab)
        if (path && this.zones?.has(path)) yield { key, path, matrix: matrixOf(this.prefabs.shown(object)) }
      }
      return
    }
    for (const [look, cells] of this.cells) {
      const path = splitSkin(look).name
      if (!this.zones?.has(path)) continue
      for (const keys of cells.values()) {
        for (const key of keys) {
          const object = this.document.objects.get(key)
          if (object) yield { key, path, matrix: matrixOf(this.prefabs.shown(object)) }
        }
      }
    }
  }

  private *drawMarks(): Generator<void, void> {
    const objects: MapObject[] = []
    let n = 0
    for (const key of this.markedKeys()) {
      const object = this.document.objects.get(key)
      if (object) objects.push(object)
      if (++n % (MARKS_STEP * 8) === 0) yield
    }
    const matrices = new Float32Array(objects.length * 16)
    const colors = new Float32Array(objects.length * 3)
    const matrix = new THREE.Matrix4()
    const size = new THREE.Matrix4()
    for (const [i, object] of objects.entries()) {
      const { position, rotation, category } = object
      const wide = this.blockOf(object)
      matrixOf({ position, rotation, scale: FULL }, matrix).multiply(size.makeScale(wide, wide * 1.2, wide)).toArray(matrices, i * 16)
      markerColor(category).toArray(colors, i * 3)
      if (++n % MARKS_STEP === 0) yield
    }
    this.placeMarks(objects.length, matrices, colors)
    this.markKeys = objects.map((x) => x.key)
    this.scene.props.version++
    if (this.zones) yield* this.zones.set(this.zonedObjects())
  }

  private placeMarks(count: number, matrices: Float32Array, colors: Float32Array) {
    if (!this.marks || this.marks.instanceMatrix.count < count) {
      this.marks?.removeFromParent()
      this.marks?.dispose()
      const geometry = this.marks?.geometry ?? new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
      const material = (this.marks?.material as THREE.Material) ?? new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.05 })
      const room = Math.max(256, Math.ceil(count * 1.5))
      this.marks = new THREE.InstancedMesh(geometry, material, room)
      this.marks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3)
      this.marks.frustumCulled = false
      this.markers.add(this.marks)
    }
    const { marks } = this
    marks.count = count
    // Three.js would still set everything up for a draw of nothing.
    marks.visible = count > 0
    for (const [attribute, values] of [[marks.instanceMatrix, matrices], [marks.instanceColor!, colors]] as const) {
      ;(attribute.array as Float32Array).set(values)
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, values.length)
      attribute.needsUpdate = true
    }
  }

  // ---------- Picking ----------

  /** The object under the pointer. The ray and the point are in the map's space, `point` is where the ray ends. */
  async pick(ray: THREE.Ray, point: THREE.Vector3 | null, hidden: ReadonlySet<number>): Promise<number | null> {
    const reach = point ? ray.origin.distanceTo(point) : 1e9
    const mark = this.pickMark(ray, reach + 1, hidden)
    if (mark !== null) return mark
    const zone = (this.showsZones && this.zones?.pick(ray, reach, hidden)) || null
    const { loader } = this
    const shapes = this.shapes()
    if (!loader || !shapes || !point) return zone
    const close: { object: MapObject; path: string; isNear: boolean }[] = []
    for (const [path, cells] of this.cells) {
      const extent = loader.extentOf(path)
      // Not `!extent`: things of a single part have an extent of 0.
      if (extent === null) continue
      const reachOfAll = shapes.reachOf(path)
      const own = Math.max(extent, reachOfAll ?? 0)
      const past = reachOfAll === null ? UNREAD_REACH : PART_REACH
      const most = Math.min(800, own * (this.sizes.get(path) ?? 1) + past)
      for (const keys of this.cellsNear(cells, point, most)) {
        for (const key of keys) {
          const placed = this.document.objects.get(key)
          if (!placed || hidden.has(key)) continue
          const { position, scale } = placed
          const away = Math.hypot(position[0] - point.x, position[2] - point.z) - own * Math.max(1, largest(scale))
          if (away < past) close.push({ object: this.prefabs.shown(placed), path, isNear: away < PART_REACH })
        }
      }
    }
    const slack = 0.12 + reach * 0.004
    const inverse = new THREE.Matrix4()
    const local = new THREE.Ray()
    const at = new THREE.Vector3()
    let best: { key: number; score: number } | null = null
    const isGround = point.y - this.document.heightAt(point.x, point.z) < 0.25 + reach * 0.002
    // While a lot is loading a shape can take seconds. A click is answered with what is known by then.
    const late = new Promise<'late'>((resolve) => setTimeout(resolve, PICK_TIME, 'late'))
    const read = await Promise.all(close.map(({ path }) => shapes.peek(path) ?? Promise.race([shapes.of(path), late])))
    for (const [i, { object, path, isNear }] of close.entries()) {
      const shape = read[i]
      if (!shape) continue
      if (shape === 'late') {
        const score = 5000 + (loader.extentOf(path) ?? 0)
        if (!isGround && isNear && score < (best?.score ?? Infinity)) best = { key: object.key, score }
        continue
      }
      const matrix = matrixOf(object)
      if (Math.abs(matrix.determinant()) < 1e-9) continue
      inverse.copy(matrix).invert()
      at.copy(point).applyMatrix4(inverse)
      if (shape.box.distanceToPoint(at) * largest(object.scale) > slack + 0.2) continue
      const size = shape.box.getSize(new THREE.Vector3()).length() * largest(object.scale)
      let score = 1000 + size
      if (shape.parts.length) {
        const miss = missOf(local.copy(ray).applyMatrix4(inverse), shape.parts, matrix, point)
        // Leaves and fences let the ray through a little, so what is only near still counts, just less.
        score = miss < slack ? miss : isGround ? Infinity : 500 + size
      } else if (isGround) score = Infinity
      if (score < (best?.score ?? Infinity)) best = { key: object.key, score }
    }
    // What was hit itself goes before the zones around it.
    return best && best.score < 500 ? best.key : (zone ?? best?.key ?? null)
  }

  /** The keys in the cells within a distance of a point. */
  private *cellsNear(cells: Map<number, Set<number>>, { x, z }: THREE.Vector3, radius: number) {
    const loader = this.scene.loader!
    const steps = Math.ceil(radius / CELL_STEP)
    if ((steps * 2 + 1) ** 2 > cells.size) return void (yield* cells.values())
    const seen = new Set<number>()
    for (let i = -steps; i <= steps; i++) {
      for (let j = -steps; j <= steps; j++) {
        const cell = loader.cellOf(x + i * CELL_STEP, z + j * CELL_STEP)
        if (seen.has(cell)) continue
        seen.add(cell)
        const keys = cells.get(cell)
        if (keys) yield keys
      }
    }
  }

  /** Everything a ray goes through up to a distance, from near to far. */
  async through(ray: THREE.Ray, hidden: ReadonlySet<number>, reach = 3000) {
    return (await this.hits(ray, hidden, reach)).map((x) => x.key)
  }

  /** The same with how far away each is. Whole monuments are at the end, 100 km farther. */
  async hits(ray: THREE.Ray, hidden: ReadonlySet<number>, reach = 3000) {
    const { loader } = this
    const shapes = this.shapes()
    const found: { key: number; far: number }[] = []
    if (!loader || !shapes) return found
    const { origin, direction } = ray
    const inverse = new THREE.Matrix4()
    const local = new THREE.Ray()
    const at = new THREE.Vector3()
    const close: { placed: MapObject; path: string }[] = []
    for (const [path, cells] of this.cells) {
      const extent = loader.extentOf(path)
      if (extent === null) continue
      const own = Math.max(extent, shapes.reachOf(path) ?? 0)
      for (const keys of cells.values()) {
        for (const key of keys) {
          const placed = this.document.objects.get(key)
          if (!placed || hidden.has(key)) continue
          const { position, scale } = placed
          const [x, y, z] = [position[0] - origin.x, position[1] - origin.y, position[2] - origin.z]
          const along = x * direction.x + y * direction.y + z * direction.z
          const radius = own * Math.max(1, largest(scale)) + 8
          if (along < -radius || along - radius > reach || x * x + y * y + z * z - along * along > radius * radius) continue
          close.push({ placed, path })
        }
      }
    }
    const late = new Promise<null>((resolve) => setTimeout(resolve, PICK_TIME, null))
    const read = await Promise.all(close.map(({ path }) => shapes.peek(path) ?? Promise.race([shapes.of(path), late])))
    for (const [i, { placed }] of close.entries()) {
      const shape = read[i]
      const matrix = matrixOf(this.prefabs.shown(placed))
      if (!shape || Math.abs(matrix.determinant()) < 1e-9) continue
      local.copy(ray).applyMatrix4(inverse.copy(matrix).invert())
      if (!local.intersectBox(shape.box, at)) continue
      // What has no parts is a whole monument, all around the rest.
      const far = shape.parts.length ? missOf(local, shape.parts, matrix, origin) : at.applyMatrix4(matrix).distanceTo(origin) + 1e5
      if (far < (shape.parts.length ? reach : Infinity)) found.push({ key: placed.key, far })
    }
    return found.sort((a, b) => a.far - b.far)
  }

  private pickMark(ray: THREE.Ray, reach: number, hidden: ReadonlySet<number>) {
    const box = new THREE.Box3()
    const at = new THREE.Vector3()
    let best = reach
    let found: number | null = null
    for (const key of this.markKeys) {
      if (hidden.has(key)) continue
      const object = this.document.objects.get(key)
      if (!object) continue
      const half = this.blockOf(object) / 2
      const [x, y, z] = object.position
      box.min.set(x - half, y - half, z - half)
      box.max.set(x + half, y + half * 2.4, z + half)
      const hit = ray.intersectBox(box, at)
      if (hit && hit.distanceTo(ray.origin) < best) {
        best = hit.distanceTo(ray.origin)
        found = key
      }
    }
    return found
  }

  dispose() {
    this.isGone = true
    this.zones?.dispose()
    this.effects?.dispose()
    this.marks?.geometry.dispose()
    ;(this.marks?.material as THREE.Material | undefined)?.dispose()
    this.marks?.dispose()
    this.markers.removeFromParent()
  }
}

/** How far the nearest place the ray goes through the parts is from the point, in metres. */
function missOf(ray: THREE.Ray, parts: { matrix: THREE.Matrix4; mesh: { positions: Float32Array; indices: Uint16Array | Uint32Array; boundsCenter: number[]; boundsExtent: number[] } }[], matrix: THREE.Matrix4, point: THREE.Vector3) {
  let best = Infinity
  const inverse = new THREE.Matrix4()
  const own = new THREE.Ray()
  const box = new THREE.Box3()
  const center = new THREE.Vector3()
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const hit = new THREE.Vector3()
  for (const { matrix: part, mesh } of parts) {
    own.copy(ray).applyMatrix4(inverse.copy(part).invert())
    box.setFromCenterAndSize(center.fromArray(mesh.boundsCenter), a.fromArray(mesh.boundsExtent).multiplyScalar(2)).expandByScalar(0.02)
    if (!own.intersectsBox(box)) continue
    const { positions, indices } = mesh
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, indices[i] * 3)
      b.fromArray(positions, indices[i + 1] * 3)
      c.fromArray(positions, indices[i + 2] * 3)
      if (own.intersectTriangle(a, b, c, false, hit)) best = Math.min(best, hit.applyMatrix4(part).applyMatrix4(matrix).distanceTo(point))
    }
  }
  return best
}
