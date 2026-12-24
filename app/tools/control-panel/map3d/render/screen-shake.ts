/** Time, value and slope of the points of a curve, all from 0 to 1 through the effect. */
type Curve = [time: number, value: number, slope: number][]

/** The game's screen_jump and screen_land. They only differ in how far the view nods. */
const NOD_TIME = 0.6
const JUMP_NOD: Curve = [[-0.004, -0.058, 81.116], [0.55, 2.362, -12.305], [0.997, -0.037, 1.588]]
const LAND_NOD: Curve = [[-0.004, -0.058, 48.772], [0.558, 0.227, -1.238], [0.997, -0.037, 1.588]]
const BOUNCE_TIME = 0.3
const BOUNCE: Curve = [[-0.004, 0.335, 0], [0.997, -0.006, 0]]
const BOUNCE_SPEED: Curve = [[-0.214, 2.167, -0.679], [1.004, 0.575, -0.727]]
const FOV_TIME = 0.3
const FOV: Curve = [[0, 0, -40.207], [0.899, 0.004, -4.546]]

function at(curve: Curve, time: number) {
  const next = curve.findIndex((x) => x[0] > time)
  if (next < 1) return curve.at(next)![1]
  const [[t0, v0, s0], [t1, v1, s1]] = [curve[next - 1], curve[next]]
  const long = t1 - t0
  const t = (time - t0) / long
  const [t2, t3] = [t * t, t * t * t]
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * long * s0 + (3 * t2 - 2 * t3) * v1 + (t3 - t2) * long * s1
}

/** What the game does with the view when someone jumps, and when they land. */
export class ScreenShake {
  /** To the right and up (m), down (degrees), and on top of the field of view (degrees). */
  side = 0
  up = 0
  nod = 0
  fov = 0
  private playing: { nod: Curve; time: number; bounce: number }[] = []

  jump() {
    this.play(JUMP_NOD)
  }

  land() {
    this.play(LAND_NOD)
  }

  stop() {
    this.playing = []
    this.side = this.up = this.nod = this.fov = 0
  }

  private play(nod: Curve) {
    // The bounce begins anywhere, so no two are the same.
    this.playing.push({ nod, time: 0, bounce: Math.random() * 1000 })
  }

  update(dt: number) {
    this.side = this.up = this.nod = this.fov = 0
    if (!this.playing.length) return
    for (const x of this.playing) {
      x.time += dt
      if (x.time <= NOD_TIME) this.nod += at(x.nod, x.time / NOD_TIME)
      if (x.time <= FOV_TIME) this.fov += at(FOV, x.time / FOV_TIME)
      if (x.time > BOUNCE_TIME) continue
      x.bounce += dt * at(BOUNCE_SPEED, x.time / BOUNCE_TIME)
      const far = at(BOUNCE, x.time / BOUNCE_TIME) * 0.1
      this.side += Math.sin(x.bounce * 20) * far
      this.up += Math.cos(x.bounce * 25) * far
    }
    this.playing = this.playing.filter((x) => x.time <= NOD_TIME)
  }
}
