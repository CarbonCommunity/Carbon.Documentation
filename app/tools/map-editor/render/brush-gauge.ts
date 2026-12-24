import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

const lineOf = (positions: number[], width: number, opacity: number, isOver: boolean) => {
  const geometry = new LineSegmentsGeometry()
  geometry.setPositions(positions)
  // The map is mirrored, which turns what faces the camera away from it.
  const mesh = new LineSegments2(geometry, new LineMaterial({ side: THREE.DoubleSide, linewidth: width, transparent: true, opacity, depthTest: !isOver, depthWrite: false, toneMapped: false }))
  mesh.frustumCulled = false
  mesh.renderOrder = 52
  mesh.visible = false
  return mesh
}

/** Says what a brush does: a few words next to the pointer, how far the ground went up or down, and the height it goes to. */
export class BrushGauge {
  readonly group = new THREE.Group()
  private readonly label = document.createElement('div')
  private readonly shaft = lineOf([0, 0, 0, 0, 1, 0], 3, 0.95, true)
  private readonly level: LineSegments2
  private text = ''

  constructor(container: HTMLElement) {
    const circle: number[] = []
    for (let i = 0; i < 96; i++) for (const k of [i, i + 1]) circle.push(Math.cos((k / 96) * Math.PI * 2), 0, Math.sin((k / 96) * Math.PI * 2))
    this.level = lineOf(circle, 2, 0.9, false)
    this.group.add(this.shaft, this.level)
    this.label.setAttribute('aria-hidden', 'true')
    this.label.style.cssText = 'position:absolute;top:0;left:0;z-index:2;padding:2px 7px;border-radius:2px;background:rgb(20 21 17 / 0.82);color:#fff;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;will-change:transform'
    this.label.hidden = true
    container.append(this.label)
  }

  /** At a place on the canvas in CSS pixels. Nothing to say takes it away. */
  say(text: string, x = 0, y = 0) {
    if (text !== this.text) {
      this.text = text
      this.label.textContent = text
      this.label.hidden = !text
    }
    if (text) this.label.style.transform = `translate(${Math.round(x + 20)}px, ${Math.round(y + 16)}px)`
  }

  /** From one height to another. */
  showShaft(x = 0, z = 0, from = 0, to = 0, color = '#ffffff') {
    this.shaft.visible = Math.abs(to - from) > 0.3
    if (!this.shaft.visible) return
    this.shaft.position.set(x, from, z)
    this.shaft.scale.set(1, to - from, 1)
    this.shaft.material.color.set(color)
  }

  /** A circle at the height the ground goes to. No radius takes it away. */
  showLevel(x = 0, z = 0, height = 0, radius = 0, color = '#ffffff') {
    this.level.visible = radius > 0
    if (!radius) return
    this.level.position.set(x, height, z)
    this.level.scale.set(radius, 1, radius)
    this.level.material.color.set(color)
  }

  hide() {
    this.say('')
    this.showShaft()
    this.showLevel()
  }

  dispose() {
    this.label.remove()
    this.group.removeFromParent()
    for (const mesh of [this.shaft, this.level]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}
