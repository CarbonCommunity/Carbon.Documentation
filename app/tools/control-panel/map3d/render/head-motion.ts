import type { Movement } from './player-motion'

/** How far the head goes with a way of moving: metres, and radians to the side. */
interface Sway {
  up: number
  side: number
  roll: number
}

const STILL: Sway = { up: 0, side: 0, roll: 0 }
const WALK: Sway = { up: 0.014, side: 0.009, roll: 0.0032 }
const RUN: Sway = { up: 0.03, side: 0.015, roll: 0.0065 }
const CROUCH: Sway = { up: 0.011, side: 0.014, roll: 0.006 }
const CLIMB: Sway = { up: 0.013, side: 0.012, roll: 0.011 }
const SWIM: Sway = { up: 0.022, side: 0.008, roll: 0.012 }
const WALK_SPEED = 2.8
const RUN_SPEED = 5.5
const CROUCH_SPEED = 1.7
const CLIMB_SPEED = 0.85
/** Seconds two steps take, for as long as there is no body to go by. */
const PACE = { walk: 0.76, run: 0.62, crouch: 1.05, climb: 1.1, swim: 2.4 }
/** The head is lowest this far after a foot came down, as a part of two steps. */
const LATE = 0.08
/** Slower than this nobody takes steps (m/s). */
const LEAST = 0.5
/** Off the ground for less than this is only the next stair (s). */
const IN_AIR = 0.12
const LANDED = 0.3
/** Radians the view nods for each metre the knees give. */
const NOD = 0.22

const TURN = Math.PI * 2
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))
const towards = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (part: number) => part - Math.round(part)

/**
 * How the head moves with the steps of someone on foot. It only moves the picture: where they stand, what they bump
 * into and where the feet of their body are stays the same. The steps are those of the body, so both go together.
 */
export class HeadMotion {
  /** To the right and up (m), and turned to the side and down (radians). */
  side = 0
  up = 0
  roll = 0
  nod = 0
  /** A foot came down: the left one or the right one. */
  onStep: ((isLeft: boolean, move: Movement) => void) | null = null
  onLand: ((move: Movement) => void) | null = null
  /** From 0 to 1 through two steps, beginning with the left foot on the ground. */
  private phase = 0
  private readonly sway: Sway = { ...STILL }
  private airTime = 0

  reset() {
    this.phase = this.airTime = this.side = this.up = this.roll = this.nod = 0
    Object.assign(this.sway, STILL)
  }

  /** `step` is where the body is in its two steps, or null without one. `dip` is how far the knees give (m), `amount` from 0 to 1 how much of all this people want. */
  update(dt: number, move: Movement | null, step: number | null, dip: number, amount: number) {
    const speed = move ? Math.hypot(move.vx, move.vz) : 0
    const isOnFeet = !!move && !move.isSwimming && !move.isOnLadder && !move.isJumping && move.airTime < IN_AIR
    const climbs = move?.isOnLadder ? Math.min(1, Math.abs(move.vy) / CLIMB_SPEED) : 0
    /** Between two ways of moving, how much of it all, and how long two steps take. */
    let [from, to, between, part, pace] = [STILL, STILL, 0, 0, PACE.walk]
    if (move?.isSwimming) [from, to, part, pace] = [SWIM, SWIM, lerp(0.5, 1, speed / WALK_SPEED), PACE.swim]
    else if (climbs > 0.1) [from, to, part, pace] = [CLIMB, CLIMB, climbs, PACE.climb]
    else if (isOnFeet && speed > LEAST) {
      if (move.isDucking) [from, to, part, pace] = [CROUCH, CROUCH, speed / CROUCH_SPEED, PACE.crouch]
      else {
        between = Math.max(0, (speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED))
        ;[from, to, part, pace] = [WALK, RUN, speed / WALK_SPEED, lerp(PACE.walk, PACE.run, between)]
      }
    }
    const { sway } = this
    const isStill = sway.up < 0.0005
    const k = towards(part ? 6 : 9, dt)
    for (const key of ['up', 'side', 'roll'] as const) sway[key] += (lerp(from[key], to[key], between) * Math.min(1, part) - sway[key]) * k

    const before = this.phase
    let ahead = dt / pace
    if (step !== null && part && from !== SWIM) {
      // Never back, or a step would be heard twice. From standing it begins right where the body does.
      const off = wrap(step - this.phase - ahead)
      if (isStill) this.phase += ahead + off
      else ahead = Math.max(0, ahead + off * towards(14, dt))
    }
    if (!isStill || step === null) this.phase += ahead
    if (isOnFeet && speed > LEAST && Math.floor(this.phase * 2) !== Math.floor(before * 2) && (!isStill || step === null)) this.onStep?.(Math.floor(this.phase * 2) % 2 === 0, move)
    this.phase -= Math.floor(this.phase)

    if (move && this.airTime > LANDED && move.airTime === 0 && !move.isSwimming && !move.isOnLadder) this.onLand?.(move)
    this.airTime = move?.airTime ?? 0

    this.up = -Math.cos((this.phase - LATE) * 2 * TURN) * sway.up * amount - dip * (1 - amount)
    this.side = -Math.sin(this.phase * TURN) * sway.side * amount
    this.roll = Math.sin(this.phase * TURN) * sway.roll * amount
    this.nod = dip * NOD * amount
  }
}
