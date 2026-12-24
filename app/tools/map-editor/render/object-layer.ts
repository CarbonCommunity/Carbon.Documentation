import * as THREE from 'three'
import type { AssetClient } from '../../rust-files/client'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { Placement } from '../../control-panel/map3d/render/prop-renderer'
import type { PrefabSet } from '../../control-panel/map3d/world/map-data'
import type { MapDocument } from '../model/document'
import type { MapObject } from '../model/objects'
import { matrixOf, quaternionOf } from '../model/transform'
import type { Prefabs } from '../model/prefabs'
import type { Shapes } from '../../control-panel/map3d/render/shapes'
import { ZoneLayer } from '../../control-panel/map3d/render/zone-layer'

const MARKER_COLORS: Record<string, string> = { Monument: '#ff5b38', Decor: '#8fae6a', Dungeon: '#8b7fd0', Road: '#a09a92', River: '#4aa3d8', Powerline: '#d8c14a' }
const markerColor = (category: string) => new THREE.Color(MARKER_COLORS[category.split(' ')[0]] ?? '#d9d3ca')

const PICK_TIME = 250

/** Everything placed on the map, drawn from the game's files, or as plain blocks without them. */
export class ObjectLayer {
  /** Blocks for what can't be drawn any other way. */
  readonly markers = new THREE.Group()
  /** Once the game's files are open. */
  zones: ZoneLayer | null = null
  private showsZones = true
  private zoneRange = Infinity
  private marks: THREE.InstancedMesh | null = null
  private markKeys: number[] = []
  /** The keys of a prefab's objects by stream cell. */
  private readonly cells = new Map<string, Map<number, Set<number>>>()
  /** Where each object is drawn now. */
  private readonly homes = new Map<number, { path: string; cell: number }>()
  private readonly dirty = new Map<string, Set<number>>()
  /** Drawn by whoever moves them for now. */
  private lifted = new Set<number>()
  private isStreaming = false
  private isMarksDirty = true
  private checked = 0

  constructor(
    private readonly document: MapDocument,
    private readonly scene: MapScene,
    private readonly prefabs: Prefabs,
    private readonly shapes: () => Shapes | null
  ) {
    this.markers.name = 'Markers'
    scene.root.add(this.markers)
  }

  /** For what can't be seen in the game. */
  useZones(client: AssetClient) {
    this.zones?.dispose()
    this.zones = new ZoneLayer(client, () => (this.isMarksDirty = true))
    this.zones.group.visible = this.showsZones
    this.zones.setRange(this.zoneRange)
    this.scene.root.add(this.zones.group)
  }

  setZonesShown(isShown: boolean, range: number) {
    this.showsZones = isShown
    this.zoneRange = range
    this.zones?.setRange(range)
    if (this.zones) this.zones.group.visible = isShown
  }

  private get loader() {
    return this.isStreaming ? this.scene.loader : null
  }

