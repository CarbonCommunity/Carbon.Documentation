import * as THREE from 'three'

/**
 * How Rust grades its picture in each biome: the values of its own post processing volumes. The game uses
 * Unity's post processing with a custom filmic curve, so the same steps run here (see COMPOSITE in
 * post-processing.ts).
 */
interface GradingProfile {
  temperature: number
  tint: number
  contrast: number
  saturation: number
  /** Toe strength and length, then shoulder strength, length and angle. */
  curve: [number, number, number, number, number]
  /** Trackball values: colour, then offset. */
  lift: [number, number, number, number]
  gamma: [number, number, number, number]
}

/** Arid, temperate, tundra, arctic, jungle: the order of the biome map. */
const PROFILES: GradingProfile[] = [
  { temperature: 1, tint: 0, contrast: 4, saturation: 10, curve: [0.01, 0.2, 0.3, 1.4, 1], lift: [1, 1, 1, 0.00907], gamma: [1, 0.9202, 0.9064, -0.00907] },
  { temperature: 9, tint: 0, contrast: 2, saturation: 6, curve: [0.01, 0.2, 0.4, 1.5, 1], lift: [0.9988, 0.9936, 1, 0.0089], gamma: [1, 0.8954, 0.8819, 0] },
  { temperature: -2, tint: 0, contrast: 4, saturation: 8, curve: [0.01, 0.2, 0.4, 1.8, 1], lift: [1, 1, 1, 0.00907], gamma: [0.9798, 0.9439, 1, 0] },
  { temperature: -10, tint: 4, contrast: 4, saturation: 10, curve: [0.01, 0.2, 0.4, 2, 1], lift: [1, 1, 1, 0.0089], gamma: [0.8989, 1, 0.9923, 0.0534] },
  { temperature: 0, tint: 0, contrast: 4, saturation: 10, curve: [0, 0.2, 0.4, 1.5, 1], lift: [1, 1, 1, 0.00907], gamma: [1, 0.9967, 0.8579, -0.0545] },
]

/** Turns the scene's light levels into the ones Rust's grading expects. */
export const EXPOSURE = 1.42
/** Samples of the curve; they are spread by the square root, so the dark end gets more. */
const CURVE_SIZE = 256
/**
 * How much of the volumes' colour shifts is kept. In the game they balance a bluer light than there is here,
 * and in full they turn shade brown and purple.
 */
const TRACKBALL = 0.35
/** Blended biomes differ too little to see below this. */
const SAME = 0.004

export interface Grading {
  /** Per LMS channel. */
  whiteBalance: THREE.Vector3
  contrast: number
  saturation: number
  lift: THREE.Vector3
  inverseGamma: THREE.Vector3
  /** The filmic curve, and the brightness its end stands for. */
  curve: THREE.DataTexture
  curveEnd: number
}

/** White balance factors, as Unity works them out. */
function whiteBalance(temperature: number, tint: number, out: THREE.Vector3) {
  const t1 = temperature / 60
  const t2 = tint / 60
  const x = 0.31271 - t1 * (t1 < 0 ? 0.1 : 0.05)
  const y = 2.87 * x - 3 * x * x - 0.27509507 + t2 * 0.05
  const X = x / y
  const Z = (1 - x - y) / y
  const l = 0.7328 * X + 0.4296 - 0.1624 * Z
  const m = -0.7036 * X + 1.6975 + 0.0061 * Z
  const s = 0.003 * X + 0.0136 + 0.9834 * Z
  return out.set(0.949237 / l, 1.03542 / m, 1.08728 / s)
}

/** Everything a shader needs to give its light the game's grading, as sRGB. */
export const GRADING_GLSL = /* glsl */ `
uniform sampler2D tCurve;
uniform float curveEnd;
uniform float exposure;
uniform vec3 whiteBalance;
uniform float contrast;
uniform float saturation;
uniform vec3 lift;
uniform vec3 inverseGamma;
const mat3 TO_LMS = mat3(vec3(0.390405, 0.0708416, 0.0231082), vec3(0.549941, 0.963172, 0.128021), vec3(0.00892632, 0.00135775, 0.936245));
const mat3 FROM_LMS = mat3(vec3(2.85847, -0.210182, -0.0418120), vec3(-1.62879, 1.15820, -0.118169), vec3(-0.0248910, 0.000324281, 1.06867));

vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 graded(vec3 hdr) {
  hdr = 0.18 * exp2(log2(max(hdr * exposure, vec3(1e-6)) / 0.18) * contrast);
  hdr = FROM_LMS * (TO_LMS * hdr * whiteBalance);
  hdr = pow(max(hdr + lift, 0.0), inverseGamma);
  hdr = max(mix(vec3(dot(hdr, vec3(0.2126, 0.7152, 0.0722))), hdr, saturation), 0.0);
  vec3 at = sqrt(clamp(hdr / curveEnd, 0.0, 1.0)) * (255.0 / 256.0) + 0.5 / 256.0;
  vec3 color = vec3(texture2D(tCurve, vec2(at.r, 0.5)).r, texture2D(tCurve, vec2(at.g, 0.5)).r, texture2D(tCurve, vec2(at.b, 0.5)).r);
  return toSRGB(clamp(color, 0.0, 1.0));
}`

