import * as THREE from 'three'
import { FOG_VALUES, installAtmosphere } from './atmosphere'
import { type CloudLight, VolumetricClouds } from './clouds'
import { ambientLeft, isSunless, setLowSun, VolumeType } from './environment-volumes'
import { BiomeGrading } from './grading'
import { CLOUD_NOISE, drawNoise } from './noise-texture'
import type { VolumetricInput } from './post-processing'
import type { ShadowView } from './prop-renderer'
import type { MovingShadows } from './moving-shadows'
import { SHADOW_RATIO, useShadowTiles } from './shadow-tiles'
import type { WaterLighting } from './water-renderer'

/** The sun at noon: sunlit dirt, sand and grass come out as bright as in the game. */
const SUNLIGHT = 9.2
/** What is left of the sky's light with the sun low. */
const LOW_SKY = 0.4
/** What the haze in the air catches of it. */
const HAZE_SHARE = 0.72

installAtmosphere()

/** Sizes of the box shadows are drawn in (half its width, m): small close to the ground, wide from above. In the middle they're finer (see shadow-tiles). */
const SHADOW_RADII = [140, 200, 300, 450, 700, 1000]
const SHADOW_MAP = 4096
/** How far shadows reach along the light, both ways (m): with a low sun, ground at the edge of them is that far off. */
const SHADOW_REACH = 6000
/** The box moves along once the camera's focus is this far off its middle (part of its size). */
const SHADOW_SLACK = 0.06
/** While content comes in, its shadows follow this often (ms). */
const SHADOW_NEWS = 300
/** But all of them are drawn again after this long, also when the same things cast them: leaves get their holes with their textures. */
const SHADOW_LATE = 2500
/** While the land is being changed, all of them are drawn again after this many frames, which is longer on slow computers. At least SHADOW_NEWS and at most SHADOW_LATE apart. */
const SHADOW_FRAMES = 10
const SKY_RADIUS = 40000
const ORIGIN = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/** Unity (left-handed) direction → three.js (the scene root mirrors Z). */
export function unityToThree(v: THREE.Vector3, out = new THREE.Vector3()) {
  return out.set(v.x, v.y, -v.z)
}

/** Biome weights at a point: arid, temperate, tundra, arctic, jungle (TerrainBiome channel order). */
export type BiomeSampler = (x: number, z: number, out: number[]) => boolean

interface FogProfile {
  /** Colour the haze leans towards in this biome. */
  tint: THREE.Color
  /** How far it leans (0 = the sky's own horizon colour). */
  tintAmount: number
  /** Multipliers on the distance fog and on the valley (height) fog. */
  distance: number
  height: number
  /** Mist between the trees: how thick it is on the ground (per metre). Seen from low down only. */
  mist: number
}

/** Mild per-biome haze: dusty in the desert, clean in temperate, cold and murky up north, humid in the jungle. */
/**
 * Sunlit ground seen from below the horizon, per biome (arid, temperate, tundra, arctic, jungle): the
 * bounce that shaded faces and metal reflect, like Rust's reflection probes capturing the terrain.
 * Snow bounces far more light than grass, which is why a fixed brown left arctic bases dark.
 */
const GROUND_BOUNCE: [number, number, number][] = [
  [0.55, 0.46, 0.34],
  [0.38, 0.37, 0.28],
  [0.42, 0.38, 0.31],
  [0.82, 0.86, 0.94],
  [0.3, 0.34, 0.22],
]

const FOG_PROFILES: FogProfile[] = [
  { tint: new THREE.Color(1.0, 0.82, 0.62), tintAmount: 0.38, distance: 1.15, height: 0.8, mist: 0 }, // arid
  { tint: new THREE.Color(0.8, 0.88, 1.0), tintAmount: 0.0, distance: 1.0, height: 1.0, mist: 0 }, // temperate
  { tint: new THREE.Color(0.78, 0.84, 0.9), tintAmount: 0.3, distance: 1.3, height: 1.4, mist: 0 }, // tundra
  { tint: new THREE.Color(0.9, 0.95, 1.05), tintAmount: 0.5, distance: 1.65, height: 1.9, mist: 0 }, // arctic
  { tint: new THREE.Color(0.72, 0.86, 0.76), tintAmount: 0.32, distance: 1.45, height: 2.1, mist: 0.005 }, // jungle
]

const BASE_HEIGHT_FOG = 0.00008
const HEIGHT_FALLOFF = 1 / 85

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // As far away as it gets, so it only fills what nothing else covered.
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = 0.0;
#else
  gl_Position.z = gl_Position.w;
