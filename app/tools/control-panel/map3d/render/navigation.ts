import * as THREE from 'three'
import { type FlySettings, FlyMotion, Glide } from './fly-motion'
import type { MapScene } from './map-scene'
import { lockMouse, MouseLook } from './mouse-look'

type Mode = 'orbit' | 'look' | 'pan' | 'zoom'

const SPEED = 0.0045
/** Further than that the mouse is dragging and not clicking. */
const CLICK = 4
/** As steep as the view gets, so it always knows which way is up. */
const STEEPEST = 1.55
const CURSORS: Record<Mode, string> = { orbit: 'grabbing', look: 'none', pan: 'move', zoom: 'ns-resize' }
const UP = new THREE.Vector3(0, 1, 0)
const SETTLE_TIME = 0.6

export type Side = 'N' | 'E' | 'S' | 'W' | 'top'

/** Where the camera is and what it goes around, in three.js space. */
export interface Pose {
  position: [number, number, number]
  target: [number, number, number]
}

interface NavigationOptions {
  /** The middle of what is selected, if anything is. */
  middle?: () => THREE.Vector3 | null
  /** Alt and a click that didn't move. */
  altClick?: (event: PointerEvent) => void
  /** The right button without having looked around. */
  rightClick?: (event: PointerEvent) => void
  /** Nothing else needs the left button and the letters, so they move the map at any time. */
  isViewer?: boolean
}

/**
 * Moves the camera the way Unity's scene view does: Alt and the left button go around what is selected,
 * the right one looks around and flies with W A S D, the middle one or Ctrl, Alt and the left one move sideways, and Alt with the
 * right one zooms. Touch stays with the scene's own controls. For viewers the left button drags the map as well.
 */
export class Navigation {
  private mode: Mode | null = null
  /** The mouse button that holds it. */
  private button = 0
  private isDrag = false
  private downAt = 0
  /** The browser was asked to lock the mouse and didn't answer yet. */
  private isLocking = false
  /** The mouse was let go of, but the browser isn't done with that. */
  private isLeaving = false
  private pointer: number | null = null
  private readonly last = new THREE.Vector2()
  private readonly start = new THREE.Vector2()
  private readonly pivot = new THREE.Vector3()
  private readonly fly = new FlyMotion()
  private readonly way = new THREE.Vector3()
  private readonly mouse = new MouseLook()
  private readonly glide = new Glide()
  private glides: 'orbit' | 'pan' = 'pan'
  /** For this long (s) after flying, what the camera looks at still goes to the ground in the middle of the view. */
  private settling = 0
  /** The wheel made flying faster or slower (m/s). */
  onPace: ((speed: number) => void) | null = null
  private readonly ahead = new THREE.Vector3()
  private readonly right = new THREE.Vector3()
  private readonly canvas: HTMLCanvasElement

  constructor(
    private readonly scene: MapScene,
    private readonly options: NavigationOptions = {}
  ) {
    this.canvas = scene.renderer.domElement
    scene.pilot = this.update
    scene.controls.mouseButtons = { LEFT: options.isViewer ? THREE.MOUSE.PAN : null, MIDDLE: null, RIGHT: null }
    scene.staysAbove = !!options.isViewer
    scene.controls.minPolarAngle = 0.005
    scene.controls.maxPolarAngle = Math.PI - 0.005
    // Before anything else on the map hears of it.
    this.canvas.addEventListener('pointerdown', this.onDown, true)
    this.canvas.addEventListener('pointermove', this.onMove, true)
    this.canvas.addEventListener('pointerup', this.onUp, true)
    this.canvas.addEventListener('lostpointercapture', this.onLost)
    document.addEventListener('pointerlockchange', this.onLock)
    this.canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
  }

  setFlySettings(settings: FlySettings) {
    this.fly.settings = { ...settings }
    this.scene.setFlyView(settings.flyFov, settings.zoomSpeed)
  }

  /** While looking around, letters fly and don't pick tools. */
  get isFlying() {
    return this.mode === 'look'
  }