const luminance = (c: number[]) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722

/** John Hable's filmic curve: a toe, a straight part and a shoulder, each a power function. */
function filmicCurve([toeStrength, toeLength, shoulderStrength, shoulderLength, shoulderAngle]: number[]) {
  const x0 = Math.pow(toeLength, 2.2) * 0.5
  const y0 = (1 - toeStrength) * x0
  const left = 1 - y0
  const y1 = y0 + (1 - shoulderStrength) * left
  const x1 = x0 + (y1 - y0)
  const extra = Math.pow(2, shoulderLength) - 1
  const white = x0 + left + extra
  const overX = white * 2 * shoulderAngle * shoulderLength
  const overY = 0.5 * shoulderAngle * shoulderLength
  const inverseWhite = 1 / white
  const nx0 = x0 * inverseWhite
  const nx1 = x1 * inverseWhite
  const slope = nx1 - nx0 === 0 ? 1 : (y1 - y0) / (nx1 - nx0)
  const power = (x: number, y: number, m: number) => {
    const b = (m * x) / Math.max(y, 1e-6)
    return { lnA: Math.log(Math.max(y, 1e-6)) - b * Math.log(Math.max(x, 1e-6)), b }
  }
  const toeCurve = power(nx0, y0, slope)
  const endX = 1 + overX
  const endY = 1 + overY
  const shoulderCurve = power(endX - nx1, endY - y1, slope)
  const raw = (x: number) => {
    const n = x * inverseWhite
    if (n < nx0) {
      return n > 0 ? Math.exp(toeCurve.lnA + toeCurve.b * Math.log(n)) : 0
    }
    if (n < nx1) {
      return y0 + slope * (n - nx0)
    }
    const back = endX - n
    return endY - (back > 0 ? Math.exp(shoulderCurve.lnA + shoulderCurve.b * Math.log(back)) : 0)
  }
  const scale = 1 / raw(white)
  return { end: white, at: (x: number) => raw(x) * scale }
}

/** Blends the biomes' gradings by how much of each is around the camera. */
export class BiomeGrading implements Grading {
  readonly whiteBalance = new THREE.Vector3(1, 1, 1)
  contrast = 1
  saturation = 1
  readonly lift = new THREE.Vector3()
  readonly inverseGamma = new THREE.Vector3(1, 1, 1)
  readonly curve: THREE.DataTexture
  curveEnd = 1
  private readonly shown = [-1, 0, 0, 0, 0]

  constructor() {
    this.curve = new THREE.DataTexture(new Uint16Array(CURVE_SIZE), CURVE_SIZE, 1, THREE.RedFormat, THREE.HalfFloatType)
    this.curve.minFilter = this.curve.magFilter = THREE.LinearFilter
    this.set([0, 1, 0, 0, 0])
  }

  /** Weights add up to 1. */
  set(weights: number[]) {
    if (this.shown.every((shown, i) => Math.abs(shown - weights[i]) < SAME)) {
      return
    }
    weights.forEach((weight, i) => (this.shown[i] = weight))
    const mix = (of: (profile: GradingProfile) => number) => PROFILES.reduce((sum, profile, i) => sum + of(profile) * weights[i], 0)
    whiteBalance(mix((p) => p.temperature), mix((p) => p.tint), this.whiteBalance)
    this.contrast = 1 + mix((p) => p.contrast) / 100
    this.saturation = 1 + mix((p) => p.saturation) / 100
    const lift = [0, 1, 2, 3].map((i) => mix((p) => p.lift[i]))
    const gamma = [0, 1, 2, 3].map((i) => mix((p) => p.gamma[i]))
    const liftLuma = luminance(lift)
    const gammaLuma = luminance(gamma)
    const offset = (i: number) => (lift[i] - liftLuma) * TRACKBALL + lift[3]
    this.lift.set(offset(0), offset(1), offset(2))
    const inverse = (i: number) => 1 / Math.max((gamma[i] - gammaLuma) * TRACKBALL + gamma[3] + 1, 1e-3)
    this.inverseGamma.set(inverse(0), inverse(1), inverse(2))
    const curve = filmicCurve([0, 1, 2, 3, 4].map((i) => mix((p) => p.curve[i])))
    this.curveEnd = curve.end
    const data = this.curve.image.data as Uint16Array
    for (let i = 0; i < CURVE_SIZE; i++) {
      const x = i / (CURVE_SIZE - 1)
      data[i] = THREE.DataUtils.toHalfFloat(curve.at(x * x * curve.end))
    }
    this.curve.needsUpdate = true
  }

  dispose() {
    this.curve.dispose()
  }
}
