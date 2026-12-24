import * as THREE from 'three'
import type { Monument } from '../world/map-data'
import { MarkerSprites } from './marker-sprites'
import type { TerrainField } from './terrain-field'
import './marker-layer.css'

/** Markers past this are not drawn at all (m). */
const MAX_DISTANCE = 9000
/** Labels show up to here; farther markers are just pins (unless hovered). */
const LABEL_DISTANCE = 1800
/** Pins closer together than this on screen: only the nearest one shows (px). */
const PIN_SPACING = 22
/** How high above the monument origin the pin sits (m). */
const PIN_HEIGHT = 18
/** Occlusion is re-tested for this many markers per frame (round robin). */
const OCCLUSION_PER_FRAME = 8
/** The pin's side, and how far left of and above its place it starts (px). */
const PIN = 20
const LEFT = 10
const UP = 21
/** The label starts this far right of and below the pin's corner (px). */
const LABEL_X = 25
const LABEL_Y = 1
/** A press that moves farther than this isn't a click (px). */
const CLICK = 5

interface Marker {
  monument: Monument
  /** Its name in the picture of all names. */
  label: number
  /** Pin position, three.js world space. */
  world: THREE.Vector3
  occluded: boolean
  x: number
  y: number
  distance: number
}

interface Placed {
  marker: Marker
  x0: number
  x1: number
  y0: number
  y1: number
  hasLabel: boolean
}

/**
 * Monument markers, drawn onto the finished picture in one go. As page elements that move every frame they cost
 * more than a quarter of it. Pins hide behind terrain, fade with distance, and both pins and labels make room for nearer ones.
 */
export class MarkerLayer {
  private markers: Marker[] = []
  private enabled = true
  private occlusionCursor = 0
  private readonly tmp = new THREE.Vector3()
  private readonly placed: Placed[] = []
  private readonly visible: Marker[] = []
  private hovered: Marker | null = null
  private press: { marker: Marker; x: number; y: number } | null = null
  private readonly sprites: MarkerSprites
  private readonly lastView = new THREE.Matrix4()

