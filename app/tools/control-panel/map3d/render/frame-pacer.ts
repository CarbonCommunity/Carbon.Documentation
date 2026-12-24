/** Sizes the 3D picture can have, as a part of the canvas's own. */
const SCALES = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.5]
/**
 * What is left out when drawing takes the processor too long. First what only shows a few pixels in the background
 * (`least`: how high the square is that it has to fill, as a part of the picture), then how far away small things show.
 */
const LEVELS = [
  { least: 0, reach: 1 },
  { least: 0.012, reach: 1 },
  { least: 0.023, reach: 1 },
  { least: 0.023, reach: 0.8 },
  { least: 0.036, reach: 0.65 },
  { least: 0.036, reach: 0.5 },
]
/** The processor is what holds frames up when it works this part of one, and has room for more below that. */
const BUSY = 0.8
const EASY = 0.65
/** Things come back only after this long (ms). */
const LEVEL_WAIT = 5000
/** Frames looked at before anything is decided, and those left out after a change: their times come in late. */
const WINDOW = 24
const SETTLE = 8
/** Frames this much longer than wanted are late. */
const LATE = 1.15
/** The graphics card is what holds frames up when it works this part of one, and gets this much to do then. */
const FULL = 0.8
const WANTED = 0.72
/** The picture gets sharper again only after this long (ms), or it would go back and forth. */
const RISE_WAIT = 1500
/** A smaller picture that saves less than this part of what it should doesn't help: it isn't pixels that take the time. */
const WORTH = 0.3
/** Nor does one that frames don't come sooner with. */
const SOONER = 0.95
/** It isn't tried again for this long (ms), and twice as long each time it didn't help. */
const HOLD = 15_000
const HOLD_MOST = 240_000
/** Without timings of the graphics card: how much shorter frames have to get to show it helped, and when to try a sharper picture (ms). */
const HELPED = 0.95
/** And how often in a row frames have to be late, as one hiccup says nothing about the graphics card. */
const LATE_WINDOWS = 3
const BLIND_WAIT = 6000

/** This long after the last sign of anyone (ms), when nothing happens either, fewer frames are drawn, at least this long apart. */
const REST_AFTER = 5000
const REST_FRAME = 1000 / 30

/** Time for loading in a frame (ms): while nothing moves, while the map opens, and the least there is in flight. */
const WORK_STILL = 5
const WORK_OPENING = 8
const WORK_LEAST = 1
const WORK_MOVING = 4
/** Left over in every frame for the browser (ms). */
const SPARE = 1.6

const SIGNS = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focus'] as const

/**
 * Keeps frames coming evenly. It says how much of a frame loading may take, how large the 3D picture is drawn when the
 * graphics card can't keep up and how far small things show when the processor can't, and leaves frames out while nobody would notice.
 */
export class FramePacer {
  /** Frames a second to get to. 0 always draws the full picture, and more than the screen shows means all it shows. */
  goal = 0
  /** The picture's size as a part of the canvas's own. */
  scale = 1
  /** Which of LEVELS it is at. */
  private level = 0

  private sign = performance.now()
  private ticked = 0
  private drawn = 0
  /** Between two frames of the screen (ms), as far as could be seen yet. */
  private screen = 1000 / 60
  private readonly ticks: number[] = []
  private isResting = false

  private frames = -SETTLE
  private late = 0
  private cpu = 0
  /** Of that, for loading. */
  private loading = 0
  private gpu = 0
  private measured = 0
  /** Time of a frame that isn't loading, lately. */
  private other = 4
  private changed = 0
  private heldUntil = 0
  private hold = HOLD
  private levelChanged = 0
  /** What there was before the picture got smaller, until it is clear whether that helped. */
  private before: { step: number; time: number; interval: number; isMeasured: boolean } | null = null
  private isOpening = false
  private lateWindows = 0

  constructor(private readonly onScale: () => void) {
    for (const name of SIGNS) window.addEventListener(name, this.wake, { passive: true, capture: true })
  }

  /** How far away small things show, as a part of what the settings say. */
  get reach() {
    return LEVELS[this.level].reach
  }

  /** How high the square is that something in the background has to fill, as a part of the picture. */
  get least() {
    return LEVELS[this.level].least
  }

  /** Something happens that has to show right away. */
  readonly wake = () => {
    this.sign = performance.now()
  }

  /** How long nobody did anything and nothing happened (ms). */
  idle(now: number) {
    return now - this.sign
  }

