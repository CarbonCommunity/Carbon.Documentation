import type { Movement } from './player-motion'
import { ScreenShake } from './screen-shake'

/** What the game moves the things in someone's hands by (its ViewmodelBob, m). Its speeds, 9 and 13 a second, are two steps of its walk and its run. */
const WALK = 0.005
const RUN = 0.02
/** Nothing in the game's files says how much this is in the water. */
const SWIM = 0.01
const WALK_SPEED = 2.8
const RUN_SPEED = 5.5
const CROUCH_SPEED = 1.7
const CLIMB_SPEED = 0.85
/** Seconds two steps take, for as long as there is no body to go by. */
const PACE = { walk: 0.7, run: 0.48, crouch: 1.13, climb: 1.1, swim: 2.4 }
/** Slower than this nobody takes steps (m/s). */
const LEAST = 0.5
/** Off the ground for less than this is only the next stair (s). */
const IN_AIR = 0.12
const LANDED = 0.3

const TURN = Math.PI * 2
/** Waves that make up the way of a head: one, two and three in two steps. */
export const HEAD_WAVES = 3
/** Up and to the right, a cosine and a sine for each wave. Highest while a foot passes the other. */
const PLAIN = Float32Array.from([0, 0, -0.7, -0.7, 0, 0, 0, -0.6, 0, 0, 0, 0])

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))
const towards = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (part: number) => part - Math.round(part)

/**
 * How the head moves with the steps of someone on foot: the way it goes in the game's own walk, run and crouch, as far
 * as the game moves things in their hands, and what it does when they jump and land. It never tilts. It only moves the picture: where they stand, what they bump
 * into and where the feet of their body are stays the same.
 */
export class HeadMotion {
  /** To the right and up (m). */
  side = 0
  up = 0
  /** Looks down by this (radians), and sees this much more (degrees). */
  nod = 0
  fov = 0
  /** A foot came down: the left one or the right one. */
  onStep: ((isLeft: boolean, move: Movement) => void) | null = null
  onLand: ((move: Movement) => void) | null = null
  /** From 0 to 1 through two steps, beginning with the left foot on the ground. */
  private phase = 0
  private far = 0
  private readonly way = PLAIN.slice()
  private airTime = 0
  private wasJumping = false
  private readonly shake = new ScreenShake()

  reset() {
    this.phase = this.airTime = this.side = this.up = this.far = this.nod = this.fov = 0
    this.wasJumping = false
    this.shake.stop()
  }

  /** `step` is where the body is in its two steps and `way` how its head goes, or null without one. `amount` is how much of it all this person wants. */
  update(dt: number, move: Movement | null, step: number | null, way: Float32Array | null, amount: number) {
    const speed = move ? Math.hypot(move.vx, move.vz) : 0
    const isOnFeet = !!move && !move.isSwimming && !move.isOnLadder && !move.isJumping && move.airTime < IN_AIR
    const climbs = move?.isOnLadder ? Math.min(1, Math.abs(move.vy) / CLIMB_SPEED) : 0
    let [far, pace] = [0, PACE.walk]
    if (move?.isSwimming) [far, pace] = [SWIM * lerp(0.5, 1, speed / WALK_SPEED), PACE.swim]
    else if (climbs > 0.1) [far, pace] = [WALK * climbs, PACE.climb]
    else if (isOnFeet && speed > LEAST) {
      const runs = (speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)
      if (move.isDucking) [far, pace] = [WALK * Math.min(1, speed / CROUCH_SPEED), PACE.crouch]
      else [far, pace] = [lerp(WALK, RUN, runs) * Math.min(1, speed / WALK_SPEED), lerp(PACE.walk, PACE.run, runs)]
    }
    const isStill = this.far < 0.0002
    this.far += (far - this.far) * towards(far ? 6 : 9, dt)
    // Someone who starts walking begins in the way of this walk, not of the last one.
    const to = (!move?.isSwimming && way) || PLAIN
    if (far) for (let i = 0; i < to.length; i++) this.way[i] += (to[i] - this.way[i]) * (isStill ? 1 : towards(10, dt))

    const before = this.phase
    let ahead = dt / pace
    if (step !== null && far && !move?.isSwimming) {
      // Never back, or a step would be heard twice. From standing it begins right where the body does.
      const off = wrap(step - this.phase - ahead)
      if (isStill) this.phase += ahead + off
      else ahead = Math.max(0, ahead + off * towards(14, dt))
    }
    if (!isStill || step === null) this.phase += ahead
    if (isOnFeet && speed > LEAST && Math.floor(this.phase * 2) !== Math.floor(before * 2) && (!isStill || step === null)) this.onStep?.(Math.floor(this.phase * 2) % 2 === 0, move)
    this.phase -= Math.floor(this.phase)

    if (move && this.airTime > LANDED && move.airTime === 0 && !move.isSwimming && !move.isOnLadder) {
      this.onLand?.(move)
      this.shake.land()
    }
    this.airTime = move?.airTime ?? 0
    if (move?.isJumping && !this.wasJumping) this.shake.jump()
    this.wasJumping = !!move?.isJumping
    this.shake.update(dt)

    this.up = this.side = 0
    for (let wave = 1; wave <= HEAD_WAVES; wave++) {
      const [cos, sin, i] = [Math.cos(this.phase * wave * TURN), Math.sin(this.phase * wave * TURN), (wave - 1) * 2]
      this.up += this.way[i] * cos + this.way[i + 1] * sin
      this.side += this.way[HEAD_WAVES * 2 + i] * cos + this.way[HEAD_WAVES * 2 + i + 1] * sin
    }
    this.up = (this.up * this.far + this.shake.up) * amount
    this.side = (this.side * this.far + this.shake.side) * amount
    this.nod = this.shake.nod * amount * (Math.PI / 180)
    this.fov = this.shake.fov * amount
  }
}
