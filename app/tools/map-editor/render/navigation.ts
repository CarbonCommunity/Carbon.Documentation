import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'

type Mode = 'orbit' | 'look' | 'pan' | 'zoom'

const SPEED = 0.0045
/** Further than that the mouse is dragging and not clicking. */
const CLICK = 4
/** As steep as the view gets, so it always knows which way is up. */
const STEEPEST = 1.55
const CURSORS: Record<Mode, string> = { orbit: 'grabbing', look: 'none', pan: 'move', zoom: 'ns-resize' }
const UP = new THREE.Vector3(0, 1, 0)

/**
 * Moves the camera the way Unity's scene view does: Alt and the left button go around what is selected,
 * the right one looks around and flies with W A S D, the middle one or Ctrl, Alt and the left one move sideways, and Alt with the
 * right one zooms. Touch stays with the scene's own controls.
 */
export class Navigation {
  private mode: Mode | null = null
  /** The mouse button that holds it. */
  private button = 0
  private isDrag = false
  /** The browser was asked to lock the mouse and didn't answer yet. */
  private isLocking = false
  /** The mouse was let go of, but the browser isn't done with that. */
  private isLeaving = false
  private pointer: number | null = null
  private readonly last = new THREE.Vector2()
  private readonly start = new THREE.Vector2()
  private readonly pivot = new THREE.Vector3()
  private readonly speed = new THREE.Vector3()
  /** The wheel makes flying faster or slower while looking around. */
  private pace = 1
  private readonly ahead = new THREE.Vector3()
  private readonly right = new THREE.Vector3()
  private readonly canvas: HTMLCanvasElement