  private readonly onDown = (event: PointerEvent) => {
    if (this.scene.walking) return
    this.rest()
    if (event.pointerType === 'touch') return this.beginDrag()
    if (this.mode) return event.stopImmediatePropagation()
    const mode: Mode | null = event.button === 1 ? 'pan' : event.button === 2 ? (event.altKey ? 'zoom' : 'look') : event.button === 0 && event.altKey ? (event.ctrlKey || event.metaKey ? 'pan' : 'orbit') : null
    if (!mode && event.button === 0) this.beginDrag()
    // The left button is busy with something: that goes on.
    if (!mode || (event.button !== 0 && event.buttons & 1)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    this.canvas.focus({ preventScroll: true })
    this.canvas.setPointerCapture(event.pointerId)
    this.scene.halt()
    this.mode = mode
    this.scene.isLooking = mode === 'look'
    this.button = event.button
    this.pointer = event.pointerId
    this.isDrag = false
    this.downAt = performance.now()
    this.last.set(event.clientX, event.clientY)
    this.start.copy(this.last)
    this.canvas.style.cursor = CURSORS[mode]
    // Tunnels and the sea bed are worth a look too.
    if (mode === 'look') this.scene.staysAbove = false
    this.settle()
    const { target } = this.scene.controls
    if (mode === 'pan') this.pivot.copy(this.scene.pickSurface(this.pointOf(event)) ?? target)
    else this.pivot.copy(this.seenMiddle() ?? (mode === 'orbit' ? this.scene.pickTerrain(this.scene.aim) : null) ?? target)
  }

  /** The scene's own controls move the map as far as what they look at is away. */
  private beginDrag() {
    if (!this.options.isViewer) return
    this.stayAbove()
    this.settle()
    const { camera, controls } = this.scene
    const far = Math.max(40, Math.abs(this.heightAt(camera.position)) * 5)
    // Towards the horizon a few pixels would be kilometers.
    if (controls.target.distanceTo(camera.position) > far) controls.target.sub(camera.position).setLength(far).add(camera.position)
  }

  /** Dragged into a hill the camera goes over it, unless it's in the ground already. */
  private stayAbove() {
    this.scene.staysAbove = !!this.options.isViewer && this.heightAt(this.scene.camera.position) > 0
  }

  private readonly onMove = (event: PointerEvent) => {
    if (!this.mode) return
    event.stopImmediatePropagation()
    if (this.isLocked) {
      this.mouse.read(event)
      return this.look(this.mouse.x, this.mouse.y)
    }
    this.last.set(event.clientX, event.clientY)
    if (!this.isDrag && this.start.distanceTo(this.last) < CLICK) return
    if (!this.isDrag) {
      this.isDrag = true
      this.start.copy(this.last)
      if (this.mode === 'look') this.lock()
      return
    }
    const x = this.last.x - this.start.x
    const y = this.last.y - this.start.y
    this.start.copy(this.last)
    if (this.mode === 'orbit' || this.mode === 'pan') {
      this.glide.drag(x, y)
      this.drag(this.mode, x, y)
    } else if (this.mode === 'look') this.look(x, y)
    else this.scene.zoomAbout(this.pivot, -(x - y) * 0.006)
  }

  private drag(mode: 'orbit' | 'pan', x: number, y: number) {
    if (mode === 'orbit') this.turn(this.pivot, -x * SPEED, -y * SPEED)
    else this.pan(x, y)
  }

  private get isLocked() {
    return document.pointerLockElement === this.canvas
  }

  /** The mouse stays where it is and only says how far it moved, so the edges of the screen don't end a turn. */
  private lock() {
    this.isLocking = true
    // As fast as the pointer was: the view goes along with it.
    lockMouse(this.canvas, false, () => (this.isLocking = false))
  }

  private readonly onLock = () => {
    if (this.scene.walking) return
    this.isLocking = false
    // Let go of before the browser was done, or Esc.
    if (this.isLocked && this.mode !== 'look') this.leave()
    else if (!this.isLocked && this.mode === 'look') {
      // The last turn just ended, and another one began before the browser was done with it.
      if (this.isLeaving && this.pointer !== null) this.canvas.setPointerCapture(this.pointer)
      else this.stop()
    }
    if (!this.isLocked) this.isLeaving = false
  }

  /** Locking the mouse ends its capture too, which isn't the end of looking around. */
  private readonly onLost = () => {
    if (!this.isLocking && !this.isLocked) this.stop()
  }

  private look(x: number, y: number) {
    const { flyLook, flyInvert } = this.fly.settings
    const speed = this.lookSpeed * flyLook
    this.turn(this.scene.camera.position, -x * speed, (flyInvert ? y : -y) * speed)
  }

  /** Radians per pixel: what is in the middle of the view moves as far as the mouse does. */
  private get lookSpeed() {
    return (2 * Math.tan((this.scene.camera.fov * THREE.MathUtils.DEG2RAD) / 2)) / this.canvas.clientHeight
  }

  private readonly onUp = (event: PointerEvent) => {
    const { mode } = this
    if (!mode) return
    event.stopImmediatePropagation()
    if (event.button !== this.button) return
    this.stop()
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId)
    if (mode === 'orbit' && !this.isDrag) this.options.altClick?.(event)
    // Held for longer, it flew somewhere.
    if (mode === 'look' && !this.isDrag && performance.now() - this.downAt < 400) this.options.rightClick?.(event)
  }

