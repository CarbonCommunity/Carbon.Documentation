/**
 * Where each frame's time goes, so a hitch can be traced to its cause: each phase of the frame
 * callback, worker replies handled between frames, everything else between frames (promise
 * continuations, garbage collection, the browser), and shader programs built while rendering.
 */

export interface FrameBreakdown {
  /** Time from the previous frame's start to this one's (ms). */
  interval: number
  /** Time inside the frame callback (ms). */
  cpu: number
  /** Per phase (ms). */
  phases: Record<string, number>
  /** Worker replies handled between frames (ms). */
  messages: number
  /** Programs created during the render call: compiled synchronously, the classic hitch. */
  programs: number
  /** Which shaders those were (three.js shader names). */
  shaders?: string[]
}

export interface ProfileReport {
  /** Averages over the window. */
  average: FrameBreakdown
  /** The window's longest frame, with what ran in it and between it and the next. */
  worst: FrameBreakdown | null
  /** Main-thread tasks over 50 ms in the window, frames included. */
  longTasks: number
  /** Slowest single queued job per priority in the window (ms). */
  slowestJob: number[]
  /** Shaders compiled during render in the window, by name, with counts. */
  lateShaders: Record<string, number>
  /** GPU time of the render call where the browser can measure it (ms). */
  gpu: { average: number; worst: number } | null
}

const empty = (): FrameBreakdown => ({ interval: 0, cpu: 0, phases: {}, messages: 0, programs: 0 })

class Profiler {
  private current = empty()
  private previous: FrameBreakdown | null = null
  private sum = empty()
  private frames = 0
  private worst: FrameBreakdown | null = null
  private frameStart = 0
  private lapStart = 0
  private betweenMessages = 0
  private longTasks = 0
  private slowest = [0, 0, 0]
  private lateShaders = new Map<string, number>()
  private observer: PerformanceObserver | null = null

  /** Starts counting long tasks, where the browser reports them. */
  start() {
    if (this.observer || !PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      return
    }
    this.observer = new PerformanceObserver((list) => {
      this.longTasks += list.getEntries().length
    })
    this.observer.observe({ type: 'longtask', buffered: false })
  }

  /** Start of a frame callback. */
  begin() {
    const now = performance.now()
    if (this.previous && this.frameStart > 0) {
      // The previous frame's interval ends now: it covers its own work and whatever ran after it.
      const finished = this.previous
      finished.interval = now - this.frameStart
      finished.messages = this.betweenMessages
      this.accumulate(finished)
    }
    this.betweenMessages = 0
    this.frameStart = now
    this.lapStart = now
    this.current = empty()
  }

  /** Charges the time since the last lap to a phase. */
  lap(phase: string) {
    const now = performance.now()
    this.current.phases[phase] = (this.current.phases[phase] ?? 0) + (now - this.lapStart)
    this.lapStart = now
  }

  programs(count: number, names: string[] = []) {
    this.current.programs += count
    if (names.length > 0) {
      ;(this.current.shaders ??= []).push(...names)
      for (const name of names) {
        this.lateShaders.set(name, (this.lateShaders.get(name) ?? 0) + 1)
      }
    }
  }

  /** End of the frame callback. */
  end() {
    this.current.cpu = performance.now() - this.frameStart
    this.previous = this.current
  }

  /** A worker reply was handled (outside the frame callback). */
  message(ms: number) {
    this.betweenMessages += ms
  }

  /** A queued job of this priority took this long. */
  job(priority: number, ms: number) {
    if (ms > this.slowest[priority]) {
      this.slowest[priority] = ms
    }
  }

  private accumulate(frame: FrameBreakdown) {
    this.frames++
    this.sum.interval += frame.interval
    this.sum.cpu += frame.cpu
    this.sum.messages += frame.messages
    this.sum.programs += frame.programs
    for (const key in frame.phases) {
      this.sum.phases[key] = (this.sum.phases[key] ?? 0) + frame.phases[key]
    }
    if (!this.worst || frame.interval > this.worst.interval) {
      this.worst = frame
    }
  }

  /** The window's numbers; starts a new window. */
  report(): ProfileReport {
    const n = Math.max(1, this.frames)
    const average: FrameBreakdown = {
      interval: this.sum.interval / n,
      cpu: this.sum.cpu / n,
      messages: this.sum.messages / n,
      programs: this.sum.programs,
      phases: Object.fromEntries(Object.entries(this.sum.phases).map(([k, v]) => [k, v / n])),
    }
    const report: ProfileReport = { average, worst: this.worst, longTasks: this.longTasks, slowestJob: this.slowest, lateShaders: Object.fromEntries(this.lateShaders), gpu: null }
    this.sum = empty()
    this.frames = 0
    this.worst = null
    this.longTasks = 0
    this.slowest = [0, 0, 0]
    this.lateShaders = new Map()
    return report
  }

  stop() {
    this.observer?.disconnect()
    this.observer = null
    this.previous = null
    this.report()
  }
}

/** One per page: worker replies arrive outside any scene, so they report here directly. */
export const frameProfiler = new Profiler()

export function emptyProfile(): ProfileReport {
  return { average: empty(), worst: null, longTasks: 0, slowestJob: [0, 0, 0], lateShaders: {}, gpu: null }
}

/**
 * GPU time of the frame's render via EXT_disjoint_timer_query_webgl2, where the browser exposes it:
 * tells a GPU-bound frame rate from a CPU-bound one. Results arrive a few frames late.
 */
export class GpuTimer {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
  private readonly free: WebGLQuery[] = []
  private readonly pending: WebGLQuery[] = []
  private active: WebGLQuery | null = null
  private total = 0
  private count = 0
  private max = 0
  private latest: number | null = null

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  }

  begin() {
    if (!this.ext || this.active || this.pending.length > 4) {
      return
    }
    const query = this.free.pop() ?? this.gl.createQuery()
    if (!query) {
      return
    }
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query)
    this.active = query
  }

  end() {
    if (!this.ext) {
      return
    }
    if (this.active) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
      this.pending.push(this.active)
      this.active = null
    }
    // Also when none was started, as too many waiting is what keeps new ones from starting.
    this.poll()
  }

  private poll() {
    const gl = this.gl
    while (this.pending.length > 0) {
      const query = this.pending[0]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        break
      }
      if (!gl.getParameter(this.ext!.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
        this.total += ms
        this.count++
        this.max = Math.max(this.max, ms)
        this.latest = ms
      }
      this.pending.shift()
      this.free.push(query)
    }
  }

  /** The newest frame that is known, once. Null when nothing came in. */
  takeLatest() {
    const { latest } = this
    this.latest = null
    return latest
  }

  /** The window's numbers; starts a new window. */
  take(): { average: number; worst: number } | null {
    if (!this.ext || this.count === 0) {
      return null
    }
    const result = { average: this.total / this.count, worst: this.max }
    this.total = 0
    this.count = 0
    this.max = 0
    return result
  }

  dispose() {
    for (const query of [...this.free, ...this.pending]) {
      this.gl.deleteQuery(query)
    }
    this.free.length = 0
    this.pending.length = 0
  }
}
