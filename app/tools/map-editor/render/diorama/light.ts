import * as THREE from 'three'

/** One whole day (seconds). */
const DAY = 260
/** Where a day starts: the sun is up and still low, so hills throw long shadows. */
const MORNING = 0.085

type Rgb = [number, number, number]
interface Mood {
  /** How high the sun is, from -1 to 1. */
  at: number
  sun: Rgb
  around: Rgb
  horizon: Rgb
  zenith: Rgb
}
/** From deep night to midday. Between two of them everything flows. */
const MOODS: Mood[] = [
  { at: -0.24, sun: [0.3, 0.42, 0.72], around: [0.05, 0.075, 0.14], horizon: [0.028, 0.05, 0.09], zenith: [0.006, 0.012, 0.03] },
  { at: -0.1, sun: [0, 0, 0], around: [0.1, 0.12, 0.21], horizon: [0.17, 0.12, 0.17], zenith: [0.02, 0.035, 0.085] },
  { at: 0.02, sun: [0.7, 0.24, 0.08], around: [0.19, 0.18, 0.25], horizon: [0.62, 0.3, 0.19], zenith: [0.06, 0.1, 0.2] },
  { at: 0.17, sun: [2.05, 1.2, 0.62], around: [0.26, 0.27, 0.33], horizon: [0.58, 0.44, 0.34], zenith: [0.08, 0.17, 0.3] },
  { at: 0.5, sun: [2.3, 1.95, 1.5], around: [0.29, 0.36, 0.43], horizon: [0.4, 0.5, 0.55], zenith: [0.07, 0.19, 0.34] },
  { at: 1, sun: [2.35, 2.12, 1.75], around: [0.3, 0.38, 0.45], horizon: [0.38, 0.5, 0.56], zenith: [0.06, 0.18, 0.34] },
]
const PARTS = ['sun', 'around', 'horizon', 'zenith'] as const

/** What every part of the model is lit by, and the haze it fades into. */
export class Light {
  readonly uniforms = {
    toSun: { value: new THREE.Vector3(0, 1, 0) },
    sun: { value: new THREE.Vector3() },
    around: { value: new THREE.Vector3() },
    horizon: { value: new THREE.Vector3() },
    zenith: { value: new THREE.Vector3() },
    night: { value: 0 },
    time: { value: 0 },
    far: { value: 200 },
  }

  update(seconds: number) {
    const { uniforms } = this
    uniforms.time.value = seconds
    const day = (MORNING + seconds / DAY) % 1
    // Nights pass faster than days.
    const angle = day < 0.62 ? (day / 0.62) * Math.PI : Math.PI + ((day - 0.62) / 0.38) * Math.PI
    const height = Math.sin(angle)
    // Below this the moon takes over, from the other side.
    const side = height < -0.1 ? -1 : 1
    uniforms.toSun.value.set(Math.cos(angle) * side, Math.max(0.12, Math.abs(height) * 0.8), 0.42).normalize()
    const next = Math.max(1, MOODS.findIndex((x) => x.at >= height))
    const from = MOODS[next - 1]
    const to = MOODS[next]
    const part = Math.min(1, Math.max(0, (height - from.at) / (to.at - from.at)))
    for (const key of PARTS) uniforms[key].value.set(from[key][0] + (to[key][0] - from[key][0]) * part, from[key][1] + (to[key][1] - from[key][1]) * part, from[key][2] + (to[key][2] - from[key][2]) * part)
    uniforms.night.value = Math.min(1, Math.max(0, (0.06 - height) / 0.18))
  }
}

/** At the top of every shader that ends up on screen. */
export const LIT = /* glsl */ `
uniform vec3 toSun; uniform vec3 sun; uniform vec3 around; uniform vec3 horizon; uniform vec3 zenith;
uniform float night; uniform float time; uniform float far;
vec3 skyAt(vec3 way) {
  float glow = pow(max(dot(way, toSun), 0.0), 10.0);
  return mix(horizon, zenith, smoothstep(-0.02, 0.42, way.y)) + sun * glow * 0.12;
}
vec3 finish(vec3 color, vec3 world) {
  vec3 way = world - cameraPosition;
  float away = length(way) / far;
  color = mix(color, skyAt(way / (away * far)), 1.0 - exp(-away * away * away));
  color = color * (2.51 * color + 0.03) / (color * (2.43 * color + 0.59) + 0.14);
  return pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));
}`
