import type { Vector3 } from 'three'

/** Metres a second for each metre above the ground, and the least and most of it. */
const BY_HEIGHT = 0.9
const LEAST = 12
const MOST = 450
const FAST = 4
/** How quickly the camera gets to its speed and stops again, as a part of what is left each second. */
const RUN_UP = 12
/** The same for how fast it wants to go. A ridge or a cliff below isn't a reason to jerk, but coming down it has to slow in time. */
const CALMER = 2
const SLOWER = 6
const BOOST = 6
/** One notch of the wheel. */
const NOTCH = 0.18

const left = (rate: number, dt: number) => Math.exp(-rate * dt)

/** How fast the camera flies. The same at any frame rate, and without a jerk when the ground below or a key changes. */
export class FlyMotion {
  /** The wheel makes it faster or slower. */
  pace = 1
  private vx = 0
  private vy = 0
  private vz = 0
  /** By the height, and by Shift. */
  private cruise = LEAST
  private boost = 1

  get isMoving() {
    return this.vx !== 0 || this.vy !== 0 || this.vz !== 0
  }

  setPace({ deltaY, deltaMode }: WheelEvent) {
    // Touchpads send many small steps where a wheel sends one.
    const notches = deltaMode ? Math.sign(deltaY) : Math.min(1, Math.max(-1, deltaY / 100))
    this.pace = Math.min(12, Math.max(0.08, this.pace * Math.exp(-notches * NOTCH)))
  }

  /** `way` is where the keys point, of any length, and becomes how far to go now. */
  update(dt: number, way: Vector3, height: number, isFast: boolean) {
    const wanted = Math.min(MOST, Math.max(LEAST, Math.abs(height) * BY_HEIGHT))
    const isAsked = way.lengthSq() > 0
    if (!this.isMoving) {
      this.cruise = wanted
      this.boost = isFast ? FAST : 1
      if (!isAsked) return
    }
    this.cruise = wanted * (this.cruise / wanted) ** left(wanted < this.cruise ? SLOWER : CALMER, dt)
    const boost = isFast ? FAST : 1
    this.boost = boost + (this.boost - boost) * left(BOOST, dt)
    if (isAsked) way.setLength(this.cruise * this.boost * this.pace)
    const { x, y, z } = way
    const rest = left(RUN_UP, dt)
    // Not the speed at the end for all of the time, or slower computers would get somewhere else.
    const part = (1 - rest) / RUN_UP
    way.set(x * dt + (this.vx - x) * part, y * dt + (this.vy - y) * part, z * dt + (this.vz - z) * part)
    this.vx = x + (this.vx - x) * rest
    this.vy = y + (this.vy - y) * rest
    this.vz = z + (this.vz - z) * rest
    if (!isAsked && Math.hypot(this.vx, this.vy, this.vz) < 0.05) this.stop()
  }

  stop() {
    this.vx = this.vy = this.vz = 0
  }
}

/** Slower than this a drag had stopped already (pixels a second). */
const RELEASED = 90
const FLICK = 1600
const FADE = 11

/** Goes on a little after a drag ends in a move, and slows down. A drag that rested first stays where it is. */
export class Glide {
  x = 0
  y = 0
  private vx = 0
  private vy = 0
  private movedX = 0
  private movedY = 0
  isOn = false

  /** The mouse moved this far. */
  drag(x: number, y: number) {
    this.movedX += x
    this.movedY += y
  }

  /** Every frame while the mouse is held. */
  measure(dt: number) {
    const k = 1 - left(22, dt)
    this.vx += (this.movedX / dt - this.vx) * k
    this.vy += (this.movedY / dt - this.vy) * k
    this.movedX = this.movedY = 0
  }

  release() {
    const speed = Math.hypot(this.vx, this.vy)
    this.isOn = speed > RELEASED && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const most = Math.min(1, FLICK / (speed || 1))
    this.vx *= most
    this.vy *= most
  }

  stop() {
    this.isOn = false
    this.vx = this.vy = this.movedX = this.movedY = 0
  }

  /** Every frame after that: `x` and `y` are how far to go. */
  update(dt: number) {
    const rest = left(FADE, dt)
    this.x = (this.vx * (1 - rest)) / FADE
    this.y = (this.vy * (1 - rest)) / FADE
    this.vx *= rest
    this.vy *= rest
    if (Math.hypot(this.vx, this.vy) < 5) this.stop()
  }
}
