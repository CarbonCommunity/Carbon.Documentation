import * as THREE from 'three'

/** Places of the screen that are told apart. The depth is read from twice as many each way, so moving a little leaves no gaps between them. */
const WIDTH = 128
const HEIGHT = 72
const FINE = 2
const LEVELS = 5
/** What is closer than this (m) hides nothing and is never hidden: it moves by too fast. */
const NEAR = 1
/** Farther than anything. */
const OPEN = 1e9
/** So many answers of the graphics card can be on their way. */
const MOST_PENDING = 3
/** What is this many places next to the screen may be in it a frame later. */
const ASIDE = 6
/** Frames between two looks while the camera moves. What was seen is turned along in between. */
const MOVING_FRAMES = 2
/** While the camera stands still, frames between two looks, and that while nobody does anything either. */
const STILL_FRAMES = 4
const IDLE_FRAMES = 32

const FRAGMENT = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec2 unproject; // depth to distance
uniform float reversed;
out vec4 far;

/** The farthest there is in one place: only what is behind that is hidden for sure. */
float farthest(ivec2 place) {
  ivec2 size = textureSize(tDepth, 0);
  ivec2 from = place * size / ivec2(${WIDTH * FINE}, ${HEIGHT * FINE});
  ivec2 to = max(((place + 1) * size + ivec2(${WIDTH * FINE - 1}, ${HEIGHT * FINE - 1})) / ivec2(${WIDTH * FINE}, ${HEIGHT * FINE}), from + 1);
  ivec2 stride = max((to - from + 11) / 12, ivec2(1));
  float most = reversed > 0.5 ? 1.0 : 0.0;
  for (int y = from.y; y < to.y; y += stride.y) {
    for (int x = from.x; x < to.x; x += stride.x) {
      float depth = texelFetch(tDepth, min(ivec2(x, y), size - 1), 0).r;
      most = reversed > 0.5 ? min(most, depth) : max(most, depth);
    }
  }
  if (reversed > 0.5 ? most <= 0.0 : most >= 1.0) return ${OPEN.toExponential(1)};
  return abs(unproject.y) / max(abs(most + unproject.x), 1e-9);
}

