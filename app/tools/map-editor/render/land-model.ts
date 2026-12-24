import * as THREE from 'three'
import type { LandPicture } from '../terrain/land-picture'
import { Clouds } from './diorama/clouds'
import { EDGE, GroundModel, noisePicture, TALL } from './diorama/ground'
import { Growth } from './diorama/growth'
import { Life, type Pin } from './diorama/life'
import { Light } from './diorama/light'

const VIEW = 30
/** How high the camera stands when nobody turns the model. */
const TILT = 0.44
/** Where the editor's camera is when a map opens. */
const EDITOR = { turn: 0.567, tilt: 0.605 }
/** What a frame may take on the graphics card (ms). It draws fewer pixels until it does. */
const BUDGET = 2.8
/** Not every frame of a fast screen, as this moves slowly (ms). Between what screens do, so the frames that are drawn come evenly. */
const FASTEST = 9.2
/** Behind another window it only has to look alive. */
const RESTING = 1000 / 26
/** How long land may take to its end once the map opens (ms). */
const HURRY = 380
/** More than this is lost on a background (pixels). */
const MOST_PIXELS = 3_200_000

/** Where on the canvas the island is to be, in its own pixels. */
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/** A small living model of a map in the middle of the sea. It flows into the next one when its settings change. */
export class LandModel {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(VIEW, 1, 5, 4000)
  private readonly light = new Light()
  private readonly noise = noisePicture()
  private readonly clouds: Clouds
  private readonly ground: GroundModel
  private readonly growth: Growth
  private readonly life: Life
  private readonly ratio = { value: 1 }
  private readonly gauge: Gauge
  private readonly observer: ResizeObserver
  private area: Area = { x: 0, y: 0, width: 1, height: 1 }
  private wantedArea: Area | null = null
  private picture: LandPicture | null = null
  private size = 3000
  private shownSize = 3000
  /** Seconds the model has lived, without the time it was hidden. */
  private time = 0
  private turn = 0.5
  private tilt = TILT
  private zoom = 1
  private wantedZoom = 1
  /** From far and low at first, then where it stays. */
  private arrival = 0
  private speed = 0
  private spin = 0
  private isFacing = false
  private readonly lean = { x: 0, y: 0, toX: 0, toY: 0 }
  private isHeld = false
  private frame = 0
  private last = 0
  private detail = 1
  /** While nothing moves by itself: something changed, so there is a new picture to draw. */
  private isStale = true

  /** Throws when the browser can't draw in 3D. */
  constructor(private readonly canvas: HTMLCanvasElement, private isStill: boolean, private readonly onFirst: () => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    this.renderer.autoClear = false
    this.clouds = new Clouds(this.light, this.noise)
    this.ground = new GroundModel(this.renderer, this.light, this.noise, this.clouds.shade.texture)
    this.clouds.attach(this.light, this.ground)
    this.growth = new Growth(this.light, this.ground, this.ratio)
    this.life = new Life(this.light, this.ground)
    this.scene.add(this.ground.group, this.growth.group, this.life.group, this.clouds.mesh)
    this.gauge = new Gauge(this.renderer.getContext() as WebGL2RenderingContext)
    this.observer = new ResizeObserver(() => this.fit())
    this.observer.observe(canvas)
    canvas.addEventListener('webglcontextlost', this.stop)
    this.fit()
    this.frame = requestAnimationFrame(this.draw)
  }

  /** Other land spreads from the middle, and a new island gives the model a swing as well. Small changes just flow. */
  show(picture: LandPicture, size: number, change: 'small' | 'land' | 'island' = 'small') {
    if (change === 'island' && this.picture && !this.isStill) this.spin = 2.2
    this.ground.show(picture, change !== 'small' || !this.picture)
    if (!this.picture) this.shownSize = size
    this.picture = picture
    this.size = size
    this.life.settle(picture)
    this.isStale = true
  }

  /** Roads and places, as they come into being. */
  mark(lines: Float32Array[], pins: Pin[]) {
    this.life.mark(lines, pins, this.size)
    this.isStale = true
  }

  /** Puts the island into the free part between the settings. */
  place(area: Area) {
    if (!this.wantedArea) this.area = { ...area }
    this.wantedArea = area
    this.isStale = true
  }

  /** Turns to where the editor will look from, so the map opens the way the model stood. */
  face(isOn: boolean) {
    this.isFacing = isOn
  }

