import * as THREE from 'three'

/** Shifts within a pixel, in the order that covers it evenly soonest. */
const SHIFTS = 16

function halton(index: number, base: number) {
  let value = 0
  for (let part = 1 / base, i = index; i > 0; i = Math.floor(i / base), part /= base) value += part * (i % base)
  return value
}

/**
 * Mixes the picture with the ones before it. Every frame sees the scene from a slightly different spot within its
 * pixels, so together they have far more detail than one. What was somewhere else before is fetched from there, and
 * what no longer fits to its surroundings is pulled back to them, or moving things would leave a trail.
 *
 * The finished picture is always as large as the canvas. Where the scene was drawn smaller, each of its pixels says
 * most about the place it was taken at, and the frames together still fill in all of them.
 */
const RESOLVE_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tHistory;
uniform sampler2D tDepth;
uniform mat4 toLast;
uniform vec2 shift;
/** What the scene was drawn at, and what comes out. */
uniform vec2 size;
uniform vec2 fullSize;
uniform float reversed;
uniform float hasHistory;
varying vec2 vUv;

// Bright pixels count less, or a single one would flicker through all the frames it is in.
vec3 pack(vec3 c) {
  c = min(max(c, 0.0), 4000.0);
  c /= 1.0 + max(c.r, max(c.g, c.b));
  return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
}
vec3 unpack(vec3 c) {
  vec3 rgb = max(vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z), 0.0);
  return rgb / max(1.0 - max(rgb.r, max(rgb.g, rgb.b)), 1e-4);
}

// Catmull-Rom in five reads: plain smoothing would make the picture softer with every frame the camera moves.
vec3 historyAt(vec2 uv) {
  vec2 at = uv * fullSize;
  vec2 middle = floor(at - 0.5) + 0.5;
  vec2 f = at - middle;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (middle - 1.0) / fullSize;
  vec2 p3 = (middle + 2.0) / fullSize;
  vec2 p12 = (middle + w2 / w12) / fullSize;
  vec4 sum = vec4(pack(texture2D(tHistory, vec2(p12.x, p0.y)).rgb), 1.0) * w12.x * w0.y;
  sum += vec4(pack(texture2D(tHistory, vec2(p0.x, p12.y)).rgb), 1.0) * w0.x * w12.y;
  sum += vec4(pack(texture2D(tHistory, p12).rgb), 1.0) * w12.x * w12.y;
  sum += vec4(pack(texture2D(tHistory, vec2(p3.x, p12.y)).rgb), 1.0) * w3.x * w12.y;
  sum += vec4(pack(texture2D(tHistory, vec2(p12.x, p3.y)).rgb), 1.0) * w12.x * w3.y;
  return sum.rgb / sum.a;
}