  private readonly stop = () => {
    if (this.mode === 'orbit' || this.mode === 'pan') {
      this.glides = this.mode
      this.glide.release()
    }
    this.mode = null
    this.scene.isLooking = false
    this.canvas.style.cursor = ''
    if (this.isLocked && !this.scene.walking) this.leave()
  }

  private leave() {
    this.isLeaving = true
    document.exitPointerLock()
  }

  private readonly onWheel = (event: WheelEvent) => {
    this.rest()
    if (this.mode !== 'look') return
    event.preventDefault()
    event.stopImmediatePropagation()
    this.fly.setPace(event)
    this.onPace?.(this.fly.settings.flySpeed)
  }

  private pointOf(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  }

  /** Going around something out of sight would only confuse. */
  private seenMiddle() {
    const middle = this.options.middle?.()
    if (!middle) return null
    const { x, y } = middle.clone().project(this.scene.camera)
    const isAhead = middle.clone().sub(this.scene.camera.position).dot(this.scene.camera.getWorldDirection(this.ahead)) > 0
    return isAhead && Math.abs(x) < 1.2 && Math.abs(y) < 1.2 ? middle : null
  }

  /** Ends what is still on its way after flying or dragging. */
  private rest() {
    this.glide.stop()
    this.settling = 0
  }

  /** A key that began to fly and is still down. It says so again and again, also once the mouse was let go. */
  isHeld(code: string) {
    return this.scene.keys.has(code)
  }

  /** What the camera looks at is the ground in the middle of the view. It moves along the line of sight, so nothing jumps. `part` is how much of the way it goes there. */
  settle(part = 1) {
    const { camera } = this.scene
    const { target } = this.scene.controls
    const ground = this.scene.pickTerrain(new THREE.Vector2())
    const height = Math.max(5, Math.abs(this.heightAt(camera.position)))
    const now = target.distanceTo(camera.position) || 1
    const wanted = Math.min(8000, Math.max(3.5, ground ? ground.distanceTo(camera.position) : Math.min(now, height * 4)))
    const far = wanted * (now / wanted) ** (1 - part)
    target.copy(camera.position).addScaledVector(camera.getWorldDirection(this.ahead), far)
  }

  get pose(): Pose {
    const { camera, controls, walking } = this.scene
    const position = camera.position.toArray()
    return { position, target: walking ? camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(20).add(camera.position).toArray() : controls.target.toArray() }
  }

  set pose({ position, target }: Pose) {
    if (![...position, ...target].every(Number.isFinite)) return
    const { camera, controls } = this.scene
    this.rest()
    this.fly.stop()
    this.scene.halt()
    camera.position.set(...position)
    controls.target.set(...target)
    controls.update()
    this.stayAbove()
  }

  /** The same, but in a flight there. */
  goTo({ position, target }: Pose) {
    if (![...position, ...target].every(Number.isFinite)) return
    this.rest()
    this.fly.stop()
    const middle = new THREE.Vector3(...target)
    this.scene.swing(new THREE.Vector3(...position).sub(middle), middle)
  }

  /** Turns the view to a side of the map, as steep as it was, or lets it look straight down. */
  lookTo(side: Side) {
    const { camera, controls } = this.scene
    this.settle()
    const from = camera.position.clone().sub(controls.target).normalize()
    const far = camera.position.distanceTo(controls.target)
    const place = this.scene.pickTerrain(this.scene.aim) ?? controls.target
    const swing = (way: THREE.Vector3) => this.scene.swing(way.setLength(far), this.scene.targetFor(place, way))
    if (side === 'top') return swing(this.above(from))
    const height = Math.min(0.85, Math.max(0.35, from.y))
    const angle = { N: 0, E: 90, S: 180, W: 270 }[side] * THREE.MathUtils.DEG2RAD
    swing(new THREE.Vector3(-Math.sin(angle), height / Math.sqrt(1 - height * height), Math.cos(angle)))
  }

  /** The whole map from above, with north up. */
  seeAll(size: number) {
    const { aspect, fov } = this.scene.camera
    const { wide, high } = this.scene.freePart
    const far = (size * 0.55) / Math.tan((fov * THREE.MathUtils.DEG2RAD) / 2) / Math.min(high, aspect * wide)
    const side = this.above(new THREE.Vector3(0, 0, 1)).setLength(far)
    this.scene.swing(side, this.scene.targetFor(new THREE.Vector3(), side))
  }

  /** Not all the way up: straight above, there would be no telling which way is up. */
  private above({ x, z }: THREE.Vector3) {
    const flat = Math.hypot(x, z) || 1
    return new THREE.Vector3((x / flat) * 0.02, 1, (z / flat) * 0.02 || 0.02)
  }

  /** On foot from the middle of the view, or from where the camera is. Ends where it got to. */
  walk(isOn: boolean, isHere = true) {
    if (isOn === this.scene.walking) return
    this.rest()
    this.fly.stop()
    if (isOn) this.settle()
    this.scene.setWalking(isOn, isHere)
    if (isOn) return
    this.stayAbove()
    this.settle()
  }

