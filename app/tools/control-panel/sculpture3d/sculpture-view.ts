import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { meshOf, readSculpture } from './sculpture'

const FIELD_OF_VIEW = 30

const MATERIALS: [name: string, material: THREE.MeshStandardMaterialParameters][] = [
  ['ice', { color: 0x9fcfe6, roughness: 0.22 }],
  ['wood', { color: 0xa47d52, roughness: 0.8 }],
  ['', { color: 0x8d877f, roughness: 0.92 }],
]

/** A sculpture in a lit scene, with a camera that has all of it in view. */
class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 2000)
  readonly middle = new THREE.Vector3()
  private readonly environment: THREE.WebGLRenderTarget
  private radius = 1

  constructor(canvas?: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    const generator = new THREE.PMREMGenerator(this.renderer)
    this.environment = generator.fromScene(new RoomEnvironment(), 0.04)
    generator.dispose()
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = 0.45
    const sun = new THREE.DirectionalLight(0xfff1dd, 2.4)
    sun.position.set(-2, 3, 2.5)
    this.scene.add(sun)
  }

  /** Returns what takes it out again. */
  put(file: Uint8Array, shortName: string) {
    const { positions, normals, indices } = meshOf(readSculpture(file))
    if (indices.length === 0) throw new Error('There is nothing left of this sculpture')
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    geometry.computeBoundingSphere()
    this.middle.copy(geometry.boundingSphere!.center)
    this.radius = geometry.boundingSphere!.radius
    const material = new THREE.MeshStandardMaterial(MATERIALS.find(([name]) => shortName.includes(name))![1])
    const mesh = new THREE.Mesh(geometry, material)
    this.scene.add(mesh)
    return () => {
      this.scene.remove(mesh)
      geometry.dispose()
      material.dispose()
    }
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  /** From the front, a little from above and from the side. */
  aim() {
    const half = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2)
    const distance = (this.radius * 1.05) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect)))
    this.camera.position.set(0.55, 0.4, 1).setLength(distance).add(this.middle)
    this.camera.lookAt(this.middle)
    return distance
  }

  draw() {
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** One to look at from all sides. It only draws when something changed. */
export class SculptureView {
  private readonly stage: Stage
  private readonly controls: OrbitControls
  private readonly takeOut: () => void

  constructor(
    private readonly canvas: HTMLCanvasElement,
    file: Uint8Array,
    shortName: string
  ) {
    this.stage = new Stage(canvas)
    try {
      this.takeOut = this.stage.put(file, shortName)
    } catch (error) {
      this.stage.dispose()
      throw error
    }
    this.stage.resize(canvas.clientWidth || 1, canvas.clientHeight || 1, Math.min(devicePixelRatio, 2))
    const distance = this.stage.aim()
    this.controls = new OrbitControls(this.stage.camera, canvas)
    this.controls.target.copy(this.stage.middle)
    this.controls.enablePan = false
    this.controls.minDistance = distance * 0.35
    this.controls.maxDistance = distance * 1.6
    this.controls.addEventListener('change', () => this.stage.draw())
    this.controls.update()
    this.stage.draw()
  }

  resize() {
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return
    this.stage.resize(this.canvas.clientWidth, this.canvas.clientHeight, Math.min(devicePixelRatio, 2))
    this.stage.draw()
  }

  /** For the keyboard. */
  turn(angle: number) {
    const { camera, middle } = this.stage
    camera.position.sub(middle).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).add(middle)
    this.controls.update()
  }

  dispose() {
    this.controls.dispose()
    this.takeOut()
    this.stage.dispose()
  }
}

let small: Stage | undefined
let closing: ReturnType<typeof setTimeout> | undefined

/** A small picture of one. They share a renderer, because browsers only allow a few. */
export function pictureOf(file: Uint8Array, shortName: string) {
  clearTimeout(closing)
  closing = setTimeout(() => {
    small?.dispose()
    small = undefined
  }, 10_000)
  if (!small) {
    small = new Stage()
    small.resize(400, 300, 1)
  }
  const takeOut = small.put(file, shortName)
  small.aim()
  small.draw()
  const picture = small.renderer.domElement.toDataURL()
  takeOut()
  return picture
}
