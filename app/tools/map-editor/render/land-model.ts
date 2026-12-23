import * as THREE from 'three'
import { gridOf } from '../../control-panel/map3d/world/places'
import type { LandPicture } from '../terrain/land-picture'

const FLOOR = -62
/** Milliseconds the land takes to turn into other land. */
const CHANGE = 420
const EDGE = 100
/** How much higher than wide things are drawn. */
const TALL = 1.7

const landVertex = /* glsl */ `
uniform sampler2D before; uniform sampler2D after; uniform float part; uniform float tall;
varying vec2 at; varying float height;
void main() {
  at = uv;
  height = mix(texture2D(before, uv).r, texture2D(after, uv).r, part);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, max(height, ${FLOOR}.0) * tall, position.z, 1.0);
}`
const landFragment = /* glsl */ `
uniform sampler2D colorBefore; uniform sampler2D colorAfter; uniform float part;
varying vec2 at; varying float height;
void main() {
  vec3 color = mix(texture2D(colorBefore, at).rgb, texture2D(colorAfter, at).rgb, part);
  float deep = clamp(-height / 46.0, 0.0, 1.0);
  color = mix(color, vec3(0.03, 0.15, 0.22), deep * 0.9);
  gl_FragColor = vec4(color, 1.0);
}`
const seaFragment = /* glsl */ `
uniform sampler2D before; uniform sampler2D after; uniform float part; uniform float time; uniform vec2 squares;
varying vec2 at;
void main() {
  float deep = max(0.0, -mix(texture2D(before, at).r, texture2D(after, at).r, part));
  // Waves run up the beach and fade out where it gets deep.
  float wave = smoothstep(0.72, 1.0, sin(deep * 0.55 + time * 1.3 + sin(at.x * 60.0) * 0.5 + sin(at.y * 47.0) * 0.5));
  float foam = max(smoothstep(2.6, 0.2, deep), wave * smoothstep(20.0, 3.0, deep) * 0.5);
  vec3 color = mix(vec3(0.13, 0.42, 0.47), vec3(0.05, 0.23, 0.33), smoothstep(0.0, 34.0, deep));
  // Before there is any land: long swell, and the squares the map will have.
  vec2 far = at * 46.0;
  float swell = sin(far.x + time * 0.5 + sin(far.y * 0.7 + time * 0.3) * 1.6) * sin(far.y * 1.3 - time * 0.4 + sin(far.x * 0.6 - time * 0.2) * 1.4);
  color += vec3(0.05, 0.13, 0.15) * (smoothstep(0.1, 1.0, swell) + smoothstep(0.86, 1.0, swell)) * squares.y;
  vec2 cell = vec2(at.x, 1.0 - at.y) * squares.x;
  vec2 line = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
  float grid = (1.0 - min(1.0, min(line.x, line.y))) * squares.y;
  gl_FragColor = vec4(mix(color, vec3(0.86, 0.94, 0.94), max(foam * 0.75, grid * 0.34)), mix(0.42, 0.78, smoothstep(0.0, 26.0, deep)) + foam * 0.3 + grid * 0.2);
}`

