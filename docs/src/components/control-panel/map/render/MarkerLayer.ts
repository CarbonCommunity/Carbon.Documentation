import * as THREE from 'three'
import type { Monument } from '../data/MapData'
import type { TerrainField } from './TerrainField'

/** Markers past this are not drawn at all (m). */
const MAX_DISTANCE = 9000
/** Labels show up to here; farther markers are just pins (unless hovered). */
const LABEL_DISTANCE = 3200
/** How high above the monument origin the pin sits (m). */
const PIN_HEIGHT = 18
/** Occlusion is re-tested for this many markers per frame (round robin). */
const OCCLUSION_PER_FRAME = 8

const PIN_SVG =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>'

const STYLE_ID = 'map-marker-style'
const STYLE = `
.map-markers { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.map-marker {
  position: absolute; left: 0; top: 0; margin: -19px 0 0 -10px;
  display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none;
  pointer-events: auto; cursor: pointer; will-change: transform; white-space: nowrap;
}
.map-marker-pin {
  display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
  background: rgb(14 116 188); color: white; border: 2px solid rgb(255 255 255 / 0.9);
  box-shadow: 0 2px 6px rgb(0 0 0 / 0.45); transition: transform 0.12s;
}
.map-marker-label {
  border-radius: 0.35rem; background: rgb(10 12 16 / 0.68); padding: 0.1rem 0.4rem;
  font-size: 11px; font-weight: 600; color: rgb(255 255 255 / 0.94); text-shadow: 0 1px 2px rgb(0 0 0 / 0.6);
}
.map-marker:hover .map-marker-pin { transform: scale(1.15); background: rgb(30 140 220); }
.map-marker:hover .map-marker-label { background: rgb(30 110 170 / 0.85); }
`

function injectStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) {
    return
  }
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = STYLE
  document.head.appendChild(style)
}

interface Marker {
  monument: Monument
  root: HTMLButtonElement
  label: HTMLSpanElement
  /** Pin position, three.js world space. */
  world: THREE.Vector3
  occluded: boolean
  shown: boolean
  labelShown: boolean
  x: number
  y: number
  opacity: number
  width: number
}

/**
 * Monument markers as persistent DOM elements positioned straight from the render loop (transforms
 * only, nothing re-created), so they track the camera every frame. Pins hide behind terrain, fade
 * with distance, and labels make room for nearer ones.
 */
export class MarkerLayer {
  readonly element = document.createElement('div')
  private markers: Marker[] = []
  private enabled = true
  private occlusionCursor = 0
  private readonly tmp = new THREE.Vector3()
  private readonly placed: { x0: number; x1: number; y0: number; y1: number }[] = []
  private hovered: Marker | null = null

  constructor(
    container: HTMLElement,
    private readonly onSelect: (monument: Monument) => void
  ) {
    injectStyle()
    this.element.className = 'map-markers'
    container.appendChild(this.element)
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    this.element.style.display = enabled ? '' : 'none'
  }

  setMonuments(monuments: Monument[], field: TerrainField | null) {
    this.clear()
    for (const monument of monuments) {
      if (!monument.label) {
        continue
      }
      const [x, y, z] = monument.position
      const ground = field ? Math.max(field.heightAt(x, z), field.oceanLevel) : y
      const root = document.createElement('button')
      root.type = 'button'
      root.className = 'map-marker'
      root.style.display = 'none'
      root.innerHTML = `<span class="map-marker-pin">${PIN_SVG}</span>`
      const label = document.createElement('span')
      label.className = 'map-marker-label'
      label.textContent = monument.label
      root.appendChild(label)
      const marker: Marker = {
        monument,
        root,
        label,
        world: new THREE.Vector3(x, Math.max(y, ground) + PIN_HEIGHT, -z),
        occluded: false,
        shown: false,
        labelShown: true,
        x: 0,
        y: 0,
        opacity: -1,
        width: 0,
      }
      root.addEventListener('click', (e) => {
        e.stopPropagation()
        this.onSelect(monument)
      })
      root.addEventListener('pointerenter', () => (this.hovered = marker))
      root.addEventListener('pointerleave', () => this.hovered === marker && (this.hovered = null))
      // Don't let clicks on markers start a camera drag.
      root.addEventListener('pointerdown', (e) => e.stopPropagation())
      this.element.appendChild(root)
      this.markers.push(marker)
    }
  }

  clear() {
    for (const m of this.markers) {
      m.root.remove()
    }
    this.markers = []
    this.hovered = null
  }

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

  /** Call every frame after the camera moved. */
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

    const visible: { m: Marker; d: number }[] = []
    for (const m of this.markers) {
      const d = m.world.distanceTo(cam)
      // In front of the camera, tested in view space: with the reversed depth buffer the projected z of
      // a point behind the camera can land inside the clip range, mirroring it onto the screen.
      const ahead = this.tmp.copy(m.world).applyMatrix4(camera.matrixWorldInverse).z < -0.1
      const p = this.tmp.copy(m.world).project(camera)
      const onScreen = ahead && d <= MAX_DISTANCE && !m.occluded && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1
      if (!onScreen) {
        if (m.shown) {
          m.root.style.display = 'none'
          m.shown = false
        }
        continue
      }
      m.x = ((p.x + 1) / 2) * width
      m.y = ((1 - p.y) / 2) * height
      visible.push({ m, d })
    }

    // Nearest first: they claim label space; farther labels that would overlap fall back to pins.
    visible.sort((a, b) => a.d - b.d)
    this.placed.length = 0
    for (const { m, d } of visible) {
      if (!m.shown) {
        m.root.style.display = ''
        m.shown = true
        m.width = 0
      }
      let wantLabel = d < LABEL_DISTANCE || m === this.hovered
      if (wantLabel) {
        if (m.width === 0) {
          m.width = m.label.offsetWidth + 22
        }
        const box = { x0: m.x - 10, x1: m.x - 10 + m.width, y0: m.y - 19, y1: m.y + 1 }
        if (m !== this.hovered && this.placed.some((o) => box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0)) {
          wantLabel = false
        } else {
          this.placed.push(box)
        }
      }
      if (wantLabel !== m.labelShown) {
        m.label.style.display = wantLabel ? '' : 'none'
        m.labelShown = wantLabel
      }
      const opacity = Math.round(Math.max(0.45, Math.min(1, 1.25 - d / MAX_DISTANCE)) * 20) / 20
      if (opacity !== m.opacity) {
        m.root.style.opacity = String(opacity)
        m.opacity = opacity
      }
      m.root.style.transform = `translate3d(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px, 0)`
      m.root.style.zIndex = String(Math.max(1, 10000 - Math.round(d)))
    }
  }

  dispose() {
    this.clear()
    this.element.remove()
  }
}
