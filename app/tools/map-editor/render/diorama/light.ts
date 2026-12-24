import * as THREE from 'three'
import { BiomeGrading, EXPOSURE, GRADING_GLSL } from '../../../control-panel/map3d/render/grading'
import { skyAt } from '../../../control-panel/map3d/world/places'

/** Hours that pass in a second. Nights are over sooner. */
const BY_DAY = 0.05
const BY_NIGHT = 0.2
/** At most this many when it has to be another time soon. */
const FASTEST = 5
/** What a surface gives back of the editor's sun at noon. */
const SUNLIGHT = 9.2 / Math.PI

const { lerp, smoothstep } = THREE.MathUtils
const color = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b)
const NOON = { zenith: color(0.105, 0.21, 0.47), horizon: color(0.52, 0.79, 1.08) }
const DUSK = { zenith: color(0.1, 0.16, 0.36), horizon: color(0.98, 0.6, 0.38) }
/** Lighter than in the game, or there would be nothing to see here. */
const NIGHT = { zenith: color(0.012, 0.02, 0.044), horizon: color(0.03, 0.046, 0.088) }
const MOONLIGHT = color(0.2, 0.27, 0.43)
const FILL = color(0.55, 0.74, 1)
const GROUND = color(0.38, 0.37, 0.28)

/** The light and the colors of the editor's own sky, for every part of the model. */
export class Light {
  /** From 0 to 24. The morning sun is low enough to give the land its shape. */
  hour = 8.2
  private readonly grading = new BiomeGrading()
  readonly uniforms = {
    toSun: { value: new THREE.Vector3(0, 1, 0) },
    sun: { value: new THREE.Color() },
    sky: { value: new THREE.Color() },
    bounce: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    zenith: { value: new THREE.Color() },
    night: { value: 0 },
    time: { value: 0 },
    far: { value: 200 },
    exposure: { value: EXPOSURE },
    tCurve: { value: this.grading.curve },
    curveEnd: { value: this.grading.curveEnd },
    whiteBalance: { value: this.grading.whiteBalance },
    contrast: { value: this.grading.contrast },
    saturation: { value: this.grading.saturation },
    lift: { value: this.grading.lift },
    inverseGamma: { value: this.grading.inverseGamma },
  }

  /** Lets time pass, or moves on to an hour. */
  update(time: number, seconds: number, wanted?: number) {
    const { uniforms } = this
    uniforms.time.value = time
    const isDay = this.hour > 5.6 && this.hour < 18.6
    if (wanted === undefined) this.hour = (this.hour + seconds * (isDay ? BY_DAY : BY_NIGHT)) % 24
    else {
      // The short way there.
      const left = ((wanted - this.hour + 36) % 24) - 12
      this.hour = (this.hour + Math.sign(left) * Math.min(Math.abs(left) * seconds * 1.6, seconds * FASTEST) + 24) % 24
    }

    // The same steps as in the editor's sky.
    const { sun, moon } = skyAt(this.hour)
    const height = sun[1] / Math.hypot(...sun)
    const day = smoothstep(height, -0.08, 0.12)
    const sunset = (1 - smoothstep(height, 0, 0.38)) * smoothstep(height, -0.12, 0.02)
    const up = Math.max(0, height)
    const from = day > 0.02 ? sun : moon
    // The scene has north the other way around.
    uniforms.toSun.value.set(from[0], Math.max(0.08, from[1]), -from[2]).normalize()
    if (day > 0.02) uniforms.sun.value.setRGB(1, 0.62 + 0.346 * Math.min(1, up * 3), 0.38 + 0.556 * Math.min(1, up * 2.5)).multiplyScalar(SUNLIGHT * day)
    else uniforms.sun.value.copy(MOONLIGHT).multiplyScalar(smoothstep(moon[1], -0.05, 0.2))
    const zenith = uniforms.zenith.value.copy(NOON.zenith).lerp(DUSK.zenith, sunset).lerp(NIGHT.zenith, 1 - day)
    const horizon = uniforms.horizon.value.copy(NOON.horizon).lerp(DUSK.horizon, sunset).lerp(NIGHT.horizon, 1 - day)
    const { r, g, b } = uniforms.sun.value
    const glow = (0.18 * up) / SUNLIGHT
    const share = 1.3 - 0.55 * day
    const fill = (2.4 - 0.8 * day) / Math.PI
    const { sky, bounce } = uniforms
    sky.value.copy(zenith).lerp(FILL, 0.5 * day).multiplyScalar(fill)
    sky.value.r += (zenith.r * 0.8 + horizon.r * 0.16 + r * glow) * share
    sky.value.g += (zenith.g * 0.8 + horizon.g * 0.16 + g * glow) * share
    sky.value.b += (zenith.b * 0.8 + horizon.b * 0.16 + b * glow) * share
    bounce.value.copy(GROUND).multiplyScalar((0.25 + 0.4 * day) * (0.35 + 0.65 * Math.min(1, up * 2.2)) * (share + fill) * lerp(0.12, 1, day))
    uniforms.night.value = 1 - smoothstep(height, -0.12, 0.06)
  }

  dispose() {
    this.grading.dispose()
  }
}

/** At the top of every shader that ends up on screen. */
export const LIT = /* glsl */ `
uniform vec3 toSun; uniform vec3 sun; uniform vec3 sky; uniform vec3 bounce; uniform vec3 horizon; uniform vec3 zenith;
uniform float night; uniform float time; uniform float far;
${GRADING_GLSL}
vec3 around(vec3 normal) { return mix(bounce, sky, normal.y * 0.5 + 0.5); }
vec3 skyAt(vec3 way) {
  float s = max(dot(way, toSun), 0.0);
  return mix(horizon * 0.8, zenith, pow(clamp(way.y, 0.0, 1.0), 0.42)) + sun * (pow(s, 6.0) * 0.03 + pow(s, 90.0) * 0.12) * (1.0 - night);
}
vec3 finish(vec3 color, vec3 world) {
  vec3 way = world - cameraPosition;
  // From the square, as Windows needs a quarter of a second to compile this with the length.
  float away = dot(way, way) / (far * far);
  float haze = 0.035 + 0.8 * (1.0 - exp(-pow(away, 1.5)));
  return graded(mix(color, skyAt(normalize(way)), haze));
}`
