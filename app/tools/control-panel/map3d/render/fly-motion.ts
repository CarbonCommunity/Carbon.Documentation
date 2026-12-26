import type { Vector3 } from 'three'

/** How the camera flies. */
export interface FlySettings {
  /** Metres a second, wherever the camera is. */
  flySpeed: number
  /** Shift makes it this many times as fast. */
  flyBoost: number
  /** How much faster it gets each second of flying on, as a part of its speed. */
  flyGrowth: number
  /** It gets no more than this many times as fast by that. */
  flyGrowthMost: number
  /** About how long it takes to get to its speed and to stop again (s). */
  flyEase: number
  /** Of the mouse, 1 is as usual. */
  flyLook: number
  /** Pushing the mouse forward looks down. */
  flyInvert: boolean
  /** Degrees from the bottom of the view to its top. */
  flyFov: number
  /** Of the wheel, 1 is as usual. */
  zoomSpeed: number
}

export const FLYING: Readonly<FlySettings> = { flySpeed: 60, flyBoost: 4, flyGrowth: 0, flyGrowthMost: 8, flyEase: 0.25, flyLook: 1, flyInvert: false, flyFov: 60, zoomSpeed: 1 }
export const FLY_SPEEDS = { min: 1, max: 500 }

/** Three times this and there is only a twentieth left of a change in speed. */
const EASED = 3
/** How quickly it gets faster with Shift, or slower with Ctrl, as a part of what is left each second. */
const BOOST = 6
/** Ctrl makes it this part as fast, to get somewhere exactly. */
const SLOW = 0.1
/** One notch of the wheel. */
const NOTCH = 0.18

const left = (rate: number, dt: number) => Math.exp(-rate * dt)

/** How fast the camera flies. The same at any frame rate, and without a jerk when a key changes. */
export class FlyMotion {
  settings: FlySettings = { ...FLYING }
  private vx = 0
  private vy = 0
  private vz = 0
  /** By Shift or Ctrl. */
  private boost = 1
  /** By flying on. */
  private grown = 1

  get isMoving() {
    return this.vx !== 0 || this.vy !== 0 || this.vz !== 0
  }

  /** The wheel makes it faster or slower. */
  setPace({ deltaY, deltaMode }: WheelEvent) {
    // Touchpads send many small steps where a wheel sends one.
    const notches = deltaMode ? Math.sign(deltaY) : Math.min(1, Math.max(-1, deltaY / 100))
    const speed = this.settings.flySpeed * Math.exp(-notches * NOTCH)
    // The settings show it, so no more digits than people would type.
    this.settings.flySpeed = Math.min(FLY_SPEEDS.max, Math.max(FLY_SPEEDS.min, Number(speed.toFixed(speed < 20 ? 1 : 0))))
  }

  /** `way` is where the keys point, of any length, and becomes how far to go now. */
  update(dt: number, way: Vector3, isFast: boolean, isSlow = false) {
    const isAsked = way.lengthSq() > 0
    const { flySpeed, flyBoost, flyGrowth, flyGrowthMost, flyEase } = this.settings
    this.grown = isAsked ? Math.min(Math.max(1, flyGrowthMost), this.grown * (1 + flyGrowth) ** dt) : 1
    const boost = isSlow ? SLOW : isFast ? flyBoost : 1
    if (!this.isMoving) {
      this.boost = boost
      if (!isAsked) return
    }
    this.boost = boost + (this.boost - boost) * left(BOOST, dt)
    if (isAsked) way.setLength(flySpeed * this.boost * this.grown)
    const { x, y, z } = way
    const rate = EASED / Math.max(0.005, flyEase)
    const rest = left(rate, dt)
    // Not the speed at the end for all of the time, or slower computers would get somewhere else.
    const part = (1 - rest) / rate
    way.set(x * dt + (this.vx - x) * part, y * dt + (this.vy - y) * part, z * dt + (this.vz - z) * part)
    this.vx = x + (this.vx - x) * rest
    this.vy = y + (this.vy - y) * rest
    this.vz = z + (this.vz - z) * rest
    if (!isAsked && Math.hypot(this.vx, this.vy, this.vz) < 0.05) this.stop()
  }

  stop() {
    this.vx = this.vy = this.vz = 0
    this.grown = 1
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