#endif
}`

/** Clouds, for the sky and for the water that mirrors them. Needs a time uniform. */
export const CLOUD_GLSL = /* glsl */ `
uniform float cloudCover;
uniform sampler2D tClouds;
// Soft streaks and puffs: the wide shapes are pushed around a little, then frayed at the edges.
float cloudDensity(vec2 uv) {
  vec2 push = texture2D(tClouds, uv * 0.11 + 0.37).rg - 0.5;
  float wide = texture2D(tClouds, uv * vec2(0.1, 0.13) + push * 0.09).r;
  float detail = texture2D(tClouds, uv * vec2(0.38, 0.52) + push * 0.2 + time * 0.0006).g;
  float fine = texture2D(tClouds, uv * vec2(1.3, 1.9) - push * 0.3).g;
  float shape = wide * 0.68 + detail * 0.24 + fine * 0.08;
  float edge = 1.0 - cloudCover;
  float d = clamp((shape - edge) / 0.3, 0.0, 1.0);
  return d * d * (3.0 - 2.0 * d);
}

vec2 cloudUv(vec3 d) {
  return d.xz / (d.y + 0.16) * 1.9 + vec2(time * 0.006, time * 0.002);
}
`

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform vec3 zenithColor;
uniform vec3 horizonColor;
uniform vec3 fogTint;
uniform vec3 sunColor;
uniform float day;
uniform float sunset;
uniform float time;
uniform float brightness;
uniform sampler2D tCloudView;
uniform vec2 cloudViewSize;
uniform float hasCloudView;
varying vec3 vDir;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

${CLOUD_GLSL}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float mu = dot(d, sunDir);
  float night = 1.0 - day;

  // Gradient: pale and hazy along the horizon, deepening towards the zenith.
  float t = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 sky = mix(horizonColor, zenithColor, t);
  // Horizon haze band in the biome's fog colour, so distant terrain melts into the sky.
  float haze = exp(-max(h, 0.0) * 14.0);
  sky = mix(sky, fogTint, haze * 0.5);

  // Sun scattering: a broad warm glow (strongest at sunrise / sunset) and a tight halo.
  float s = max(mu, 0.0);
  float glow = pow(s, 6.0) * (0.06 + 0.45 * sunset) * (0.5 + 0.5 * haze);
  float halo = pow(s, 90.0) * 0.35 + pow(s, 900.0) * 1.6;
  sky += sunColor * (glow + halo) * day;

  // Night: stars, faded near the horizon.
  if (night > 0.01) {
    vec3 p = d * 220.0;
    vec3 cell = floor(p);
    float star = hash13(cell);
    if (star > 0.9965) {
      vec3 centre = cell + 0.5 + (vec3(hash13(cell + 3.1), hash13(cell + 7.7), hash13(cell + 1.3)) - 0.5) * 0.6;
      float dist = length(p - centre);
      float twinkle = 0.7 + 0.3 * sin(time * (1.5 + star * 40.0) + star * 100.0);
      sky += vec3(0.85, 0.9, 1.0) * smoothstep(0.32, 0.0, dist) * (star - 0.9965) * 300.0 * twinkle * night * smoothstep(0.0, 0.25, h);
    }
    float m = dot(d, moonDir);
    sky += vec3(0.75, 0.8, 0.9) * (smoothstep(0.99990, 0.99994, m) * 1.4 + pow(max(m, 0.0), 120.0) * 0.012) * night;
  }

  // Clouds on a plane overhead, drifting with the wind.
  float cloudAlpha = 0.0;
  if (hasCloudView > 0.5) {
    vec4 view = texture2D(tCloudView, gl_FragCoord.xy / cloudViewSize);
    view.a = min(view.a, 1.0);
    sky = sky * view.a + view.rgb;
    cloudAlpha = 1.0 - view.a * view.a;
  } else if (h > 0.0) {
    vec2 uv = cloudUv(d);
    float density = cloudDensity(uv);
    if (density > 0.001) {
      // Light: how much less cloud lies towards the sun (cheap self-shadowing).
      vec2 towardsSun = normalize(sunDir.xz + 1e-4) * 0.16;
      float occluder = cloudDensity(uv + towardsSun);
      float lit = clamp(0.8 + (density - occluder) * 0.7 - density * 0.2, 0.25, 1.0);
      vec3 ambient = mix(horizonColor, zenithColor, 0.35);
      vec3 shadowed = ambient * 0.9 + vec3(0.14) * day;
      vec3 sunlit = mix(vec3(1.0), sunColor, 0.5) * (0.4 + 0.5 * day) + ambient * 0.2;
      vec3 cloud = mix(shadowed, sunlit, lit * day + 0.004 * night);
      // Thin edges catch the sun.
      cloud += sunColor * pow(s, 10.0) * (1.0 - density) * 1.4 * day;
      cloud = mix(cloud, ambient * 0.5 + vec3(0.0008, 0.001, 0.0016), night * 0.85);
      cloudAlpha = density * 0.85 * smoothstep(0.02, 0.24, h);
      // Far-off clouds sink into the haze.
      cloud = mix(cloud, fogTint, haze * 0.55);
      sky = mix(sky, cloud, cloudAlpha);
    }
  }

  // The sun's disc, hidden behind clouds.
  float disc = smoothstep(0.99994, 0.99997, mu);
  sky += sunColor * disc * 30.0 * day * (1.0 - cloudAlpha);

  // Below the horizon: the haze colour (the terrain and ocean cover most of it anyway).
  sky = mix(sky, fogTint * 0.92, smoothstep(0.0, -0.06, h));

  sky *= brightness;
  // Dither against banding in the smooth gradient.
  sky += (hash12(gl_FragCoord.xy + fract(time)) - 0.5) / 255.0;
  gl_FragColor = vec4(max(sky, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/**
 * Sky dome (gradient atmosphere, sun / moon, stars and drifting clouds), sun / moon directional
 * lights with a camera-following shadow box, hemisphere ambient, an environment map baked from the
 * sky colours for PBR reflections, and atmospheric fog tinted by the biome around the camera.
 */
export class SkyEnvironment {
  readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  readonly sun = new THREE.DirectionalLight(0xffffff, 3)
  readonly hemisphere = new THREE.HemisphereLight(0xbfd4ff, 0x4a4038, 0.6)
  /** Its density is linear here (see Atmosphere.ts), not squared like three.js's own FogExp2. */
  readonly fog = new THREE.FogExp2(0xb8c6d4, 0.00008)
  /** Towards the sun / moon, Unity space. */
  readonly sunDirection = new THREE.Vector3(0.3, 0.8, 0.4).normalize()
  readonly moonDirection = new THREE.Vector3(-0.3, 0.6, -0.4).normalize()
  private readonly pmrem: THREE.PMREMGenerator
  private readonly cloudNoise: THREE.WebGLRenderTarget
  private readonly grading = new BiomeGrading()
  private readonly gradingWeights = [0, 1, 0, 0, 0]
  private readonly envScene = new THREE.Scene()
  /**
   * The environment map is baked from a smooth gradient dome in the sky's colours, not from the sky
   * itself: clouds, stars and the sun's disc turn into fireflies once prefiltered.
   */
  private readonly envDome = new THREE.Mesh(
    new THREE.SphereGeometry(100, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: {
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        ground: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunGlow: { value: new THREE.Color() },
      },
      vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 ground;
uniform vec3 sunDir;
uniform vec3 sunGlow;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 color = d.y >= 0.0 ? mix(horizon, zenith, pow(d.y, 0.5)) : mix(horizon, ground, pow(-d.y, 0.35));
  float s = max(dot(d, sunDir), 0.0);
  color += sunGlow * (pow(s, 6.0) * 0.5 + pow(s, 48.0) * 1.2);
  gl_FragColor = vec4(color, 1.0);
}`,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    })
  )
  private envTarget: THREE.WebGLRenderTarget | null = null
  /**
   * The dome is rendered into this cube map, then filtered into the same PMREM target every time:
   * the scene's environment texture never changes, so a re-bake never makes every material
   * re-check its program, and nothing is allocated.
   */
  private readonly envCube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType })
  private readonly envCamera = new THREE.CubeCamera(1, 500, this.envCube)
  private lastBake = -Infinity
  private envDirection = new THREE.Vector3()
  private envFogColor = new THREE.Color()
  private envGroundColor = new THREE.Color()
  private readonly lighting: WaterLighting = {
    sunDirection: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    skyColor: new THREE.Color(),
    horizonColor: new THREE.Color(),
  }
  private readonly tmp = new THREE.Vector3()
  private readonly zenith = new THREE.Color()
  private readonly horizon = new THREE.Color()
  /** Smoothed biome fog state around the camera. */
  private readonly fogState = { tint: new THREE.Color(1, 1, 1), tintAmount: 0, distance: 1, height: 1, mist: 0, ground: new THREE.Color(...GROUND_BOUNCE[1]) }
  private readonly fogTarget = { tint: new THREE.Color(1, 1, 1), tintAmount: 0, distance: 1, height: 1, mist: 0, ground: new THREE.Color(...GROUND_BOUNCE[1]) }
  /** Ground bounce scale from the sun's height and the time of day (see apply). */
  private groundScale = 1
  private readonly weights = [0, 1, 0, 0, 0]
  private biomeSampler: BiomeSampler | null = null
  private fogPrimed = false
  private baseDistanceFog = 0.00008
  /** User fog strength: scales the distance and valley haze (the sky's horizon band stays). */
  private fogAmount = 1
  private lastBiomeSample = -Infinity

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer)
    this.cloudNoise = drawNoise(renderer, CLOUD_NOISE)
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(SKY_RADIUS, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: {
          sunDir: { value: new THREE.Vector3(0, 1, 0) },
          moonDir: { value: new THREE.Vector3(0, 1, 0) },
          brightness: { value: 1 },
          zenithColor: { value: new THREE.Color() },
          horizonColor: { value: new THREE.Color() },
          fogTint: { value: new THREE.Color() },
          sunColor: { value: new THREE.Color() },
          day: { value: 1 },
          sunset: { value: 0 },
          time: { value: 0 },
          cloudCover: { value: 0.52 },
          tClouds: { value: this.cloudNoise.texture },
          tCloudView: { value: null },
          cloudViewSize: { value: new THREE.Vector2(1, 1) },
          hasCloudView: { value: 0 },
        },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      })
    )
    this.sky.name = 'Sky'
    // After everything solid, so only the pixels that show it are worked out, and before water and glass.
    this.sky.renderOrder = 1000
    this.sky.frustumCulled = false
    this.envScene.add(this.envDome)
    scene.add(this.sky, this.sun, this.sun.target, this.hemisphere)
    scene.fog = this.fog

    // Two of them have to fit next to each other.
    this.sun.shadow.mapSize.setScalar(Math.min(SHADOW_MAP, renderer.capabilities.maxTextureSize / 2))
    const cam = this.sun.shadow.camera
    cam.near = 1
    cam.far = SHADOW_REACH * 2
    // Drawn only when something about it changed (see updateShadow), and otherwise kept.
    this.sun.shadow.autoUpdate = false
    this.sun.castShadow = true
    this.movingShadows = useShadowTiles(renderer, this.sun)
    // With depth reversed, up is towards the light.
    this.shadowLift = (renderer.capabilities.reversedDepthBuffer ? 1 : -1) / cam.far
    this.apply()
  }

  /** The light always counts as one with shadows: without, every material would need another program, which takes many seconds. */
  setShadows(enabled: boolean) {
    const { shadow } = this.sun
    if (enabled === this.hasShadows && shadow.map) return
    this.hasShadows = enabled
    this.shadowRadiusDrawn = 0
    shadow.intensity = enabled ? 1 : 0
    // The full one takes over 100 MB. three.js makes it when it's needed, but can't do without any.
    shadow.map?.depthTexture?.dispose()
    shadow.map?.dispose()
    shadow.map = enabled ? null : this.noShadows()
  }

  private noShadows() {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
    depthTexture.compareFunction = this.renderer.capabilities.reversedDepthBuffer ? THREE.GreaterEqualCompare : THREE.LessEqualCompare
    depthTexture.needsUpdate = true
    return new THREE.WebGLRenderTarget(1, 1, { depthTexture })
  }

  setDirections(sun: THREE.Vector3, moon?: THREE.Vector3) {
    if (sun.lengthSq() > 0) {
      this.sunDirection.copy(sun).normalize()
    }
    if (moon && moon.lengthSq() > 0) {
      this.moonDirection.copy(moon).normalize()
    }
    this.apply()
  }

  setFogAmount(amount: number) {
    this.fogAmount = Math.max(0, amount)
    this.applyFog()
  }

  private sunIntensity = 0
  private skyIntensity = 0
  private reflectionIntensity = 0
  /** Of the camera: how far it is underground (no fog), out of the sun's reach, and what is left of the sky's light. */
  private readonly inside = { depth: 0, dark: 0, ambient: 1 }
  /** How far the camera is under water (m). */
  private under = 0
  private readonly murk = new THREE.Color()

  private applyCamera() {
    const { dark, ambient } = this.inside
    this.sun.intensity = this.sunIntensity * (1 - dark) * Math.exp(-this.under * 0.04)
    this.hemisphere.intensity = this.skyIntensity * ambient
    this.scene.environmentIntensity = this.reflectionIntensity * ambient
    this.sky.material.uniforms.brightness.value = 1 - dark
  }

  /** The volumes the camera is in, by their types: like in the game, fog, sun and sky fade away in there. */
  setCamera(type: number, dt: number, under = 0) {
    if (under !== this.under) {
      this.under = under
      this.applyCamera()
      this.applyFog()
    }
    const { inside } = this
    const move = (from: number, to: number, speed: number) => (from < to ? Math.min(to, from + speed * dt) : Math.max(to, from - speed * dt))
    const depth = move(inside.depth, type & VolumeType.Underground ? 1 : 0, 0.5)
    const dark = move(inside.dark, isSunless(type) ? 1 : 0, 1.5)
    // Spatial volumes darken what is in them by themselves.
    const ambient = move(inside.ambient, type & VolumeType.Spatial ? 1 : ambientLeft(type), 0.4)
    if (depth !== inside.depth || dark !== inside.dark || ambient !== inside.ambient) {
      Object.assign(inside, { depth, dark, ambient })
      this.applyCamera()
    }
  }

  /** Fog scale for the world: its size (distance haze) and sea level (where valley fog pools). */
  setWorld(span: number, seaLevel: number, sampler: BiomeSampler | null) {
    this.baseDistanceFog = 0.8 / Math.max(5000, span * 2.2)
    FOG_VALUES.height.x = seaLevel
    this.biomeSampler = sampler
    this.fogPrimed = false
    this.lastBiomeSample = -Infinity
  }

  /** The light to cast from: the sun by day, the moon at night. */
  private get dayFactor() {
    return THREE.MathUtils.smoothstep(this.sunDirection.y, -0.08, 0.12)
  }

  private apply() {
    const day = this.dayFactor
    const sunY = this.sunDirection.y
    const elevation = Math.max(sunY, 0)
    // Golden hour: strongest with the sun just above the horizon.
    const sunset = (1 - THREE.MathUtils.smoothstep(sunY, 0.0, 0.38)) * THREE.MathUtils.smoothstep(sunY, -0.12, 0.02)
    const u = this.sky.material.uniforms
    unityToThree(this.sunDirection, u.sunDir.value).normalize()
    unityToThree(this.moonDirection, u.moonDir.value).normalize()

    // Warm and dim near the horizon, white overhead; cool moonlight at night.
    const sunColor = new THREE.Color().setRGB(1, 0.62 + 0.346 * Math.min(1, elevation * 3), 0.38 + 0.556 * Math.min(1, elevation * 2.5))
    const moonColor = new THREE.Color(0.55, 0.65, 0.9)
    this.sun.color.copy(day > 0.02 ? sunColor : moonColor)
    // Nights are close to black, as in the game: outlines against the stars, and lamps that stand out.
    this.sunIntensity = day > 0.02 ? SUNLIGHT * day : 0.1 * THREE.MathUtils.smoothstep(this.moonDirection.y, -0.05, 0.2)

    // Sky palette (linear): clear blue by day, warm band at sunset, deep blue at night.
    this.zenith
      .setRGB(0.105, 0.21, 0.47)
      .lerp(new THREE.Color(0.1, 0.16, 0.36), sunset)
      .lerp(new THREE.Color(0.0006, 0.0009, 0.002), 1 - day)
    this.horizon
      .setRGB(0.52, 0.79, 1.08)
      .lerp(new THREE.Color(0.98, 0.6, 0.38), sunset)
      .lerp(new THREE.Color(0.0016, 0.0022, 0.0042), 1 - day)
    u.zenithColor.value.copy(this.zenith)
    u.horizonColor.value.copy(this.horizon)
    u.sunColor.value.copy(sunColor)
    u.day.value = day
    u.sunset.value = sunset

    // Ambient, like Rust's sky ambient and reflection probes: the environment map carries most of
    // it (diffuse irradiance and reflections), with a sun-lit ground below the horizon so shaded
    // faces and metal pick up bounce light instead of going black. The hemisphere light (which
    // three.js divides by pi) only adds a little sky fill on top.
    const bounce = 0.35 + 0.65 * Math.min(1, elevation * 2.2)
    this.hemisphere.color.copy(this.zenith).lerp(new THREE.Color(0.55, 0.74, 1), 0.5 * day)
    this.groundScale = (0.25 + 0.4 * day) * bounce
    this.hemisphere.groundColor.copy(this.fogState.ground).multiplyScalar(this.groundScale)
    // The sky fades long before the sun is gone: rooms and shadows are dark in the morning and the evening.
    const high = LOW_SKY + (1 - LOW_SKY) * THREE.MathUtils.smoothstep(sunY, 0.05, 0.55)
    const sky = 1 + (high - 1) * day
    setLowSun((1 - high) / (1 - LOW_SKY))
    this.skyIntensity = (2.4 - 0.8 * day) * sky
    this.reflectionIntensity = (1.3 - 0.55 * day) * sky
    this.applyCamera()

    this.lighting.sunDirection.copy(day > 0.02 ? this.sunDirection : this.moonDirection)
    this.lighting.sunColor.copy(this.sun.color).multiplyScalar(day > 0.02 ? 1 : 0.01)
    this.lighting.skyColor.copy(this.zenith)

    // Haze lit by the sun (or faintly by the moon).
    const inscatter = day > 0.02 ? sunColor.clone().multiplyScalar(0.9 + 0.4 * sunset) : moonColor.clone().multiplyScalar(0.004)
    FOG_VALUES.sun.w = day > 0.02 ? 0.45 + 0.35 * sunset : 0.25
    FOG_VALUES.sunColor.x = inscatter.r
    FOG_VALUES.sunColor.y = inscatter.g
    FOG_VALUES.sunColor.z = inscatter.b
    unityToThree(this.lighting.sunDirection, this.tmp).normalize()
    FOG_VALUES.sun.x = this.tmp.x
    FOG_VALUES.sun.y = this.tmp.y
    FOG_VALUES.sun.z = this.tmp.z
    this.applyFog()

    // Re-bake the environment map when the sun has moved noticeably.
    if (!this.envTarget || (this.envDirection.angleTo(this.sunDirection) > 0.02 && performance.now() - this.lastBake > 1000)) {
      this.bakeEnvironment()
    }
  }

  private bakeEnvironment() {
    const day = this.dayFactor
    this.envDirection.copy(this.sunDirection)
    this.envFogColor.copy(this.fog.color)
    this.envGroundColor.copy(this.hemisphere.groundColor)
    const dome = this.envDome.material.uniforms
    dome.zenith.value.copy(this.zenith)
    dome.horizon.value.copy(this.fog.color)
    dome.ground.value.copy(this.hemisphere.groundColor)
    dome.sunDir.value.copy(unityToThree(this.lighting.sunDirection, new THREE.Vector3()))
    dome.sunGlow.value.copy(this.sun.color).multiplyScalar(day > 0.02 ? day : 0.005)
    this.lastBake = performance.now()
    this.envCamera.update(this.renderer, this.envScene)
    this.envTarget = this.pmrem.fromCubemap(this.envCube.texture, this.envTarget)
    if (this.scene.environment !== this.envTarget.texture) {
      this.scene.environment = this.envTarget.texture
    }
  }

  /** Fog colour and densities from the sky palette and the (smoothed) biome profile. */
  private applyFog() {
    const f = this.fogState
    const fogColor = this.fog.color.copy(this.horizon).multiplyScalar(0.8).lerp(this.tmpColor.copy(this.horizon).multiply(f.tint).multiplyScalar(0.84), f.tintAmount)
    this.sky.material.uniforms.fogTint.value.copy(fogColor)
    this.lighting.horizonColor.copy(fogColor)
    const amount = this.fogAmount * (1 - this.inside.depth)
    this.fog.density = this.baseDistanceFog * f.distance * amount
    FOG_VALUES.height.y = HEIGHT_FALLOFF
    FOG_VALUES.height.z = BASE_HEIGHT_FOG * f.height * amount
    // Never fully opaque, so far-off landmarks stay readable on the map.
    FOG_VALUES.height.w = 0.12
    const { under } = this
    this.sky.visible = under === 0
    this.scene.background = under > 0 ? fogColor : null
    if (under > 0) {
      // Murk, darker the deeper it gets.
      fogColor.copy(this.murk.setRGB(0.03, 0.16, 0.2)).multiplyScalar(this.dayFactor * 0.98 * Math.exp(-under * 0.05) + 0.003)
      this.fog.density = 0.05
      FOG_VALUES.height.z = 0
      FOG_VALUES.height.w = 0
    }
  }

  private readonly tmpColor = new THREE.Color()

  /** Biome weights around the focus point → target fog profile. */
  private sampleBiome(focus: THREE.Vector3) {
    const target = this.fogTarget
    const w = this.weights
    if (!this.biomeSampler || !this.biomeSampler(focus.x, -focus.z, w)) {
      w.fill(0)
      w[1] = 1
    }
    let total = 0
    for (let i = 0; i < FOG_PROFILES.length; i++) {
      total += w[i] ?? 0
    }
    if (total <= 0) {
      w.fill(0)
      w[1] = 1
      total = 1
    }
    target.tint.setRGB(0, 0, 0)
    target.ground.setRGB(0, 0, 0)
    target.tintAmount = 0
    target.distance = 0
    target.height = 0
    target.mist = 0
    for (let i = 0; i < FOG_PROFILES.length; i++) {
      const k = (w[i] ?? 0) / total
      if (k <= 0) {
        continue
      }
      const p = FOG_PROFILES[i]
      target.tint.r += p.tint.r * k
      target.tint.g += p.tint.g * k
      target.tint.b += p.tint.b * k
      const g = GROUND_BOUNCE[i]
      target.ground.r += g[0] * k
      target.ground.g += g[1] * k
      target.ground.b += g[2] * k
      target.tintAmount += p.tintAmount * k
      target.distance += p.distance * k
      target.height += p.height * k
      target.mist += p.mist * k
    }
  }

  private readonly volumetric: VolumetricInput = {
    sunDirection: new THREE.Vector3(0, 1, 0),
    sunColor: new THREE.Color(),
    ambient: new THREE.Color(),
    distanceFactor: 1,
    heightFactor: 1,
    mist: 0,
    shadow: null,
    grading: this.grading,
  }

  /** Light, colours and biome haze for the volumetric fog pass (shared object, refreshed per call). */
  get volumetricInput(): VolumetricInput {
    const v = this.volumetric
    v.sunDirection.set(FOG_VALUES.sun.x, FOG_VALUES.sun.y, FOG_VALUES.sun.z)
    v.sunColor.copy(this.sun.color).multiplyScalar(this.sun.intensity * HAZE_SHARE)
    v.ambient.copy(this.fog.color)
    const left = this.under > 0 ? 0 : 1 - this.inside.depth
    v.distanceFactor = this.fogState.distance * left
    v.heightFactor = this.fogState.height * left
    v.mist = this.fogState.mist * left
    v.shadow = this.hasShadows ? this.sun.shadow : null
    return v
  }

  private volume: VolumetricClouds | null = null
  private readonly cloudLight: CloudLight = { direction: new THREE.Vector3(), color: new THREE.Color(), sky: new THREE.Color(), ground: new THREE.Color(), haze: new THREE.Color() }

  /** Clouds with a body instead of a layer painted on the sky, and their shadows. Before the scene is drawn. */
  updateClouds(isOn: boolean, camera: THREE.PerspectiveCamera, time: number, width: number, height: number, scene: THREE.WebGLRenderTarget) {
    const u = this.sky.material.uniforms
    const { direction, color, sky, ground, haze } = this.cloudLight
    direction.set(FOG_VALUES.sun.x, FOG_VALUES.sun.y, FOG_VALUES.sun.z)
    VolumetricClouds.castShadows(isOn, direction, time)
    u.hasCloudView.value = isOn ? 1 : 0
    if (!isOn) {
      this.volume?.dispose()
      this.volume = null
      return
    }
    this.volume ??= new VolumetricClouds(this.renderer)
    // Nothing of the sky shows down there.
    if (!this.sky.visible || this.inside.dark >= 1) {
      this.volume.forget()
      return
    }
    const day = this.dayFactor
    color.copy(this.sun.color).multiplyScalar(day > 0.02 ? 0.95 * day : 0.003)
    sky.copy(this.horizon).lerp(this.zenith, 0.4).multiplyScalar(0.8)
    ground.copy(this.horizon).multiplyScalar(0.5).lerp(this.hemisphere.groundColor, 0.3)
    haze.copy(this.horizon).lerp(this.fog.color, 0.6)
    // The first time at a new size the depth is still empty.
    const { cloudViewSize } = u
    const isDrawn = cloudViewSize.value.x === scene.width && cloudViewSize.value.y === scene.height
    this.volume.update(camera, this.cloudLight, time, width, height, isDrawn ? scene.depthTexture : null)
    u.tCloudView.value = this.volume.texture
    // The scene may be drawn smaller than the canvas, and the sky looks its clouds up by its own pixels.
    cloudViewSize.value.set(scene.width, scene.height)
  }

  /** What the sky's shader has of its clouds. */
  get clouds() {
    const { cloudCover, tClouds } = this.sky.material.uniforms
    return { cloudCover, tClouds }
  }

  get waterLighting(): WaterLighting {
    return this.lighting
  }

  /**
   * Keeps the sky centred on the camera, the clouds drifting and the fog blending towards the biome under the focus point.
   */
  update(camera: THREE.Camera, focus: THREE.Vector3, time = 0, dt = 0) {
    this.sky.position.copy(camera.position)
    this.sky.updateMatrixWorld()
    this.sky.material.uniforms.time.value = time

    const now = performance.now()
    if (now - this.lastBiomeSample > 250) {
      this.lastBiomeSample = now
      this.sampleBiome(focus)
    }
    const s = this.fogState
    const t = this.fogTarget
    const k = this.fogPrimed ? 1 - Math.exp(-Math.max(dt, 0) * 0.8) : 1
    this.fogPrimed = true
    s.tint.lerp(t.tint, k)
    s.tintAmount += (t.tintAmount - s.tintAmount) * k
    s.distance += (t.distance - s.distance) * k
    s.height += (t.height - s.height) * k
    s.mist += (t.mist - s.mist) * k
    s.ground.lerp(t.ground, k)
    const total = this.weights.reduce((sum, weight) => sum + weight, 0)
    this.gradingWeights.forEach((weight, i) => (this.gradingWeights[i] = weight + (this.weights[i] / total - weight) * k))
    this.grading.set(this.gradingWeights)
    this.hemisphere.groundColor.copy(s.ground).multiplyScalar(this.groundScale)
    this.applyFog()
    // The reflections' horizon follows the fog colour, re-baked only once it drifted visibly.
    const c = this.fog.color
    const e = this.envFogColor
    const g = this.hemisphere.groundColor
    const eg = this.envGroundColor
    const drift = Math.abs(c.r - e.r) + Math.abs(c.g - e.g) + Math.abs(c.b - e.b) + Math.abs(g.r - eg.r) + Math.abs(g.g - eg.g) + Math.abs(g.b - eg.b)
    if (drift > 0.04 && performance.now() - this.lastBake > 1000) {
      this.bakeEnvironment()
    }
  }

  private readonly shadowCenter = new THREE.Vector3(Infinity, 0, 0)
  private readonly shadowSun = new THREE.Vector3()
  private readonly shadowView: ShadowView = { center: new THREE.Vector3(), direction: new THREE.Vector3(), radius: SHADOW_RADII[0], camera: new THREE.Vector3(), isKept: false }
  private readonly lightView = new THREE.Matrix4()
  private readonly lightViewInverse = new THREE.Matrix4()
  private shadowVersion = -1
  private hasShadows = false
  /** 0 while they have to be drawn whatever is still the same. */
  private shadowRadiusDrawn = 0
  /** A metre towards the light, as depth. */
  private readonly shadowLift: number
  private shadowTime = -Infinity
  private shadowDrawn = -Infinity
  /** The ground has another shape than the shadows there are. */
  private isLandNew = false
  /** Between two frames, lately (ms). */
  private frameTime = 1000 / 60
  private frameAt = 0
  /** Those of what walks and swings, drawn on top of the ones that stay. */
  readonly movingShadows: MovingShadows

  /** Something came or went right in front of people: its shadow can't wait. */
  redrawShadows() {
    this.shadowVersion = -1
    this.shadowTime = this.shadowDrawn = -Infinity
  }

  /** The ground got another shape. Its shadows follow a few times a second, and once more after the last change. */
  landChanged() {
    this.isLandNew = true
  }

  /**
   * Shadows of a world that stands still only change when the sun does, when content comes in, or when the
   * box they are drawn in moves along with the camera. Returns that box when they have to be drawn again,
   * and null when the ones there are still right.
   */
  updateShadow(focus: THREE.Vector3, camera: THREE.Vector3, version: number): ShadowView | null {
    if (!this.hasShadows) {
      return null
    }
    const view = this.shadowView
    const wanted = camera.distanceTo(focus) * 0.9
    const fits = (radius: number) => SHADOW_RADII.find((r) => r >= radius) ?? SHADOW_RADII[SHADOW_RADII.length - 1]
    // Some room before it gets smaller again, so zooming around one size doesn't switch back and forth.
    const radius = fits(wanted) > view.radius || fits(wanted * 1.25) < view.radius ? fits(wanted) : view.radius
    const direction = unityToThree(this.lighting.sunDirection, this.tmp).normalize()
    const now = performance.now()
    this.frameTime += (Math.min(200, now - this.frameAt) - this.frameTime) * 0.1
    this.frameAt = now
    const isLandDue = this.isLandNew && now - this.shadowDrawn > THREE.MathUtils.clamp(this.frameTime * SHADOW_FRAMES, SHADOW_NEWS, SHADOW_LATE)
    const isOff = this.shadowCenter.distanceTo(focus) > radius * SHADOW_SLACK
    const hasNews = version !== this.shadowVersion && now - this.shadowTime > SHADOW_NEWS
    const isRight = radius === this.shadowRadiusDrawn && !isOff && this.shadowSun.dot(direction) > 0.999998
    if (isRight && !hasNews && !isLandDue) {
      return null
    }
    this.shadowVersion = version
    this.shadowTime = now
    view.isKept = isRight && !isLandDue && now - this.shadowDrawn < SHADOW_LATE
    if (view.isKept) {
      view.camera.set(camera.x, camera.y, -camera.z)
      return view
    }
    this.shadowSun.copy(direction)
    this.shadowCenter.copy(focus)

    const { shadow } = this.sun
    const cam = shadow.camera
    const texel = (radius * 2) / shadow.mapSize.x
    if (cam.right !== radius) {
      cam.left = cam.bottom = -radius
      cam.right = cam.top = radius
      cam.updateProjectionMatrix()
      // Just enough that nothing shades itself: any more, and shadows come away from what they belong to.
      const fine = texel / SHADOW_RATIO
      shadow.normalBias = 0.01 + fine * 2
      shadow.bias = this.shadowLift * (0.02 + fine * 2)
    }
    // On the shadow map's own grid, so shadows don't shimmer as the box moves.
    this.lightView.lookAt(direction, ORIGIN, UP)
    this.lightViewInverse.copy(this.lightView).invert()
    const center = view.center.copy(focus).applyMatrix4(this.lightViewInverse)
    center.x = Math.round(center.x / texel) * texel
    center.y = Math.round(center.y / texel) * texel
    center.applyMatrix4(this.lightView)
    this.sun.target.position.copy(center)
    this.sun.position.copy(center).addScaledVector(direction, SHADOW_REACH)
    this.sun.target.updateMatrixWorld()
    this.drawShadows()

    view.radius = this.shadowRadiusDrawn = radius
    view.direction.copy(this.lighting.sunDirection)
    view.center.z *= -1
    view.camera.set(camera.x, camera.y, -camera.z)
    return view
  }

  /** For a view that is kept: something else casts them now. */
  drawShadows() {
    this.shadowDrawn = performance.now()
    this.isLandNew = false
    this.sun.shadow.needsUpdate = true
  }

  dispose() {
    this.movingShadows.dispose()
    this.envTarget?.dispose()
    this.envCube.dispose()
    this.pmrem.dispose()
    this.cloudNoise.dispose()
    this.volume?.dispose()
    this.grading.dispose()
    this.sky.geometry.dispose()
    this.sky.material.dispose()
    this.envDome.geometry.dispose()
    this.envDome.material.dispose()
  }
}