  /** How far the camera is above the ground or the sea, in metres. */
  get height() {
    return this.heightAt(this.scene.camera.position)
  }

  private heightAt({ x, y, z }: THREE.Vector3) {
    const { field } = this.scene
    return field ? y - field.surfaceAt(x, -z) : 50
  }

  /** Turns the camera and what it looks at around a place, which stays where it is on the screen. */
  private turn(around: THREE.Vector3, sideways: number, down: number) {
    const { camera } = this.scene
    const { target } = this.scene.controls
    const center = around.clone()
    this.ahead.copy(target).sub(camera.position).normalize()
    const steep = Math.asin(THREE.MathUtils.clamp(this.ahead.y, -1, 1))
    this.right.crossVectors(this.ahead, UP).normalize()
    const pitch = THREE.MathUtils.clamp(steep + down, -STEEPEST, STEEPEST) - steep
    const about = (v: THREE.Vector3, axis: THREE.Vector3, angle: number) => v.sub(center).applyAxisAngle(axis, angle).add(center)
    for (const v of [camera.position, target]) about(v, this.right, pitch)
    for (const v of [camera.position, target]) about(v, UP, sideways)
    // Not only once it's drawn: flying aims along the line of sight, and would undo the turn.
    camera.lookAt(target)
    camera.updateMatrixWorld()
  }

  /** What was under the pointer stays under it. */
  private pan(x: number, y: number) {
    const { camera } = this.scene
    camera.getWorldDirection(this.ahead)
    const far = Math.max(2, this.pivot.clone().sub(camera.position).dot(this.ahead))
    const size = (2 * far * Math.tan((camera.fov * THREE.MathUtils.DEG2RAD) / 2)) / this.canvas.clientHeight
    this.right.crossVectors(this.ahead, UP).normalize()
    const step = this.right.clone().multiplyScalar(-x * size).addScaledVector(this.right.cross(this.ahead), y * size)
    camera.position.add(step)
    this.scene.controls.target.add(step)
  }

  /** Every frame: flying with W A S D while looking around, and the arrow keys at any time. In viewers the letters do the same as the arrows. */
  private readonly update = (seconds: number) => {
    if (seconds <= 0) return
    // After a hitch it goes on from where it was seen last, and not from somewhere else.
    const dt = Math.min(0.05, seconds)
    const { camera, controls, keys } = this.scene
    const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0)
    const letter = this.isFlying || this.options.isViewer ? 1 : 0
    const ahead = letter * (held('KeyW') - held('KeyS'))
    const along = this.isFlying ? ahead : 0
    const flat = held('ArrowUp') - held('ArrowDown') + ahead - along
    const side = letter * (held('KeyD') - held('KeyA')) + held('ArrowRight') - held('ArrowLeft')
    const up = letter * (held('KeyE') - held('KeyQ'))
    if (this.scene.isOnItsWay) this.glide.stop()
    if (this.glide.isOn) {
      this.glide.update(dt)
      this.drag(this.glides, this.glide.x, this.glide.y)
    } else if (this.isDrag && (this.mode === 'orbit' || this.mode === 'pan')) this.glide.measure(dt)
    const way = this.way.set(0, 0, 0)
    if (along || flat || side || up) {
      this.glide.stop()
      this.settling = SETTLE_TIME
      // Hills don't push up what flies.
      this.scene.staysAbove = false
      camera.getWorldDirection(this.ahead)
      this.right.crossVectors(this.ahead, UP).normalize()
      way.addScaledVector(this.ahead, along).addScaledVector(this.right, side).addScaledVector(UP, up)
      if (flat) way.addScaledVector(this.ahead.setY(0).normalize(), flat)
      this.scene.halt()
    }
    this.fly.update(dt, way, !!held('ShiftLeft', 'ShiftRight'), this.isFlying && !!held('ControlLeft', 'ControlRight'))
    if (this.fly.isMoving) {
      camera.position.add(way)
      controls.target.add(way)
    } else if (this.settling > 0) this.settling -= dt
    // Bit by bit, as the shadows are around it: over a ridge the middle of the view can go from near to far at once.
    if (this.settling > 0 && !this.scene.isOnItsWay) this.settle(1 - Math.exp(-dt * 7))
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onDown, true)
    this.canvas.removeEventListener('pointermove', this.onMove, true)
    this.canvas.removeEventListener('pointerup', this.onUp, true)
    this.canvas.removeEventListener('lostpointercapture', this.onLost)
    document.removeEventListener('pointerlockchange', this.onLock)
    if (this.mode) this.stop()
    this.canvas.removeEventListener('wheel', this.onWheel, true)
    this.scene.pilot = null
  }
}