  /** Stops everything where it is, for people who don't want movement, or lets it go on. */
  rest(isStill: boolean) {
    this.isStill = isStill
    this.speed = this.spin = 0
    this.isStale = true
  }

  grab() {
    this.isHeld = true
    this.speed = 0
  }

  drag(x: number, y: number) {
    if (!this.isHeld) return
    this.turn -= x * 0.006
    this.speed = -x * 0.006 * 60
    this.tilt = Math.min(1.35, Math.max(0.16, this.tilt + y * 0.004))
    this.isStale = true
  }

  letGo() {
    this.isHeld = false
  }

  zoomBy(factor: number) {
    this.wantedZoom = Math.min(1.5, Math.max(0.45, this.wantedZoom * factor))
    this.isStale = true
  }

  /** Where the pointer is, from -1 to 1. The view leans a little after it. */
  look(x: number, y: number) {
    this.lean.toX = x
    this.lean.toY = y
  }

  private fit() {
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth || !clientHeight) return
    const full = Math.min(1.5, devicePixelRatio, Math.sqrt(MOST_PIXELS / (clientWidth * clientHeight)))
    this.ratio.value = Math.max(0.5, full * this.detail)
    this.renderer.setPixelRatio(this.ratio.value)
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.isStale = true
    // Without this there is one empty frame after each change of size.
    if (this.last) this.paint()
  }

  /** The camera, with the island in the middle of its area. */
  private aim() {
    const { camera, canvas, lean } = this
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    const { area } = this
    const arrival = 1 - (1 - this.arrival) ** 3
    // Bigger maps look bigger.
    const scale = 0.76 + 0.24 * Math.min(1, (this.shownSize - 1000) / 5000)
    const half = Math.tan((VIEW * Math.PI) / 360)
    // An island is about this wide, and about half as high on screen.
    const fits = Math.min(area.width / 96, area.height / 58) / height
    const far = ((1 / fits / (2 * half)) / scale) * this.zoom * (1.5 - 0.5 * arrival)
    const tilt = Math.min(1.4, Math.max(0.12, this.tilt * (0.45 + 0.55 * arrival) + lean.y * 0.035))
    const turn = this.turn + lean.x * 0.07 + (1 - arrival) * 0.7
    this.light.uniforms.far.value = far * 1.9 + 120
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far, Math.cos(turn) * Math.cos(tilt) * far)
    camera.lookAt(0, 1.5, 0)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const { elements } = camera.projectionMatrix
    elements[8] = 1 - (2 * (area.x + area.width / 2)) / width
    elements[9] = (2 * (area.y + area.height / 2)) / height - 1
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    camera.updateMatrixWorld()
    ;(this.ground.sky.material.uniforms.unproject.value as THREE.Matrix4).multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
  }

  private readonly draw = (now: number) => {
    this.frame = requestAnimationFrame(this.draw)
    if (!this.picture || !this.wantedArea || (this.isStill && !this.isStale)) return
    const since = now - this.last
    if (!this.isHeld && since < (document.hasFocus() ? FASTEST : RESTING)) return
    const isFirst = !this.last
    const seconds = isFirst ? 0.016 : Math.min(0.1, since / 1000)
    this.last = now
    this.step(seconds)
    this.paint()
    if (isFirst) this.onFirst()
    this.isStale = false
  }

  private step(seconds: number) {
    const { isStill, lean, ground } = this
    if (isStill) {
      this.arrival = 1
      this.shownSize = this.size
      this.zoom = this.wantedZoom
      Object.assign(this.area, this.wantedArea)
      // A calm morning, with things a while on their way.
      this.time ||= 24
    } else {
      this.time += seconds
      this.arrival = Math.min(1, this.arrival + seconds / 3)
      this.shownSize += (this.size - this.shownSize) * Math.min(1, seconds * 6)
      this.zoom += (this.wantedZoom - this.zoom) * Math.min(1, seconds * 7)
      if (this.wantedArea) for (const key of ['x', 'y', 'width', 'height'] as const) this.area[key] += (this.wantedArea[key] - this.area[key]) * Math.min(1, seconds * 4)
      lean.x += (lean.toX - lean.x) * Math.min(1, seconds * 2.2)
      lean.y += (lean.toY - lean.y) * Math.min(1, seconds * 2.2)
      if (this.isFacing && !this.isHeld) {
        const step = Math.min(1, seconds * 1.8)
        this.turn += Math.atan2(Math.sin(EDITOR.turn - this.turn), Math.cos(EDITOR.turn - this.turn)) * step
        this.tilt += (EDITOR.tilt - this.tilt) * step
      } else if (!this.isHeld) {
        this.spin *= Math.exp(-seconds * 1.7)
        this.speed += (0.022 - this.speed) * Math.min(1, seconds * 2)
        this.turn += (this.speed + this.spin) * seconds
      }
    }
    const { uniforms } = ground
    uniforms.tall.value = Number(((EDGE / this.shownSize) * TALL).toFixed(5))
    uniforms.wavy.value = Math.sqrt(3000 / this.shownSize)
    this.growth.small.value = Math.min(1.3, Math.max(0.7, Math.sqrt(3000 / this.shownSize)))
    this.light.update(this.time)
    const highest = (this.picture?.highest ?? 0) * uniforms.tall.value
    this.clouds.level += (Math.max(23, highest * 0.85 + 5) - this.clouds.level) * Math.min(1, isStill ? 1 : seconds)
    ground.update(seconds, this.light, isStill)
    this.growth.update()
    this.life.update(this.time, isStill ? 9 : seconds, uniforms.tall.value)
  }

  private paint() {
    this.aim()
    const { renderer, camera, light } = this
    const low = 1 - Math.min(1, Math.abs(light.uniforms.toSun.value.y - 0.2) / 0.5)
    this.gauge.begin()
    this.clouds.update(renderer, this.time, camera.position, 0.35 + 0.65 * low)
    renderer.clear(false, true, false)
    renderer.render(this.scene, camera)
    this.gauge.end()
    this.adapt()
  }

  /** Fewer pixels on slow cards, and more again when there is room. */
  private adapt() {
    const cost = this.gauge.take()
    if (!cost) return
    const next = Math.min(1, Math.max(0.4, this.detail * Math.min(1.2, Math.max(0.7, Math.sqrt(BUDGET / cost)))))
    if (cost > BUDGET * 1.12 || (cost < BUDGET * 0.6 && this.detail < 1)) {
      if (Math.abs(next - this.detail) < 0.03) return
      this.detail = next
      const { last } = this
      this.last = 0
      this.fit()
      this.last = last
    }
  }

  /** A picture to keep on screen while the graphics card is needed elsewhere. Land that still changes gets a moment to end up right. */
  async still() {
    const { ground } = this
    if (ground.isMoving && !this.isStill) {
      ground.isHurried = true
      this.life.hurry()
      await new Promise((resolve) => setTimeout(resolve, HURRY))
    }
    ground.update(0, this.light, true)
    const out = document.createElement('canvas')
    out.width = this.canvas.width
    out.height = this.canvas.height
    if (this.picture) this.paint()
    out.getContext('2d')!.drawImage(this.canvas, 0, 0)
    return out
  }

  private readonly stop = () => cancelAnimationFrame(this.frame)

  dispose() {
    this.stop()
    this.observer.disconnect()
    this.canvas.removeEventListener('webglcontextlost', this.stop)
    this.gauge.dispose()
    for (const x of [this.life, this.growth, this.ground, this.clouds, this.noise]) x.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** How long the graphics card takes for a frame, or the frames themselves where it doesn't tell. */
class Gauge {
  private readonly clock: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
  private query: WebGLQuery | null = null
  private isOpen = false
  private readonly times: number[] = []
  private last = 0

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.clock = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  }

  begin() {
    if (!this.clock || this.query) return
    this.query = this.gl.createQuery()
    this.gl.beginQuery(this.clock.TIME_ELAPSED_EXT, this.query!)
    this.isOpen = true
  }

  end() {
    const { gl, clock } = this
    if (this.isOpen) gl.endQuery(clock!.TIME_ELAPSED_EXT)
    this.isOpen = false
    if (!clock) {
      const now = performance.now()
      const gap = now - this.last
      this.last = now
      // Sixty of these a second are fine. More of them than that say nothing.
      if (gap < 90 && document.hasFocus()) this.times.push(gap > 21 ? BUDGET * (gap / 17) : BUDGET)
    } else if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(clock.GPU_DISJOINT_EXT)) this.times.push(gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(this.query)
      this.query = null
    }
  }

  /** The middle of the last few, once there are enough of them (ms). */
  take() {
    if (this.times.length < 14) return 0
    const middle = this.times.sort((a, b) => a - b)[7]
    this.times.length = 0
    return middle
  }

  dispose() {
    if (this.query) this.gl.deleteQuery(this.query)
  }
}
