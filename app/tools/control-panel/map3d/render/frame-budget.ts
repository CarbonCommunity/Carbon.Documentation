import { frameProfiler } from '../../../rust-files/render/frame-profiler'

/**
 * Frames a queue may wait with work while the budget is spent before it gets one job anyway, so
 * nothing starves. Only then does a frame go over its budget.
 */
export const STARVE_FRAMES = 4

/** Kinds of main-thread work, in the order they get the frame's time. */
export const WorkPriority = {
  /** Shader program setup for content about to show (the GPU driver compiles in the background). */
  Compile: 0,
  /** New geometry going into the scene: what makes objects appear. */
  Geometry: 1,
  /** Texture uploads: objects already draw with placeholders, textures catch up after. */
  Texture: 2,
} as const
export type WorkPriority = (typeof WorkPriority)[keyof typeof WorkPriority]

interface Job {
  run: () => void
}

/**
 * One time budget per frame for all main-thread streaming work: queued jobs (shader setup, scene
 * insertion, texture uploads) and the per-frame builders (roads, grass) share it, so together they
 * never take more than the budget, however much is loading. Each queue makes at least one step per
 * frame, so nothing starves.
 */
export class FrameBudget {
  private readonly queues: Job[][] = [[], [], []]
  private readonly waited = [0, 0, 0]
  private disposed = false
  private frameStart = 0
  private frameLimit = 0
  /** Time spent on queued jobs this frame (ms), for the frame stats. */
  spent = 0

  schedule<T>(priority: WorkPriority, fn: () => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.disposed) {
        reject(new Error('Frame budget disposed'))
        return
      }
      this.queues[priority].push({
        run: () => {
          try {
            resolve(fn())
          } catch (ex) {
            reject(ex)
          }
        },
      })
    })
  }

  get queued() {
    return this.queues[0].length + this.queues[1].length + this.queues[2].length
  }

  /** Starts the frame's budget (ms). */
  beginFrame(limitMs: number) {
    this.frameStart = performance.now()
    this.frameLimit = limitMs
    this.spent = 0
  }

  /** What is left of this frame's budget (ms). */
  timeLeft() {
    return Math.max(0, this.frameLimit - (performance.now() - this.frameStart))
  }

  /**
   * Runs queued jobs of these priorities, highest first, while the frame's budget lasts. A queue
   * that has waited STARVE_FRAMES frames gets one job even when the budget is spent.
   */
  run(...priorities: WorkPriority[]) {
    const start = performance.now()
    for (const priority of priorities) {
      const queue = this.queues[priority]
      let i = 0
      while (i < queue.length) {
        if (this.timeLeft() <= 0 && (i > 0 || this.waited[priority] < STARVE_FRAMES)) {
          break
        }
        const jobStart = performance.now()
        queue[i++].run()
        frameProfiler.job(priority, performance.now() - jobStart)
      }
      queue.splice(0, i)
      this.waited[priority] = queue.length > 0 && i === 0 ? this.waited[priority] + 1 : 0
    }
    this.spent += performance.now() - start
  }

  dispose() {
    this.disposed = true
    for (const queue of this.queues) {
      queue.length = 0
    }
  }
}
