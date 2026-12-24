import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import type { Vec3 } from '../format/world-file'

export interface Line {
  points: Vec3[]
  color: string
  width?: number
  isClosed?: boolean
  opacity?: number
}

/** Lines of any width, over everything else. */
export class Lines {
  readonly group = new THREE.Group()
  private readonly meshes: LineSegments2[] = []

  /** Lines of the same width and opacity are drawn together. */
  set(lines: Line[]) {
    this.clear()
    const sets = new Map<string, Line[]>()
    for (const line of lines) {
      if (line.points.length < 2) continue
      const key = `${line.width ?? 2}|${line.opacity ?? 1}`
      const list = sets.get(key)
      if (list) list.push(line)
      else sets.set(key, [line])
    }
    for (const list of sets.values()) {
      const positions: number[] = []
      const colors: number[] = []
      for (const { points, color, isClosed } of list) {
        const { r, g, b } = new THREE.Color(color)
        for (let i = 1; i < points.length + (isClosed ? 1 : 0); i++) {
          positions.push(...points[i - 1], ...points[i % points.length])
          colors.push(r, g, b, r, g, b)
        }
      }
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(positions)
      geometry.setColors(colors)
      // The map is mirrored, which turns what faces the camera away from it.
      const material = new LineMaterial({ side: THREE.DoubleSide, vertexColors: true, linewidth: list[0].width ?? 2, transparent: true, opacity: list[0].opacity ?? 1, depthTest: false, depthWrite: false, toneMapped: false })
      const mesh = new LineSegments2(geometry, material)
      mesh.frustumCulled = false
      mesh.renderOrder = 50
      this.meshes.push(mesh)
      this.group.add(mesh)
    }
  }

  clear() {
    for (const mesh of this.meshes) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.meshes.length = 0
  }
}

/** Of a dot (px). */
const DOT_SIZE = 13

/** Points to take hold of, the same size on screen from any distance. */
export class Dots {
  readonly points: THREE.Points
  private readonly texture: THREE.Texture

  constructor() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')!
    context.arc(32, 32, 28, 0, 7)
    context.fillStyle = '#111'
    context.fill()
    context.beginPath()
    context.arc(32, 32, 20, 0, 7)
    context.fillStyle = '#fff'
    context.fill()
    this.texture = new THREE.CanvasTexture(canvas)
    this.points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: this.texture, size: DOT_SIZE, sizeAttenuation: false, vertexColors: true, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    this.points.frustumCulled = false
    this.points.renderOrder = 51
    // The same size on the page, also while the 3D picture is drawn smaller than the canvas.
    this.points.onBeforeRender = (renderer, _scene, _camera, _geometry, material) => {
      const target = renderer.getRenderTarget()
      ;(material as THREE.PointsMaterial).size = target ? DOT_SIZE * (target.width / renderer.domElement.width) : DOT_SIZE
    }
  }

  set(dots: { at: Vec3; color: string }[]) {
    const { geometry } = this.points
    geometry.dispose()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(dots.flatMap((x) => x.at), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(dots.flatMap((x) => new THREE.Color(x.color).toArray()), 3))
    this.points.visible = dots.length > 0
  }

  dispose() {
    this.points.geometry.dispose()
    ;(this.points.material as THREE.Material).dispose()
    this.texture.dispose()
  }
}
