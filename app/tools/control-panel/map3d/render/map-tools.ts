import * as THREE from 'three'
import type { Vec3 } from '../world/map-data'
import { gridOf } from '../world/places'
import { Doors, isDoorPath, type PlacedDoor } from './doors'
import { GroundLines } from './ground-lines'
import type { FlySettings } from './fly-motion'
import type { MapScene } from './map-scene'
import { Navigation } from './navigation'
import { PlacedPrefabs } from './placed-prefabs'
import type { PropLoader } from './prop-loader'
import { Shapes } from './shapes'
import { ZoneLayer } from './zone-layer'

/** What a prefab turned out to have is looked at this often (ms). */
const ZONE_TIME = 2000
/** They are worked out this long a frame (ms). */
const ZONE_WORK = 1.5
/** The place under the pointer is told this often (ms). */
const SPOT_TIME = 80
/** Up to this far above the ground, walking begins where the camera is (m). From higher up that would be a long fall. */
const LOW = 12

export interface Spot {
  position: Vec3
  /** Degrees. */
  slope: number
}

export interface ToolSettings {
  grid: boolean
  contours: boolean
  zones: boolean
  /** How far away volumes are drawn (m). */
  zoneRange: number
}

/** What there is to do in the 3D map of a server, besides looking at it. The map editor has the same tools, on a map that changes. */
export class MapTools {
  readonly navigation: Navigation
  private readonly lines = new GroundLines()
  private settings: ToolSettings = { grid: false, contours: false, zones: false, zoneRange: 600 }
  private size = 0
  /** Everything below belongs to this one. */
  private loader: PropLoader | null = null
  private placed: PlacedPrefabs | null = null
  private shapes: Shapes | null = null
  private doors: Doors | null = null
  private zones: ZoneLayer | null = null
  private isZonesDirty = false
  /** They are worked out a little every frame. */
  private zoning: Generator<void, void> | null = null
  private zonesChecked = 0
  private readonly pointer = new THREE.Vector2()
  private isOver = false
  private spotTime = 0
  private readonly looking = new THREE.Vector3()

  constructor(
    private readonly scene: MapScene,
    private readonly events: {
      onTurn: (heading: number, pitch: number) => void
      /** What E would do. */
      onAim: (text: string) => void
      /** The place under the pointer, or where someone walks. */
      onSpot: (spot: Spot | null) => void
    }
  ) {
    scene.terrainOverlay = this.lines
    scene.onFrame = this.update
    this.navigation = new Navigation(scene, { isViewer: true })
    const canvas = scene.renderer.domElement
    canvas.addEventListener('pointermove', this.onMove)
    canvas.addEventListener('pointerleave', this.onLeave)
  }

  /** Call for each new world. */
  setSize(size: number) {
    this.size = size
    this.drawLines()
  }

  setSettings(settings: ToolSettings) {
    this.settings = settings
    this.drawLines()
    this.zones?.setRange(settings.zoneRange)
  }

  setFlySettings(settings: FlySettings) {
    this.navigation.setFlySettings(settings)
  }

  /** Where the camera or who walks is (Unity space), and which way they look: clockwise from north. */
  get whereabouts() {
    const { camera } = this.scene
    camera.getWorldDirection(this.looking)
    return { x: camera.position.x, z: -camera.position.z, heading: Math.atan2(this.looking.x, -this.looking.z) }
  }

  private drawLines() {
    this.lines.draw(this.size, this.settings.grid && this.size ? gridOf(this.size).square : 0, this.settings.contours)
  }

  walk(isOn: boolean) {
    this.navigation.walk(isOn, !isOn || this.navigation.height < LOW)
  }

  /** Opens or closes the door in front. */
  useDoor() {
    this.doors?.use()
  }