  constructor(
    private readonly container: HTMLElement,
    renderer: THREE.WebGLRenderer,
    private readonly onSelect: (monument: Monument) => void
  ) {
    this.sprites = new MarkerSprites(renderer, container)
    // Before what else listens to the canvas: a press on a marker isn't one on the map.
    container.addEventListener('pointerdown', this.onDown, true)
    container.addEventListener('pointermove', this.onMove, true)
    container.addEventListener('pointerup', this.onUp, true)
    container.addEventListener('pointerleave', this.onLeave)
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) this.hover(null)
  }

  setMonuments(monuments: Monument[], field: TerrainField | null) {
    this.clear()
    const names: string[] = []
    for (const monument of monuments) {
      if (!monument.label) {
        continue
      }
      const [x, y, z] = monument.position
      const ground = field ? Math.max(field.heightAt(x, z), field.oceanLevel) : y
      this.markers.push({ monument, label: names.length, world: new THREE.Vector3(x, Math.max(y, ground) + PIN_HEIGHT, -z), occluded: false, x: 0, y: 0, distance: 0 })
      names.push(monument.label)
    }
    this.sprites.setNames(names)
  }

  clear() {
    this.markers = []
    this.placed.length = 0
    this.hover(null)
  }

  private hover(marker: Marker | null) {
    if (marker === this.hovered) return
    this.hovered = marker
    this.container.classList.toggle('on-marker', !!marker)
  }

  /** The nearest marker at a place of the picture. */
  private at(event: PointerEvent) {
    if (!this.enabled || !(event.target instanceof HTMLCanvasElement)) return null
    const { offsetX: x, offsetY: y } = event
    return this.placed.find((p) => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1)?.marker ?? null
  }

  private readonly onDown = (event: PointerEvent) => {
    const marker = event.button === 0 ? this.at(event) : null
    this.press = marker && { marker, x: event.clientX, y: event.clientY }
    if (marker) event.stopPropagation()
  }

  private readonly onMove = (event: PointerEvent) => {
    if (event.buttons === 0) this.hover(this.at(event))
  }

  private readonly onUp = (event: PointerEvent) => {
    const { press } = this
    this.press = null
    if (!press) return
    event.stopPropagation()
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK) this.onSelect(press.marker.monument)
  }

  private readonly onLeave = () => this.hover(null)

  /** Is the straight line from the camera to the pin under the terrain anywhere? */
  private occluded(camera: THREE.Vector3, target: THREE.Vector3, field: TerrainField) {
    const steps = 28
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      const x = camera.x + (target.x - camera.x) * t
      const y = camera.y + (target.y - camera.y) * t
      const z = camera.z + (target.z - camera.z) * t
      // three.js z is Unity -z.
      if (field.heightAt(x, -z) > y + 2) {
        return true
      }
    }
    return false
  }

  private isFree(x0: number, x1: number, y0: number, y1: number) {
    for (const o of this.placed) {
      if (x0 < o.x1 && x1 > o.x0 && y0 < o.y1 && y1 > o.y0) return false
    }
    return true
  }

  /** Call every frame after the picture is finished. */
  update(camera: THREE.PerspectiveCamera, width: number, height: number, field: TerrainField | null) {
    if (!this.enabled || this.markers.length === 0) {
      return
    }
    const cam = camera.position
    // Round-robin occlusion: a few markers per frame is plenty for pins that rarely change.
    if (field) {
      for (let k = 0; k < Math.min(OCCLUSION_PER_FRAME, this.markers.length); k++) {
        const m = this.markers[this.occlusionCursor++ % this.markers.length]
        m.occluded = this.occluded(cam, m.world, field)
      }
    }

    const { visible, placed, hovered, sprites } = this
    visible.length = placed.length = 0
    for (const m of this.markers) {
      m.distance = m.world.distanceTo(cam)
      if (m.distance > MAX_DISTANCE || m.occluded) continue
      // In front of the camera, tested in view space: with the reversed depth buffer the projected z of
      // a point behind the camera can land inside the clip range, mirroring it onto the screen.
      if (this.tmp.copy(m.world).applyMatrix4(camera.matrixWorldInverse).z >= -0.1) continue
      const p = this.tmp.applyMatrix4(camera.projectionMatrix)
      if (Math.abs(p.x) >= 1.1 || Math.abs(p.y) >= 1.1) continue
      m.x = ((p.x + 1) / 2) * width
      m.y = ((1 - p.y) / 2) * height
      visible.push(m)
    }

    // Nearest first: they claim label space; farther labels that would overlap fall back to pins.
    visible.sort((a, b) => a.distance - b.distance)
    for (const m of visible) {
      if (m !== hovered && placed.some((o) => m.x > o.x0 - PIN_SPACING / 2 && m.x < o.x1 + PIN_SPACING / 2 && m.y > o.y0 && m.y < o.y1 + PIN_SPACING)) continue
      const x0 = m.x - LEFT
      const y0 = m.y - UP
      const wide = LABEL_X + sprites.widthOf(m.label)
      const hasLabel = m === hovered || (m.distance < LABEL_DISTANCE && this.isFree(x0, x0 + wide, y0, y0 + PIN))
      placed.push({ marker: m, x0, x1: x0 + (hasLabel ? wide : PIN), y0, y1: y0 + PIN, hasLabel })
    }

    // Letters are sharpest right on the pixels, but would tremble there while they move.
    const isStill = this.lastView.equals(camera.matrixWorld)
    if (!isStill) this.lastView.copy(camera.matrixWorld)
    sprites.begin(width, height, isStill)
    for (let i = placed.length - 1; i >= 0; i--) {
      const { marker, x0, y0, hasLabel } = placed[i]
      const opacity = Math.max(0.45, Math.min(1, 1.25 - marker.distance / MAX_DISTANCE))
      sprites.pin(x0, y0, opacity, marker === hovered)
      if (hasLabel) sprites.name(marker.label, x0 + LABEL_X, y0 + LABEL_Y, opacity)
    }
    sprites.end()
  }

  dispose() {
    this.clear()
    this.container.removeEventListener('pointerdown', this.onDown, true)
    this.container.removeEventListener('pointermove', this.onMove, true)
    this.container.removeEventListener('pointerup', this.onUp, true)
    this.container.removeEventListener('pointerleave', this.onLeave)
    this.sprites.dispose()
  }
}