  /** The placed prefabs the way the scene wants them to begin with. */
  start(): PrefabSet {
    const objects = [...this.document.objects.values()].filter((x) => this.prefabs.pathOf(x.prefab))
    const paths: string[] = []
    const known = new Map<string, number>()
    const set: PrefabSet = { paths, count: objects.length, pathIndex: new Int32Array(objects.length), positions: new Float32Array(objects.length * 3), rotations: new Float32Array(objects.length * 4), scales: new Float32Array(objects.length * 3), categories: null }
    const quaternion = new THREE.Quaternion()
    const loader = this.scene.loader!
    objects.forEach((object, i) => {
      const path = this.prefabs.pathOf(object.prefab)!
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

  private put(object: MapObject, path: string, cell: number) {
    this.homes.set(object.key, { path, cell })
    let cells = this.cells.get(path)
    if (!cells) this.cells.set(path, (cells = new Map()))
    const keys = cells.get(cell)
    if (keys) keys.add(object.key)
    else cells.set(cell, new Set([object.key]))
  }

  private spoil(path: string, cell: number) {
    const cells = this.dirty.get(path)
    if (cells) cells.add(cell)
    else this.dirty.set(path, new Set([cell]))
  }

  change(items: { key: number; after: unknown }[]) {
    this.isMarksDirty = true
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
    const path = object && !this.lifted.has(key) && this.prefabs.pathOf(object.prefab)
    if (!path) return
    const cell = loader.cellOf(object.position[0], object.position[2])
    this.put(object, path, cell)
    this.spoil(path, cell)
  }

  /** Takes objects out of the picture while something else draws them. Lifting nothing puts them back. */
  lift(keys: Iterable<number>) {
    const before = this.lifted
    this.lifted = new Set(keys)
    this.isMarksDirty = true
    if (!this.scene.loader) return Promise.resolve()
    for (const key of new Set([...before, ...this.lifted])) this.place(key)
    return this.flush()
  }

  private flush() {
    const { loader } = this
    if (!loader || !this.dirty.size) return Promise.resolve()
    const tasks: Promise<void>[] = []
    for (const [path, cells] of this.dirty) {
      const all = new Map<number, Placement[]>()
      for (const cell of cells) {
        const keys = [...(this.cells.get(path)?.get(cell) ?? [])]
        all.set(cell, keys.map((key) => {
          const object = this.document.objects.get(key)!
          return { matrix: matrixOf(this.prefabs.shown(object)).toArray(new Float32Array(16)), biome: this.scene.field!.dominantBiome(object.position[0], object.position[2]) }
        }))
      }
      tasks.push(loader.setPlacements(path, all))
    }
    this.dirty.clear()
    return Promise.all(tasks).then(() => {})
  }

  update() {
    void this.flush()
    // Which prefabs draw nothing only turns out as they are read.
    if (this.isStreaming && performance.now() - this.checked > 2000) {
      this.checked = performance.now()
      const { loader } = this.scene
      if (loader && this.zones) for (const path of this.cells.keys()) {
        if (loader.isUnseen(path)) void this.zones.read(path)
        else if (loader.isSeen(path)) void this.zones.read(path, true)
      }
      const { missing } = loader ?? { missing: 0 }
      if (missing !== this.missing) {
        this.missing = missing
        this.isMarksDirty = true
      }
    }
    if (this.isMarksDirty) this.drawMarks()
  }

  private missing = 0

  private needsMark(object: MapObject) {
    if (this.lifted.has(object.key)) return false
    if (!this.isStreaming) return true
    const path = this.prefabs.pathOf(object.prefab)
    if (path && this.zones?.has(path)) return false
    return !path || !!this.scene.loader?.isEmpty(path)
  }

  private drawMarks() {
    this.isMarksDirty = false
    const objects = [...this.document.objects.values()].filter((x) => this.needsMark(x))
    if (!this.marks || this.marks.instanceMatrix.count < objects.length) {
      this.marks?.removeFromParent()
      this.marks?.dispose()
      const geometry = this.marks?.geometry ?? new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
      const material = (this.marks?.material as THREE.Material) ?? new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.05 })
      this.marks = new THREE.InstancedMesh(geometry, material, Math.max(256, Math.ceil(objects.length * 1.5)))
      this.marks.frustumCulled = false
      this.markers.add(this.marks)
    }
    const matrix = new THREE.Matrix4()
    const size = new THREE.Matrix4()
    objects.forEach((object, i) => {
      const width = object.category === 'Monument' ? 8 : this.isStreaming ? 0.8 : 2.2
      matrixOf({ ...object, scale: [1, 1, 1] }, matrix).multiply(size.makeScale(width, width * 1.2, width))
      this.marks!.setMatrixAt(i, matrix)
      this.marks!.setColorAt(i, markerColor(object.category))
    })
    this.marks.count = objects.length
    this.marks.instanceMatrix.needsUpdate = true
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true
    this.markKeys = objects.map((x) => x.key)
    this.zones?.set([...this.document.objects.values()].flatMap((object) => {
      const path = this.lifted.has(object.key) ? undefined : this.prefabs.pathOf(object.prefab)
      return path && this.zones!.has(path) ? [{ key: object.key, path, matrix: matrixOf(this.prefabs.shown(object)) }] : []
    }))
    this.scene.props.version++
  }

  // ---------- Picking ----------

  /** The object under the pointer. The ray and the point are in the map's space, `point` is where the ray ends. */
  async pick(ray: THREE.Ray, point: THREE.Vector3 | null, hidden: ReadonlySet<number>): Promise<number | null> {
    const reach = point ? ray.origin.distanceTo(point) : 1e9
    const mark = this.pickMark(ray, reach + 1, hidden)
    if (mark !== null) return mark
    const zone = this.zones?.pick(ray, reach, hidden) ?? null
    const { loader } = this
    const shapes = this.shapes()
    if (!loader || !shapes || !point) return zone
    const close: { object: MapObject; path: string }[] = []
    for (const placed of this.document.objects.values()) {
      if (hidden.has(placed.key)) continue
      const object = this.prefabs.shown(placed)
      const dx = object.position[0] - point.x
      const dz = object.position[2] - point.z
      const far = dx * dx + dz * dz
      if (far > 640000) continue
      const path = this.prefabs.pathOf(object.prefab)
      if (!path) continue
      const extent = loader.extentOf(path)
      // Not `!extent`: things of a single part have an extent of 0.
      if (extent === null) continue
      const radius = extent * Math.max(...object.scale.map(Math.abs)) + 12
      if (far < radius * radius) close.push({ object, path })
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
    for (const [i, { object, path }] of close.entries()) {
      const shape = read[i]
      if (!shape) continue
      if (shape === 'late') {
        const score = 5000 + (loader.extentOf(path) ?? 0)
        if (!isGround && score < (best?.score ?? Infinity)) best = { key: object.key, score }
        continue
      }
      const matrix = matrixOf(object)
      if (Math.abs(matrix.determinant()) < 1e-9) continue
      inverse.copy(matrix).invert()
      at.copy(point).applyMatrix4(inverse)
      if (shape.box.distanceToPoint(at) * Math.max(...object.scale.map(Math.abs)) > slack + 0.2) continue
      const size = shape.box.getSize(new THREE.Vector3()).length() * Math.max(...object.scale.map(Math.abs))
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

  private pickMark(ray: THREE.Ray, reach: number, hidden: ReadonlySet<number>) {
    const box = new THREE.Box3()
    const at = new THREE.Vector3()
    let best = reach
    let found: number | null = null
    for (const key of this.markKeys) {
      if (hidden.has(key)) continue
      const object = this.document.objects.get(key)
      if (!object) continue
      const half = (object.category === 'Monument' ? 8 : this.isStreaming ? 0.8 : 2.2) / 2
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
    this.zones?.dispose()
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