  private readonly onMove = (event: PointerEvent) => {
    const { left, top, width, height } = this.scene.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2)
    this.isOver = event.pointerType !== 'touch'
  }

  private readonly onLeave = () => (this.isOver = false)

  private readonly update = (seconds: number) => {
    const { scene } = this
    if (scene.loader !== this.loader) this.changeLoader()
    const added = this.placed?.update() ?? []
    if (added.length) this.isZonesDirty = true
    this.updateDoors(seconds, added)
    this.updateZones()
    scene.camera.getWorldDirection(this.looking)
    this.events.onTurn(Math.atan2(this.looking.x, -this.looking.z), Math.asin(THREE.MathUtils.clamp(-this.looking.y, -1, 1)))
    const now = performance.now()
    if (now - this.spotTime < SPOT_TIME) return
    this.spotTime = now
    this.events.onSpot(this.spot())
  }

  /** The game's files were opened or closed, or there is another map. */
  private changeLoader() {
    this.clear()
    const { loader, client } = this.scene
    this.loader = loader
    if (!loader || !client) return
    this.placed = new PlacedPrefabs(this.scene, loader)
    this.shapes = new Shapes(client, () => this.scene.loader)
  }

  private clear() {
    this.doors?.dispose()
    this.zones?.dispose()
    this.zoning = null
    this.shapes?.dispose()
    this.doors = this.zones = this.shapes = this.placed = null
  }

  private doorsOf(placed: PlacedPrefabs, keys: Iterable<number>) {
    const doors: PlacedDoor[] = []
    for (const key of keys) {
      const path = placed.pathOf(key)
      if (isDoorPath(path)) doors.push({ key, path, position: placed.positionOf(key), matrix: () => placed.matrixOf(key) })
    }
    return doors
  }

  private updateDoors(seconds: number, added: number[]) {
    const { scene, placed, shapes } = this
    if (!scene.walking || !placed || !shapes || !scene.client) {
      this.doors?.dispose()
      this.doors = null
      return
    }
    if (!this.doors) {
      const keys = [...placed.paths].filter(isDoorPath).flatMap((path) => placed.keysOf(path))
      this.doors = new Doors(this.doorsOf(placed, keys), scene, scene.client, (lifted) => placed.lift(lifted), shapes, this.events.onAim)
    } else if (added.length) this.doors.add(this.doorsOf(placed, added))
    this.doors.update(seconds)
  }

  private updateZones() {
    const { scene, placed, loader } = this
    // On foot the map looks the way it does in the game.
    const isShown = this.settings.zones && !scene.walking
    if (this.zones) this.zones.group.visible = isShown
    if (!isShown || !placed || !loader || !scene.client) return
    if (!this.zones) {
      this.zones = new ZoneLayer(scene.client, () => (this.isZonesDirty = true))
      this.zones.setRange(this.settings.zoneRange)
      scene.root.add(this.zones.group)
      this.zonesChecked = 0
    }
    const { zones } = this
    const now = performance.now()
    while (this.zoning && performance.now() - now < ZONE_WORK) {
      if (this.zoning.next().done) this.zoning = null
    }
    if (this.zoning || now - this.zonesChecked < ZONE_TIME) return
    this.zonesChecked = now
    for (const path of placed.paths) {
      if (loader.isUnseen(path)) void zones.read(path)
      else if (loader.isSeen(path)) void zones.read(path, true)
    }
    if (!this.isZonesDirty) return
    this.isZonesDirty = false
    this.zoning = zones.set([...placed.paths].flatMap((path) => (zones.has(path) ? placed.keysOf(path).map((key) => ({ key, path, matrix: placed.matrixOf(key) })) : [])))
  }

  private spot(): Spot | null {
    const { field, walking, camera } = this.scene
    if (!field) return null
    const at = walking ? camera.position : this.isOver && !this.navigation.isFlying ? this.scene.pickTerrain(this.pointer) : null
    if (!at) return null
    const [x, z] = [at.x, -at.z]
    const [left, , bottom] = field.position
    if (x < left || z < bottom || x > left + field.size[0] || z > bottom + field.size[2]) return null
    const step = field.size[0] / field.heightRes
    const rise = Math.hypot(field.heightAt(x + step, z) - field.heightAt(x - step, z), field.heightAt(x, z + step) - field.heightAt(x, z - step)) / (2 * step)
    return { position: [x, walking ? at.y : field.heightAt(x, z), z], slope: Math.atan(rise) * THREE.MathUtils.RAD2DEG }
  }

  dispose() {
    this.clear()
    this.navigation.dispose()
    this.scene.onFrame = null
    const canvas = this.scene.renderer.domElement
    canvas.removeEventListener('pointermove', this.onMove)
    canvas.removeEventListener('pointerleave', this.onLeave)
  }
}