void main() {
  ivec2 place = ivec2(gl_FragCoord.xy) * ${FINE};
  far = vec4(farthest(place), farthest(place + ivec2(1, 0)), farthest(place + ivec2(0, 1)), farthest(place + 1));
}`

/** The view a depth was drawn from. */
interface Look {
  sync: WebGLSync
  buffer: WebGLBuffer
  world: THREE.Matrix4
  /** How wide and high the view is at distance 1, to each side. */
  wide: number
  high: number
}

/**
 * Knows what is hidden behind something else, from how far away everything was in the last frames. The graphics card
 * answers a few frames late, so its answer is turned to how the camera looks now. Where that leaves a gap, something came
 * into view that nothing is known of, and there everything counts as visible.
 */
export class Occlusion {
  private readonly target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  private readonly material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: FRAGMENT,
    uniforms: { tDepth: { value: null }, unproject: { value: new THREE.Vector2() }, reversed: { value: 0 } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  private readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
  private readonly scene = new THREE.Scene()
  private readonly eye = new THREE.OrthographicCamera()
  private readonly gl: WebGL2RenderingContext
  private readonly isPossible: boolean

  private readonly pending: Look[] = []
  private readonly spare: Look[] = []
  /** The newest answer, and what it was seen from. */
  private readonly depths = new Float32Array(WIDTH * HEIGHT * FINE * FINE)
  private seen: Look | null = null
  /** The farthest there is in each place as the camera looks now, and that for ever larger places. */
  private readonly levels = Array.from({ length: LEVELS }, (_, i) => ({ width: Math.ceil(WIDTH / 2 ** i), height: Math.ceil(HEIGHT / 2 ** i), far: new Float32Array(Math.ceil(WIDTH / 2 ** i) * Math.ceil(HEIGHT / 2 ** i)) }))
  /** From the space of what is asked about to the screen. */
  private readonly toClip = new Float64Array(16)
  private reachX = 1
  private reachY = 1
  private readonly turn = new THREE.Matrix4()
  private readonly lastView = new THREE.Matrix4()
  private readonly view = new THREE.Matrix4()
  private hasNews = false
  private isLooking = false
  private still = 0
  private frame = 0

  isOn = true
  /** Around this place of the screen (-1 to 1) nothing is hidden, for whoever looks through what they hold there. */
  readonly peephole = new THREE.Vector2(Infinity, Infinity)

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.isPossible = !!this.gl.getExtension('EXT_color_buffer_float')
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  /** Something is known, so `hidesSphere` and `hidesBox` can be asked. */
  get isReady() {
    return this.isLooking
  }

  /** Call after the frame was drawn, with the depth of what is solid in it. */
  capture(camera: THREE.PerspectiveCamera, depth: THREE.Texture, isIdle: boolean) {
    if (!this.isOn || !this.isPossible) return
    // Not at the start of a frame: the graphics card is still busy with the last one then, and fetching anything waits for that.
    this.poll()
    this.frame++
    if (this.pending.length >= MOST_PENDING || (this.still ? this.still % (isIdle ? IDLE_FRAMES : STILL_FRAMES) : this.frame % MOVING_FRAMES)) return
    const { gl, renderer } = this
    const p = camera.projectionMatrix.elements
    const u = this.material.uniforms
    u.tDepth.value = depth
    u.reversed.value = camera.reversedDepth ? 1 : 0
    if (camera.reversedDepth) u.unproject.value.set(p[10], p[14])
    else u.unproject.value.set(-(1 - p[10]) / 2, p[14] / 2)
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.scene, this.eye)
    const look = this.spare.pop() ?? this.create()
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, look.buffer)
    gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.FLOAT, 0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    renderer.setRenderTarget(before)
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!sync) return void this.spare.push(look)
    look.sync = sync
    look.world.copy(camera.matrixWorld)
    look.wide = 1 / p[0]
    look.high = 1 / p[5]
    this.pending.push(look)
    gl.flush()
  }

  private create(): Look {
    const { gl } = this
    const buffer = gl.createBuffer()!
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
    gl.bufferData(gl.PIXEL_PACK_BUFFER, WIDTH * HEIGHT * 16, gl.STREAM_READ)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    return { sync: null as unknown as WebGLSync, buffer, world: new THREE.Matrix4(), wide: 1, high: 1 }
  }

  /** Takes in what the graphics card is done with. Only the newest counts. */
  private poll() {
    const { gl } = this
    if (gl.isContextLost()) return
    let newest: Look | null = null
    while (this.pending.length && gl.getSyncParameter(this.pending[0].sync, gl.SYNC_STATUS) === gl.SIGNALED) {
      const look = this.pending.shift()!
      gl.deleteSync(look.sync)
      if (newest) this.spare.push(newest)
      newest = look
    }
    if (!newest) return
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, newest.buffer)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.depths)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    if (this.seen) this.spare.push(this.seen)
    this.seen = newest
    this.hasNews = true
  }

  /**
   * Gets ready for a frame. `space` is where things are that will be asked about. Gives whether what is hidden may have changed.
   */
  look(camera: THREE.PerspectiveCamera, space: THREE.Matrix4) {
    const wasLooking = this.isLooking
    if (!this.isOn || !this.isPossible) {
      this.isLooking = false
      return wasLooking
    }
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const isStill = this.view.equals(this.lastView)
    this.still = isStill ? this.still + 1 : 0
    if (!this.seen || (isStill && !this.hasNews)) return false
    this.hasNews = false
    this.lastView.copy(this.view)
    this.turnDepths(this.seen)
    const e = this.turn.multiplyMatrices(this.view, space).elements
    this.toClip.set(e)
    this.reachX = Math.hypot(e[0], e[4], e[8])
    this.reachY = Math.hypot(e[1], e[5], e[9])
    this.isLooking = true
    return true
  }

  /** Puts everything that was seen to where it is on the screen now. */
  private turnDepths({ world, wide, high }: Look) {
    const { far } = this.levels[0]
    far.fill(0)
    const m = this.turn.multiplyMatrices(this.view, world).elements
    const { depths } = this
    // The same as a matrix times each point, but what stays the same along a row is only worked out once.
    const stepX = (m[0] * wide * 2) / (WIDTH * FINE)
    const stepY = (m[1] * wide * 2) / (WIDTH * FINE)
    const stepW = (m[3] * wide * 2) / (WIDTH * FINE)
    for (let row = 0; row < HEIGHT * FINE; row++) {
      const vy = (((row + 0.5) / (HEIGHT * FINE)) * 2 - 1) * high
      const vx = (1 / (WIDTH * FINE) - 1) * wide
      let dx = m[0] * vx + m[4] * vy - m[8]
      let dy = m[1] * vx + m[5] * vy - m[9]
      let dw = m[3] * vx + m[7] * vy - m[11]
      const first = (row >> 1) * WIDTH * 4 + (row & 1) * 2
      for (let i = 0; i < WIDTH * FINE; i++, dx += stepX, dy += stepY, dw += stepW) {
        const d = depths[first + (i >> 1) * 4 + (i & 1)]
        // The sky hides nothing, just like what isn't known.
        if (d >= OPEN) continue
        const w = d * dw + m[15]
        if (w <= 0) continue
        const half = 0.5 / w
        const px = ((d * dx + m[12]) * half + 0.5) * WIDTH
        const py = ((d * dy + m[13]) * half + 0.5) * HEIGHT
        if (!(px >= 0 && py >= 0 && px < WIDTH && py < HEIGHT)) continue
        const at = (py | 0) * WIDTH + (px | 0)
        const value = w < NEAR ? OPEN : w
        if (value > far[at]) far[at] = value
      }
    }
    for (let i = 0; i < far.length; i++) if (far[i] === 0) far[i] = OPEN
    this.openPeephole(far)
    for (let i = 1; i < LEVELS; i++) this.shrink(i)
  }

  private openPeephole(far: Float32Array) {
    const x = Math.floor((this.peephole.x * 0.5 + 0.5) * WIDTH)
    const y = Math.floor((this.peephole.y * 0.5 + 0.5) * HEIGHT)
    if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) far[y * WIDTH + x] = OPEN
  }

  private shrink(level: number) {
    const from = this.levels[level - 1]
    const to = this.levels[level]
    for (let y = 0; y < to.height; y++) {
      const low = y * 2 * from.width
      const high = Math.min(y * 2 + 1, from.height - 1) * from.width
      for (let x = 0; x < to.width; x++) {
        const left = x * 2
        const right = Math.min(left + 1, from.width - 1)
        to.far[y * to.width + x] = Math.max(from.far[low + left], from.far[low + right], from.far[high + left], from.far[high + right])
      }
    }
  }

  /** All of this ball is behind something, or next to the screen. */
  hidesSphere(x: number, y: number, z: number, r: number) {
    const m = this.toClip
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    const near = w - r
    if (near < NEAR) return w + r < 0
    const far = w + r
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12]
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13]
    const left = cx - this.reachX * r
    const right = cx + this.reachX * r
    const low = cy - this.reachY * r
    const high = cy + this.reachY * r
    return this.hides(left / (left < 0 ? near : far), low / (low < 0 ? near : far), right / (right > 0 ? near : far), high / (high > 0 ? near : far), near)
  }

  /** The same for a box, as least x, y, z and most x, y, z. */
  hidesBox(box: ArrayLike<number>) {
    const m = this.toClip
    let near = Infinity
    let left = Infinity
    let low = Infinity
    let right = -Infinity
    let high = -Infinity
    for (let i = 0; i < 8; i++) {
      const x = box[i & 1 ? 3 : 0]
      const y = box[i & 2 ? 4 : 1]
      const z = box[i & 4 ? 5 : 2]
      const w = m[3] * x + m[7] * y + m[11] * z + m[15]
      if (w < NEAR) return false
      const px = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w
      const py = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
      if (w < near) near = w
      if (px < left) left = px
      if (px > right) right = px
      if (py < low) low = py
      if (py > high) high = py
    }
    return this.hides(left, low, right, high, near)
  }

  /** `near` is the closest any of it comes. */
  private hides(left: number, low: number, right: number, high: number, near: number) {
    // One place more to each side, as those that were seen before aren't exactly where they are now.
    let x0 = Math.floor((left * 0.5 + 0.5) * WIDTH) - 1
    let y0 = Math.floor((low * 0.5 + 0.5) * HEIGHT) - 1
    let x1 = Math.floor((right * 0.5 + 0.5) * WIDTH) + 1
    let y1 = Math.floor((high * 0.5 + 0.5) * HEIGHT) + 1
    if (x1 < -ASIDE || y1 < -ASIDE || x0 >= WIDTH + ASIDE || y0 >= HEIGHT + ASIDE) return true
    if (x1 < 0 || y1 < 0 || x0 >= WIDTH || y0 >= HEIGHT) return false
    x0 = Math.max(x0, 0)
    y0 = Math.max(y0, 0)
    x1 = Math.min(x1, WIDTH - 1)
    y1 = Math.min(y1, HEIGHT - 1)
    let level = 0
    while (level < LEVELS - 1 && (x1 - x0 > 5 || y1 - y0 > 5)) {
      level++
      x0 >>= 1
      y0 >>= 1
      x1 >>= 1
      y1 >>= 1
    }
    const { width, far } = this.levels[level]
    const limit = near * 0.995 - 0.05
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (far[y * width + x] >= limit) return false
      }
    }
    return true
  }

  dispose() {
    const { gl } = this
    for (const { sync } of this.pending) gl.deleteSync(sync)
    for (const { buffer } of [...this.pending, ...this.spare, ...(this.seen ? [this.seen] : [])]) gl.deleteBuffer(buffer)
    this.pending.length = this.spare.length = 0
    this.seen = null
    this.isLooking = false
    this.target.dispose()
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