void main() {
  vec2 texel = 1.0 / size;
  bool isSmaller = size.x < fullSize.x;
  // The pixel of the scene that was taken closest to this place.
  vec2 at = isSmaller ? (floor((vUv + shift) * size) + 0.5) * texel : vUv;
  vec2 off = (at - shift - vUv) * fullSize;
  float trust = isSmaller ? mix(0.12, 1.0, exp(-2.0 * dot(off, off))) : 1.0;
  // Where in the scene's pixels this place is, away from the middle of that one.
  vec2 inside = (vUv + shift - at) * size;
  vec4 blend = vec4(0.0);
  vec3 now = vec3(0.0);
  vec3 sum = vec3(0.0);
  vec3 squares = vec3(0.0);
  vec3 low = vec3(1e3);
  vec3 high = vec3(-1e3);
  // An edge moves along with what is in front.
  vec2 front = at;
  float nearest = reversed > 0.5 ? -1.0 : 2.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = at + vec2(x, y) * texel;
      vec3 c = pack(texture2D(tScene, uv).rgb);
      if (x == 0 && y == 0) now = c;
      vec2 away = vec2(x, y) - inside;
      blend += vec4(c, 1.0) * exp(-2.3 * dot(away, away));
      sum += c;
      squares += c * c;
      low = min(low, c);
      high = max(high, c);
      float depth = texture2D(tDepth, uv).r;
      if (reversed > 0.5 ? depth > nearest : depth < nearest) {
        nearest = depth;
        front = uv;
      }
    }
  }
  vec4 before = toLast * vec4(front * 2.0 - 1.0, reversed > 0.5 ? nearest : nearest * 2.0 - 1.0, 1.0);
  vec2 moved = before.xy / before.w * 0.5 + 0.5 - (front - shift);
  vec2 uv = vUv + moved;
  if (hasHistory < 0.5 || before.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
    gl_FragColor = vec4(isSmaller ? texture2D(tScene, vUv + shift).rgb : unpack(now), 1.0);
    return;
  }
  vec3 mean = sum / 9.0;
  vec3 spread = sqrt(max(squares / 9.0 - mean * mean, 0.0)) * 1.25;
  low = max(low, mean - spread);
  high = min(high, mean + spread);
  vec3 last = historyAt(uv);
  vec3 middle = (low + high) * 0.5;
  vec3 half_ = (high - low) * 0.5 + 1e-4;
  vec3 far = abs((last - middle) / half_);
  float most = max(far.x, max(far.y, far.z));
  if (most > 1.0) last = middle + (last - middle) / most;
  // The faster it goes by, the less of the past helps.
  float speed = length(moved * fullSize);
  if (isSmaller) {
    // Nor is there time to fill in every pixel then, so the large ones are blended into each other instead.
    float isFast = clamp(max(speed / 2.0, (most - 1.0) * 0.5), 0.0, 1.0);
    now = mix(now, blend.rgb / blend.a, isFast);
    trust = mix(trust, 1.0, isFast * 0.6);
  }
  gl_FragColor = vec4(unpack(mix(last, now, mix(0.08, 0.2, clamp(speed / 24.0, 0.0, 1.0)) * trust)), 1.0);
}`

export class TemporalSmoothing {
  readonly material: THREE.ShaderMaterial
  private targets = [0, 1].map(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    target.texture.generateMipmaps = false
    return target
  })
  private readonly projection = new THREE.Matrix4()
  private readonly worldToClip = new THREE.Matrix4()
  private readonly lastWorldToClip = new THREE.Matrix4()
  private hasHistory = false
  private index = 0
  private isShifted = false

  constructor(scene: THREE.WebGLRenderTarget) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: RESOLVE_FRAGMENT,
      uniforms: {
        tScene: { value: scene.texture },
        tHistory: { value: null },
        tDepth: { value: scene.depthTexture },
        toLast: { value: new THREE.Matrix4() },
        shift: { value: new THREE.Vector2() },
        size: { value: new THREE.Vector2(1, 1) },
        fullSize: { value: new THREE.Vector2(1, 1) },
        reversed: { value: 0 },
        hasHistory: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  }

  /** The size of the scene, and that of the canvas. What was gathered so far stays while only the first one changes. */
  setSize(width: number, height: number, fullWidth: number, fullHeight: number) {
    const { size, fullSize } = this.material.uniforms
    size.value.set(width, height)
    if (fullSize.value.x === fullWidth && fullSize.value.y === fullHeight) return
    fullSize.value.set(fullWidth, fullHeight)
    this.targets.forEach((target) => target.setSize(fullWidth, fullHeight))
    this.hasHistory = false
  }

  /** Moves the picture within its pixels, until `restore`. */
  shift(camera: THREE.PerspectiveCamera) {
    this.projection.copy(camera.projectionMatrix)
    this.worldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.index = (this.index % SHIFTS) + 1
    const u = this.material.uniforms
    u.shift.value.set((halton(this.index, 2) - 0.5) / u.size.value.x, (halton(this.index, 3) - 0.5) / u.size.value.y)
    camera.projectionMatrix.elements[8] -= u.shift.value.x * 2
    camera.projectionMatrix.elements[9] -= u.shift.value.y * 2
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    this.isShifted = true
  }

  restore(camera: THREE.PerspectiveCamera) {
    if (!this.isShifted) return
    camera.projectionMatrix.copy(this.projection)
    camera.projectionMatrixInverse.copy(this.projection).invert()
    this.isShifted = false
  }

  /** Draws the smoothed picture and gives it back. Null when this frame wasn't shifted. */
  resolve(camera: THREE.PerspectiveCamera, draw: (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) => void): THREE.Texture | null {
    if (!this.isShifted) {
      this.hasHistory = false
      return null
    }
    const [last, next] = this.targets
    const u = this.material.uniforms
    u.tHistory.value = last.texture
    u.reversed.value = camera.reversedDepth ? 1 : 0
    u.hasHistory.value = this.hasHistory ? 1 : 0
    u.toLast.value.copy(this.lastWorldToClip).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
    draw(this.material, next)
    this.targets = [next, last]
    this.lastWorldToClip.copy(this.worldToClip)
    this.hasHistory = true
    return next.texture
  }

  dispose() {
    this.targets.forEach((target) => target.dispose())
    this.material.dispose()
  }
}
