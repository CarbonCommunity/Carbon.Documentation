import * as THREE from 'three'
import type { AssetClient } from '../../rust-files/client'
import type { LandPicture } from '../terrain/land-picture'
import { Action } from './diorama/action'
import { Clouds } from './diorama/clouds'
import { EDGE, GroundModel, noisePicture } from './diorama/ground'
import { Growth } from './diorama/growth'
import { Life, type Pin } from './diorama/life'
import { Light } from './diorama/light'
import type { Models } from './diorama/models'

const VIEW = 30
/** How high the camera stands when nobody turns the model. */
const TILT = 0.44
/**
 * The editor's camera when a map opens, for a map that is 1 wide: how far it is from the middle to the east, up and to
 * the south, how much it sees, and what time it is there. The same as in setWorld of the 3D map (map-scene.ts).
 */
const EDITOR = { x: 0.35, y: 0.45, z: 0.55, view: 60, hour: 11 }
/** How long the island may take to get there once the map is about to open (ms). */
const LANDING = 1100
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
  private readonly action: Action
  /** What came out of Rust's files. */
  private models: Models | null = null
  private isGone = false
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
  /** From where the island stands on the page, 0, to where the editor shows it, 1. */
  private landing = 0
  private isLanding = false
  /** How much higher than the page the editor is, as it goes on under the bar of the site (pixels). */
  private above = 0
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
    this.ground = new GroundModel(this.renderer, this.light, this.noise, this.clouds.shade.texture, this.clouds.unproject)
    this.growth = new Growth(this.light, this.ground, this.ratio)
    this.life = new Life(this.light, this.ground)
    this.action = new Action(this.light, this.ground, this.life.material, this.ratio)
    this.scene.add(this.ground.group, this.growth.group, this.life.group, this.action.group, this.clouds.mesh)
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
    const isWide = change !== 'small' || !this.picture
    this.ground.show(picture, isWide)
    this.growth.show(picture, size, isWide)
    if (!this.picture) this.shownSize = size
    this.picture = picture
    this.size = size
    this.life.settle(picture)
    this.action.settle(picture)
    this.isStale = true
  }

  /** Swaps in the game's own ground, trees, ships and aircraft, each as soon as it was read. What the files don't have stays simple. */
  async dress(client: AssetClient) {
    if (this.models || this.isGone) return
    const { containers, Models } = await import('./diorama/models')
    if (this.models || this.isGone) return
    const models = (this.models = new Models(this.renderer, client, this.light, this.scene))
    const { ground, growth, life, action, camera } = this
    const offshore = 'assets/bundled/prefabs/autospawn/monument/offshore'
    const steps = [
      models.ground().then((x) => () => x && ground.dress(x)),
      models.cards().then(async (x) => {
        if (!x || this.isGone) return () => {}
        await models.prepare(growth.dress(x), camera)
        return () => growth.wear()
      }),
      ...[
        async () => {
          const [ship, tug, small, large, tower] = await Promise.all([models.read('assets/content/vehicles/boats/cargoship/cargoshiptest.prefab', undefined, undefined, containers()), ...['assets/content/vehicles/boats/tugboat/tugboat', `${offshore}/oilrig_2`, `${offshore}/oilrig_1`, 'assets/content/structures/abandonded lighthouse/a_lighthouse'].map((x) => models.read(`${x}.prefab`))])
          await models.prepare([ship, tug, small, large, tower].flatMap((x) => x?.group ?? []), camera)
          return () => life.dress({ ship, tug, rigs: [small, large], tower })
        },
        async () => {
          const [patrol, chinook] = await Promise.all(['patrol helicopter/patrolhelicopter', 'ch47/ch47.entity'].map((x) => models.read(`assets/prefabs/npc/${x}.prefab`)))
          await models.prepare([patrol, chinook].flatMap((x) => x?.group ?? []), camera)
          return () => action.dress(patrol, chinook)
        },
      ].map((x) => x()),
    ]
    await Promise.allSettled(steps.map(async (step) => {
      const put = await step
      if (this.isGone) return
      put()
      this.isStale = true
    }))
  }

  /** It is made of the game's files, or on its way there. */
  get isDressed() {
    return this.models !== null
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
  face(isOn: boolean, above = 0) {
    this.isFacing = isOn
    this.isLanding = false
    this.above = above
    this.isStale = true
  }

  /** Gets to exactly where the editor's camera starts. */
  private async land() {
    this.isFacing = this.isLanding = true
    if (this.isStill || document.hidden) this.settle()
    for (const end = performance.now() + LANDING; this.landing < 1 && performance.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 30))
    this.settle()
  }

  private settle() {
    this.landing = 1
    this.shownSize = this.size
    this.light.hour = EDITOR.hour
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
    this.clouds.resize(this.canvas.width, this.canvas.height)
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
    const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 }
    if (!this.landing) return this.aimFrom({ far, tilt, turn, half, up: 0, ...middle })

    // On the way to the editor. What counts for the eye is how large things are, so that goes evenly.
    const share = this.landing * this.landing * (3 - 2 * this.landing)
    const mix = (from: number, to: number) => from + (to - from) * share
    const { picture } = this
    const ground = (picture ? picture.heights[(picture.heights.length - 1) / 2] : 0) * (EDGE / this.shownSize)
    const up = Math.max(0, ground)
    const flat = Math.hypot(EDITOR.x, EDITOR.z) * EDGE
    const rise = ground + EDITOR.y * EDGE - up
    const full = height + this.above
    const wide = Math.tan((EDITOR.view * Math.PI) / 360) * (height / full)
    const view = mix(half, wide)
    const end = Math.atan2(EDITOR.x, EDITOR.z)
    const large = Math.exp(mix(Math.log(far * half), Math.log(Math.hypot(flat, rise) * wide)))
    this.aimFrom({ far: large / view, tilt: mix(tilt, Math.atan2(rise, flat)), turn: turn + Math.atan2(Math.sin(end - turn), Math.cos(end - turn)) * share, half: view, up: mix(0, up), x: mix(middle.x, width / 2), y: mix(middle.y, (height - this.above) / 2) })
  }

  /** `half` is how much it sees, and x and y where on the canvas the middle of the island is. */
  private aimFrom({ far, tilt, turn, half, up, x, y }: { far: number; tilt: number; turn: number; half: number; up: number; x: number; y: number }) {
    const { camera, canvas: { clientWidth: width, clientHeight: height } } = this
    this.light.uniforms.far.value = far * 1.9 + 120
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, up + Math.sin(tilt) * far, Math.cos(turn) * Math.cos(tilt) * far)
    camera.lookAt(0, up, 0)
    camera.fov = (Math.atan(half) * 360) / Math.PI
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const { elements } = camera.projectionMatrix
    elements[8] = 1 - (2 * x) / width
    elements[9] = (2 * y) / height - 1
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    camera.updateMatrixWorld()
    this.clouds.unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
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
      this.landing = this.isFacing ? 1 : 0
      Object.assign(this.area, this.wantedArea)
      // With things a while on their way.
      this.time ||= 24
    } else {
      this.time += seconds
      this.arrival = Math.min(1, this.arrival + seconds / 3)
      this.shownSize += (this.size - this.shownSize) * Math.min(1, seconds * 6)
      this.zoom += (this.wantedZoom - this.zoom) * Math.min(1, seconds * 7)
      if (this.wantedArea) for (const key of ['x', 'y', 'width', 'height'] as const) this.area[key] += (this.wantedArea[key] - this.area[key]) * Math.min(1, seconds * 4)
      lean.x += (lean.toX - lean.x) * Math.min(1, seconds * 2.2)
      lean.y += (lean.toY - lean.y) * Math.min(1, seconds * 2.2)
      this.landing = Math.min(1, Math.max(0, this.landing + (this.isFacing ? seconds / (this.isLanding ? 0.9 : 2.2) : -seconds / 1.4)))
      if (!this.isHeld && !this.isFacing) {
        this.spin *= Math.exp(-seconds * 1.7)
        this.speed += (0.022 - this.speed) * Math.min(1, seconds * 2)
        this.turn += (this.speed + this.spin) * seconds
      }
    }
    const { uniforms } = ground
    uniforms.tall.value = Number((EDGE / this.shownSize).toFixed(5))
    this.light.update(this.time, isStill ? 0 : seconds, this.isFacing && !isStill ? EDITOR.hour : undefined)
    const highest = (this.picture?.highest ?? 0) * uniforms.tall.value
    const { level } = this.clouds
    level.value += (Math.max(24, highest + 5) - level.value) * Math.min(1, isStill ? 1 : seconds)
    ground.update(seconds, this.light, isStill)
    this.growth.update(isStill ? 9 : seconds)
    this.life.update(this.time, isStill ? 9 : seconds, uniforms.tall.value)
    this.action.update(this.time, seconds, uniforms.tall.value, isStill)
  }

  private paint() {
    this.aim()
    const { renderer, camera, light } = this
    this.gauge.begin()
    this.clouds.update(renderer, this.time, camera, light.uniforms.toSun.value)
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
    await this.land()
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
    this.isGone = true
    this.stop()
    this.observer.disconnect()
    this.canvas.removeEventListener('webglcontextlost', this.stop)
    if (this.models) this.models.dispose().finally(() => this.free())
    else this.free()
  }

  private free() {
    this.gauge.dispose()
    for (const x of [this.action, this.life, this.growth, this.ground, this.clouds, this.noise, this.light]) x.dispose()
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