  constructor(
    private readonly scene: MapScene,
    private readonly events: {
      /** The middle of what is selected, if anything is. */
      middle: () => THREE.Vector3 | null
      /** Alt and a click that didn't move. */
      altClick: (event: PointerEvent) => void
    }
  ) {
    this.canvas = scene.renderer.domElement
    scene.pilot = this.update
    scene.controls.mouseButtons = { LEFT: null, MIDDLE: null, RIGHT: null }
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

  /** While looking around, letters fly and don't pick tools. */
  get isFlying() {
    return this.mode === 'look'
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || this.scene.walking) return
    if (this.mode) return event.stopImmediatePropagation()
    const mode: Mode | null = event.button === 1 ? 'pan' : event.button === 2 ? (event.altKey ? 'zoom' : 'look') : event.button === 0 && event.altKey ? (event.ctrlKey || event.metaKey ? 'pan' : 'orbit') : null
    // The left button is busy with something: that goes on.
    if (!mode || (event.button !== 0 && event.buttons & 1)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    this.canvas.focus({ preventScroll: true })
    this.canvas.setPointerCapture(event.pointerId)
    this.scene.halt()
    this.mode = mode
    this.button = event.button
    this.pointer = event.pointerId
    this.isDrag = false
    this.last.set(event.clientX, event.clientY)
    this.start.copy(this.last)
    this.canvas.style.cursor = CURSORS[mode]
    this.settle()
    const { target } = this.scene.controls
    if (mode === 'pan') this.pivot.copy(this.scene.pickTerrain(this.pointOf(event)) ?? target)
    else this.pivot.copy(this.seenMiddle() ?? target)
  }

  private readonly onMove = (event: PointerEvent) => {
    if (!this.mode) return
    event.stopImmediatePropagation()
    if (this.isLocked) return this.look(event.movementX, event.movementY)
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
    if (this.mode === 'orbit') this.turn(this.pivot, -x * SPEED, -y * SPEED)
    else if (this.mode === 'look') this.look(x, y)
    else if (this.mode === 'pan') this.pan(x, y)
    else this.scene.zoomAbout(this.pivot, -(x - y) * 0.006)
  }

  private get isLocked() {
    return document.pointerLockElement === this.canvas
  }

  /** The mouse stays where it is and only says how far it moved, so the edges of the screen don't end a turn. */
  private lock() {
    this.isLocking = true
    const failed = () => (this.isLocking = false)
    try {
      const request = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined
      request?.catch?.(failed)
    } catch {
      // Not allowed here: then it goes as far as the screen does.
      failed()
    }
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
    this.turn(this.scene.camera.position, -x * this.lookSpeed, -y * this.lookSpeed)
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
    if (mode === 'orbit' && !this.isDrag) this.events.altClick(event)
  }

  private readonly stop = () => {
    this.mode = null
    this.canvas.style.cursor = ''
    if (this.isLocked && !this.scene.walking) this.leave()
  }

  private leave() {
    this.isLeaving = true
    document.exitPointerLock()
  }

  private readonly onWheel = (event: WheelEvent) => {
    if (this.mode !== 'look') return
    event.preventDefault()
    event.stopImmediatePropagation()
    this.pace = Math.min(12, Math.max(0.08, this.pace * Math.exp(-Math.sign(event.deltaY) * 0.18)))
  }

  private pointOf(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  }

  /** Going around something out of sight would only confuse. */
  private seenMiddle() {
    const middle = this.events.middle()
    if (!middle) return null
    const { x, y } = middle.clone().project(this.scene.camera)
    const isAhead = middle.clone().sub(this.scene.camera.position).dot(this.scene.camera.getWorldDirection(this.ahead)) > 0
    return isAhead && Math.abs(x) < 1.2 && Math.abs(y) < 1.2 ? middle : null
  }

  /** What the camera looks at is the ground in the middle of the view. It moves along the line of sight, so nothing jumps. */
  settle() {
    const { camera } = this.scene
    const { target } = this.scene.controls
    const ground = this.scene.pickTerrain(new THREE.Vector2())
    const height = Math.max(5, Math.abs(this.heightAt(camera.position)))
    const far = Math.min(8000, Math.max(3.5, ground ? ground.distanceTo(camera.position) : Math.min(target.distanceTo(camera.position), height * 4)))
    target.copy(camera.position).addScaledVector(camera.getWorldDirection(this.ahead), far)
  }

  private heightAt({ x, y, z }: THREE.Vector3) {
    const { field } = this.scene
    return field ? y - Math.max(field.heightAt(x, -z), field.oceanLevel) : 50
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

  /** Every frame: flying with W A S D while looking around, and the arrow keys at any time. */
  private readonly update = (dt: number) => {
    const { camera, controls, keys } = this.scene
    const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0)
    const letter = this.isFlying ? 1 : 0
    const along = letter * (held('KeyW') - held('KeyS'))
    const flat = held('ArrowUp') - held('ArrowDown')
    const side = letter * (held('KeyD') - held('KeyA')) + held('ArrowRight') - held('ArrowLeft')
    const up = letter * (held('KeyE') - held('KeyQ'))
    const wanted = new THREE.Vector3()
    if (along || flat || side || up) {
      camera.getWorldDirection(this.ahead)
      this.right.crossVectors(this.ahead, UP).normalize()
      wanted.addScaledVector(this.ahead, along).addScaledVector(this.right, side).addScaledVector(UP, up)
      if (flat) wanted.addScaledVector(this.ahead.setY(0).normalize(), flat)
      const speed = Math.min(450, Math.max(12, Math.abs(this.heightAt(camera.position)) * 0.9)) * (held('ShiftLeft', 'ShiftRight') ? 4 : 1) * this.pace
      if (wanted.lengthSq()) wanted.normalize().multiplyScalar(speed)
      this.scene.halt()
    }
    // A short run-up and a soft stop.
    this.speed.lerp(wanted, 1 - Math.exp(-dt * 12))
    if (this.speed.lengthSq() < 0.01) {
      this.speed.set(0, 0, 0)
      return
    }
    const step = this.speed.clone().multiplyScalar(dt)
    camera.position.add(step)
    controls.target.add(step)
    this.settle()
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