const depths = (picture: LandPicture) => {
  const texture = new THREE.DataTexture(picture.heights, picture.res, picture.res, THREE.RedFormat, THREE.FloatType)
  texture.needsUpdate = true
  return texture
}
const colors = (picture: LandPicture) => {
  const texture = new THREE.DataTexture(picture.colors, picture.res - 1, picture.res - 1)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Something put on the model while a world is being made. */
export interface Pin {
  x: number
  z: number
  isBig: boolean
}

/** A small model of a map that turns, and flows into the next one when its settings change. */
export class LandModel {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 2000)
  private readonly root = new THREE.Group()
  private readonly uniforms = { before: { value: null as THREE.Texture | null }, after: { value: null as THREE.Texture | null }, colorBefore: { value: null as THREE.Texture | null }, colorAfter: { value: null as THREE.Texture | null }, part: { value: 1 }, tall: { value: 1 }, time: { value: 0 }, squares: { value: new THREE.Vector2() } }
  private readonly made: { dispose(): void }[] = []
  private readonly extras = new THREE.Group()
  private picture: LandPicture | null = null
  private size = 3000
  private shownSize = 3000
  private started = 0
  private turn = 0.6
  private tilt = 0.62
  private speed = 0
  private isHeld = false
  private frame = 0
  private last = 0
  private isStill: boolean
  /** Draws the squares of the map on the sea, for when nobody knows the land yet. */
  hasGrid = false
  private readonly observer: ResizeObserver

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    this.isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.scene.add(this.root)
    this.observer = new ResizeObserver(() => this.fit())
    this.observer.observe(canvas.parentElement!)
    canvas.addEventListener('pointerdown', this.grab)
    canvas.addEventListener('pointermove', this.drag)
    canvas.addEventListener('pointerup', this.letGo)
    canvas.addEventListener('pointercancel', this.letGo)
    this.fit()
    this.frame = requestAnimationFrame(this.draw)
  }

  show(picture: LandPicture, size: number) {
    const { uniforms } = this
    const next = depths(picture)
    const color = colors(picture)
    if (!this.picture) {
      this.build(picture.res)
      uniforms.before.value = next
      uniforms.colorBefore.value = color
      this.shownSize = size
      this.started = performance.now() - CHANGE
    } else {
      // Settings may change again before the last change is through. It goes on from what is on screen then.
      const part = uniforms.part.value
      if (part < 1) {
        const old = uniforms.before.value as THREE.DataTexture
        const now = uniforms.after.value as THREE.DataTexture
        const [a, b] = [old.image.data as unknown as Float32Array, now.image.data as unknown as Float32Array]
        const mixed = a.map((v, i) => v + (b[i] - v) * part)
        if (old !== now) old.dispose()
        now.dispose()
        uniforms.before.value = depths({ ...picture, heights: mixed })
      } else {
        if (uniforms.before.value !== uniforms.after.value) uniforms.before.value?.dispose()
        uniforms.before.value = uniforms.after.value
      }
      if (uniforms.colorBefore.value !== uniforms.colorAfter.value) uniforms.colorBefore.value?.dispose()
      uniforms.colorBefore.value = uniforms.colorAfter.value
      this.started = performance.now()
    }
    uniforms.after.value = next
    uniforms.colorAfter.value = color
    this.picture = picture
    this.size = size
  }

  /** Roads and places, as they come into being. */
  mark(lines: Float32Array[], pins: Pin[]) {
    for (const child of [...this.extras.children] as THREE.LineSegments[]) {
      child.removeFromParent()
      child.geometry.dispose()
      ;(child.material as THREE.Material).dispose()
    }
    const scale = EDGE / this.size
    const up = (x: number, z: number) => (Math.max(0, this.heightAt(x, z)) * scale + 0.15) * TALL
    const road: number[] = []
    for (const line of lines) {
      for (let i = 3; i < line.length; i += 3) for (const k of [i - 3, i]) road.push(line[k] * scale, up(line[k], line[k + 2]) + 0.1, -line[k + 2] * scale)
    }
    const stems: number[] = []
    const heads: number[] = []
    for (const { x, z, isBig } of pins) {
      const y = up(x, z)
      const top = y + (isBig ? 6.5 : 3)
      stems.push(x * scale, y, -z * scale, x * scale, top, -z * scale)
      heads.push(x * scale, top, -z * scale)
    }
    const geometry = (values: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(values, 3))
    if (road.length) this.extras.add(new THREE.LineSegments(geometry(road), new THREE.LineBasicMaterial({ color: '#f1e6d2' })))
    if (stems.length) this.extras.add(new THREE.LineSegments(geometry(stems), new THREE.LineBasicMaterial({ color: '#ffffff' })), new THREE.Points(geometry(heads), new THREE.PointsMaterial({ color: '#ff5b38', size: 7 * this.renderer.getPixelRatio(), sizeAttenuation: false })))
  }

  private heightAt(x: number, z: number) {
    const { picture, size } = this
    if (!picture) return 0
    const cell = (v: number) => Math.min(picture.res - 1, Math.max(0, Math.round((v / size + 0.5) * (picture.res - 1))))
    return picture.heights[cell(z) * picture.res + cell(x)]
  }

  private build(res: number) {
    const { uniforms } = this
    const land = new THREE.PlaneGeometry(EDGE, EDGE, res - 1, res - 1).rotateX(-Math.PI / 2)
    const sea = new THREE.PlaneGeometry(EDGE, EDGE).rotateX(-Math.PI / 2)
    const ground = new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment })
    const water = new THREE.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: seaFragment, transparent: true, depthWrite: false })
    // The sides of the block the island stands in.
    const box = new THREE.BoxGeometry(EDGE, 1, EDGE).translate(0, 0.5, 0)
    const side = new THREE.MeshBasicMaterial({ color: '#0f5468', transparent: true, opacity: 0.62, depthWrite: false })
    const none = new THREE.MeshBasicMaterial({ visible: false })
    this.walls = new THREE.Mesh(box, [side, side, none, none, side, side])
    this.made.push(land, sea, ground, water, box, side, none)
    const surface = new THREE.Mesh(sea, water)
    surface.renderOrder = 2
    this.walls.renderOrder = 1
    const relief = new THREE.Mesh(land, ground)
    relief.frustumCulled = false
    this.root.add(relief, this.walls, surface, this.extras)
  }

  private walls: THREE.Mesh | null = null

  private fit() {
    const { clientWidth, clientHeight } = this.canvas.parentElement!
    if (!clientWidth || !clientHeight) return
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
  }

  private readonly grab = (event: PointerEvent) => {
    this.isHeld = true
    this.canvas.setPointerCapture(event.pointerId)
  }

  private readonly drag = (event: PointerEvent) => {
    if (!this.isHeld) return
    this.turn -= event.movementX * 0.007
    this.speed = -event.movementX * 0.007 * 60
    this.tilt = Math.min(1.4, Math.max(0.22, this.tilt + event.movementY * 0.005))
  }

  private readonly letGo = () => (this.isHeld = false)

  private readonly draw = (now: number) => {
    this.frame = requestAnimationFrame(this.draw)
    const seconds = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    if (!this.picture) return
    if (!this.isHeld) {
      this.speed += ((this.isStill ? 0 : 0.07) - this.speed) * Math.min(1, seconds * 2.5)
      this.turn += this.speed * seconds
    }
    const { uniforms, camera } = this
    const part = Math.min(1, Math.max(0, (now - this.started) / CHANGE))
    uniforms.part.value = this.isStill ? 1 : part * part * (3 - 2 * part)
    if (!this.isStill) uniforms.time.value = (now / 1000) % 1000
    this.shownSize += (this.size - this.shownSize) * Math.min(1, seconds * 7)
    const scale = EDGE / this.shownSize
    uniforms.tall.value = scale * TALL
    const { squares } = uniforms
    squares.value.set(gridOf(this.size).across, squares.value.y + (Number(this.hasGrid) - squares.value.y) * Math.min(1, seconds * 5))
    if (this.walls) {
      this.walls.scale.y = -FLOOR * scale * TALL
      this.walls.position.y = FLOOR * scale * TALL
    }
    // Bigger maps look bigger.
    this.root.scale.setScalar(0.72 + 0.28 * Math.min(1, (this.shownSize - 1000) / 5000))
    const far = 160 * Math.max(1, 1.85 / camera.aspect)
    camera.position.set(Math.sin(this.turn) * Math.cos(this.tilt) * far, Math.sin(this.tilt) * far, Math.cos(this.turn) * Math.cos(this.tilt) * far)
    camera.lookAt(0, -2, 0)
    this.renderer.render(this.scene, camera)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.mark([], [])
    for (const x of this.made) x.dispose()
    for (const key of ['before', 'after', 'colorBefore', 'colorAfter'] as const) this.uniforms[key].value?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