  /** Call for every frame the browser offers. False leaves it out. `isBusy`: something moves or loads. */
  isDue(now: number, isBusy: boolean) {
    this.watchScreen(now)
    if (isBusy) this.sign = now
    this.isResting = now - this.sign > REST_AFTER
    if (this.isResting && now - this.drawn < REST_FRAME - this.screen / 2) return false
    this.drawn = now
    return true
  }

  private watchScreen(now: number) {
    const time = now - this.ticked
    this.ticked = now
    if (time > 2 && time < 40) this.ticks.push(time)
    if (this.ticks.length < 60) return
    this.ticks.sort((a, b) => a - b)
    // The page can be on another screen by now.
    this.screen = Math.min(this.screen * 1.03, Math.max(4, this.ticks[6]))
    this.ticks.length = 0
  }

  private get wanted() {
    return Math.max(this.screen, 1000 / (this.goal || 60))
  }

  /** How long loading may take this frame (ms). */
  work(isMoving: boolean, isOpening: boolean) {
    this.isOpening = isOpening
    if (isOpening) return WORK_OPENING
    if (!isMoving) return WORK_STILL
    return Math.min(WORK_MOVING, Math.max(WORK_LEAST, this.wanted - SPARE - this.other))
  }

  /** Call after each frame: since the last one, in the frame, for loading, and on the graphics card if that is known (ms). */
  add(interval: number, cpu: number, work: number, gpu: number | null) {
    this.other += (cpu - work - this.other) * 0.1
    if (!this.goal) {
      if (this.scale < 1) this.change(0)
      this.level = 0
      return
    }
    // Long pauses say nothing of how fast it could go.
    if (this.isOpening || this.isResting || interval > 200 || ++this.frames <= 0) return
    this.late += interval
    this.cpu += cpu
    this.loading += work
    if (gpu !== null) {
      this.gpu += gpu
      this.measured++
    }
    if (this.frames >= WINDOW) this.decide()
  }

  private decide() {
    const { wanted, frames, measured } = this
    const now = performance.now()
    const time = this.late / frames
    const isLate = time > wanted * LATE
    this.lateWindows = isLate ? this.lateWindows + 1 : 0
    const gpu = measured ? this.gpu / measured : null
    const cpu = this.cpu / frames
    // Loading takes what is left over, and ends by itself.
    const drawing = cpu - this.loading / frames
    const step = SCALES.indexOf(this.scale)
    const { before } = this
    this.frames = this.late = this.cpu = this.loading = this.gpu = this.measured = 0
    this.before = null
    if (before && before.isMeasured === (gpu !== null)) {
      const saving = 1 - (this.scale / SCALES[before.step]) ** 2
      if ((gpu ?? time) > before.time * (gpu === null ? HELPED : 1 - saving * WORTH) || (isLate && time > before.interval * SOONER)) {
        this.heldUntil = now + this.hold
        this.hold = Math.min(HOLD_MOST, this.hold * 2)
        this.change(before.step)
        return
      }
      this.hold = HOLD
    }
    const isBusy = isLate && drawing > wanted * BUSY
    if (isBusy ? this.level < LEVELS.length - 1 : this.level > 0 && !isLate && drawing < wanted * EASY && now - this.levelChanged > LEVEL_WAIT) {
      this.level += isBusy ? 1 : -1
      this.levelChanged = now
      this.frames = -SETTLE
      return
    }
    // The graphics card waits for the processor then, and fewer pixels only make the picture worse.
    if (isBusy) return
    if (isLate && now > this.heldUntil && step < SCALES.length - 1) {
      if (gpu === null) {
        if (cpu < wanted * 0.6 && this.lateWindows >= LATE_WINDOWS) {
          this.before = { step, time, interval: time, isMeasured: false }
          this.change(step + 1)
        }
      } else if (gpu > wanted * FULL) {
        const fitting = this.scale * Math.sqrt((wanted * WANTED) / gpu)
        const next = SCALES.findIndex((x) => x <= fitting)
        this.before = { step, time: gpu, interval: time, isMeasured: true }
        this.change(Math.max(step + 1, next < 0 ? SCALES.length - 1 : next))
      }
      return
    }
    if (step === 0) return
    const canRise = gpu === null ? !isLate && now - this.changed > BLIND_WAIT : gpu * (SCALES[step - 1] / this.scale) ** 2 < wanted * WANTED && now - this.changed > RISE_WAIT
    if (canRise) this.change(step - 1)
  }

  private change(step: number) {
    this.scale = SCALES[step]
    this.changed = performance.now()
    this.lateWindows = 0
    this.frames = -SETTLE
    this.late = this.cpu = this.loading = this.gpu = this.measured = 0
    this.onScale()
  }

  dispose() {
    for (const name of SIGNS) window.removeEventListener(name, this.wake, { capture: true })
  }
}
