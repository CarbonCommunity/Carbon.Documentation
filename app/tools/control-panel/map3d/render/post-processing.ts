import * as THREE from 'three'
import { TERRAIN_GLSL } from './terrain-renderer'

/** What the volumetric pass needs from the sky each frame (all three.js world space, linear colours). */
export interface VolumetricInput {
  /** Towards the light (sun by day, moon by night). */
  sunDirection: THREE.Vector3
  /** Light colour times intensity. */
  sunColor: THREE.Color
  /** Sky light the haze picks up from every side: the fog colour. */
  ambient: THREE.Color
  /** Biome multipliers on the overall haze and on the ground fog. */
  distanceFactor: number
  heightFactor: number
  /** The sun's shadow map (null without shadows): the haze is shadowed where the scene is. */
  shadow: THREE.LightShadow | null
}

export interface PostSettings {
  /** Bloom, colour grading and vignette; off leaves plain ACES tone mapping. */
  enabled: boolean
  volumetric: boolean
  /** Fog strength multiplier (0 turns the pass off). */
  fog: number
}

const FOG_STEPS = 28
/** How far from the camera the haze is ray marched; past this the materials' own fog carries on. */
const FOG_RANGE = 320
const BLOOM_LEVELS = 5

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

/**
 * Single scattering through a thin medium: a little haze everywhere plus fog that pools near the
 * ground around the camera, lit by the sun where the shadow map says it reaches (so light shafts
 * through trees and between buildings) and by the sky everywhere. Writes in-scattered light and
 * transmittance; the composite applies them as `scene * T + L`.
 */
const FOG_FRAGMENT = /* glsl */ `
${TERRAIN_GLSL}
uniform float hasTerrain;
uniform float oceanLevel;
uniform sampler2D tDepth;
uniform sampler2DShadow tShadow;
uniform mat4 shadowMatrix;
uniform mat4 invProjection;
uniform mat4 cameraWorld;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 ambient;
/** x: ground height without terrain, y: falloff per metre, z: extra density at the ground, w: density everywhere. */
uniform vec4 medium;
uniform float range;
uniform float anisotropy;
uniform float useShadow;
uniform float reversed;
uniform float frame;
varying vec2 vUv;

const float PI = 3.141592653589793;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float phaseHG(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}

void main() {
  float depth = texture2D(tDepth, vUv).r;
  bool sky = reversed > 0.5 ? depth <= 0.0 : depth >= 1.0;
  vec2 ndc = vUv * 2.0 - 1.0;
  // Direction from an arbitrary point along the pixel's ray, distance from the depth buffer.
  vec4 mid = invProjection * vec4(ndc, reversed > 0.5 ? 0.5 : 0.0, 1.0);
  vec3 dirView = normalize(mid.xyz / mid.w);
  float dist = range;
  if (!sky) {
    vec4 p = invProjection * vec4(ndc, reversed > 0.5 ? depth : depth * 2.0 - 1.0, 1.0);
    dist = min(length(p.xyz / p.w), range);
  }
  vec3 rd = normalize(mat3(cameraWorld) * dirView);
  vec3 ro = cameraPosition;

  float stepLen = dist / float(STEPS);
  float t = stepLen * ign(gl_FragCoord.xy + frame * 5.588238);
  // Forward scattering towards the sun, normalised so isotropic scattering is 1.
  float c = dot(rd, sunDir);
  float phase = mix(phaseHG(c, anisotropy), 1.0, 0.5);
  vec3 light = vec3(0.0);
  float transmittance = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    // Height above the ground (or the sea) right under this sample: the fog hugs valleys and
    // hills alike. Capped at ground level, so samples under the terrain never get denser.
    float ground = hasTerrain > 0.5 ? max(terrainHeight(vec2(p.x, -p.z)), oceanLevel) : medium.x;
    float h = max(p.y - ground, 0.0);
    float density = medium.w + medium.z * exp(-h * medium.y);
    float visible = 1.0;
    if (useShadow > 0.5) {
      vec4 sc = shadowMatrix * vec4(p, 1.0);
      sc.xyz /= sc.w;
      if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
        visible = texture(tShadow, sc.xyz);
      }
    }
    vec3 scatter = sunColor * (phase * visible) + ambient;
    float extinction = exp(-density * stepLen);
    // Integrated over the step (energy conserving): S * (1 - e^-σΔ) for scattering albedo 1.
    light += transmittance * scatter * (1.0 - extinction);
    transmittance *= extinction;
    t += stepLen;
  }
  gl_FragColor = vec4(light, transmittance);
}`

/** Four bilinear taps covering a 4x4 block: smooths the ray-march jitter. */
const BLUR_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  gl_FragColor = 0.25 * (
    texture2D(tInput, vUv + texel * vec2(-1.0, -1.0)) +
    texture2D(tInput, vUv + texel * vec2(1.0, -1.0)) +
    texture2D(tInput, vUv + texel * vec2(-1.0, 1.0)) +
    texture2D(tInput, vUv + texel * vec2(1.0, 1.0)));
}`

/** Scene with the haze applied, soft-thresholded and downsampled once: the first bloom level. */
const BLOOM_PREFILTER = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform vec2 texel;
uniform float threshold;
uniform float knee;
varying vec2 vUv;
vec3 fetch(vec2 uv) {
  vec4 fog = texture2D(tFog, uv);
  // Clamped so the sun's disc and specular sparkles don't turn into flickering blobs.
  return min(texture2D(tScene, uv).rgb * fog.a + fog.rgb, vec3(24.0));
}
void main() {
  vec3 c = fetch(vUv) * 4.0;
  c += fetch(vUv + texel * vec2(-1.0, -1.0));
  c += fetch(vUv + texel * vec2(1.0, -1.0));
  c += fetch(vUv + texel * vec2(-1.0, 1.0));
  c += fetch(vUv + texel * vec2(1.0, 1.0));
  c /= 8.0;
  float bright = max(c.r, max(c.g, c.b));
  float soft = clamp(bright - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  c *= max(soft, bright - threshold) / max(bright, 1e-4);
  gl_FragColor = vec4(c, 1.0);
}`

/** Dual-filter downsample. */
const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tInput, vUv).rgb * 4.0;
  c += texture2D(tInput, vUv + texel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`

/** Dual-filter upsample of the level below, added to this level. */
const BLOOM_UP = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tCurrent;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tLow, vUv + texel * vec2(-2.0, 0.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(2.0, 0.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(0.0, -2.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(0.0, 2.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(-1.0, -1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(1.0, -1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(-1.0, 1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(1.0, 1.0)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tCurrent, vUv).rgb, 1.0);
}`

/** Haze, bloom, grading, ACES tone mapping, vignette and sRGB output. */
const COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform sampler2D tBloom;
uniform float bloomStrength;
uniform float exposure;
uniform vec3 whiteBalance;
uniform float contrast;
uniform float saturation;
uniform float vignette;
uniform float aspect;
varying vec2 vUv;

// ACES fitted (Stephen Hill), the same curve three.js uses.
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFitted(vec3 color) {
  const mat3 inputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = inputMat * color;
  color = RRTAndODTFit(color);
  return clamp(outputMat * color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec4 fog = texture2D(tFog, vUv);
  vec3 hdr = texture2D(tScene, vUv).rgb * fog.a + fog.rgb;
  hdr += texture2D(tBloom, vUv).rgb * bloomStrength;
  hdr *= exposure * whiteBalance;
  // Contrast in log space about middle grey keeps the highlights from clipping first.
  hdr = 0.18 * exp2((log2(max(hdr, vec3(1e-6)) / 0.18)) * contrast);
  float luma = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
  hdr = max(mix(vec3(luma), hdr, saturation), 0.0);
  vec3 color = acesFitted(hdr);
  vec2 v = (vUv - 0.5) * vec2(aspect, 1.0);
  color *= mix(1.0, smoothstep(1.15, 0.25, length(v)), vignette);
  color = toSRGB(color);
  // Dither against banding in the sky and fog gradients.
  color += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}`

function target(width: number, height: number) {
  const t = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  t.texture.generateMipmaps = false
  return t
}

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) {
  return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false })
}

/**
 * The scene renders into a multisampled HDR target (linear, no tone mapping) with a depth texture;
 * this turns it into the final image: volumetric haze at half resolution, bloom, colour grading
 * and tone mapping.
 */
export class PostProcessing {
  /** What MapScene renders the scene into. */
  readonly sceneTarget: THREE.WebGLRenderTarget
  private readonly fogTarget = target(1, 1)
  private readonly fogBlurTarget = target(1, 1)
  private readonly bloomDown: THREE.WebGLRenderTarget[] = []
  private readonly bloomUp: THREE.WebGLRenderTarget[] = []
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly quadScene = new THREE.Scene()
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly fog: THREE.ShaderMaterial
  private readonly blur: THREE.ShaderMaterial
  private readonly prefilter: THREE.ShaderMaterial
  private readonly down: THREE.ShaderMaterial
  private readonly up: THREE.ShaderMaterial
  private readonly composite: THREE.ShaderMaterial
  /** A 1x1 "no haze" texture (L = 0, T = 1) for when the volumetric pass is off. */
  private readonly clearFog: THREE.DataTexture
  private readonly blackTexture: THREE.DataTexture
  /** Haze tuning: density everywhere and extra density at the ground (per metre), ground layer height. */
  hazeDensity = 0.000008
  groundFogDensity = 0.00035
  groundFogHeight = 4
  /** How much sun / sky light the haze scatters towards the camera. */
  sunScatter = 0.12
  skyScatter = 0.6
  /** Camera height above the ground where the fog starts to fade, and where it is gone. */
  fadeStart = 25
  fadeEnd = 150
  private width = 1
  private height = 1
  private frame = 0

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private settings: PostSettings
  ) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType)
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture })
    this.sceneTarget.texture.generateMipmaps = false
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloomDown.push(target(1, 1))
      this.bloomUp.push(target(1, 1))
    }
    this.clearFog = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.clearFog.needsUpdate = true
    this.blackTexture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.blackTexture.needsUpdate = true

    this.fog = pass(
      FOG_FRAGMENT,
      {
        tDepth: { value: depthTexture },
        tShadow: { value: null },
        shadowMatrix: { value: new THREE.Matrix4() },
        invProjection: { value: new THREE.Matrix4() },
        cameraWorld: { value: new THREE.Matrix4() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color() },
        ambient: { value: new THREE.Color() },
        medium: { value: new THREE.Vector4() },
        range: { value: FOG_RANGE },
        anisotropy: { value: 0.5 },
        tTerrainHeight: { value: null },
        terrainHeightRes: { value: 1 },
        terrainRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        hasTerrain: { value: 0 },
        oceanLevel: { value: 0 },
        useShadow: { value: 0 },
        reversed: { value: 0 },
        frame: { value: 0 },
      },
      { STEPS: FOG_STEPS }
    )
    this.blur = pass(BLUR_FRAGMENT, { tInput: { value: this.fogTarget.texture }, texel: { value: new THREE.Vector2() } })
    this.prefilter = pass(BLOOM_PREFILTER, {
      tScene: { value: this.sceneTarget.texture },
      tFog: { value: this.fogBlurTarget.texture },
      texel: { value: new THREE.Vector2() },
      threshold: { value: 1.1 },
      knee: { value: 0.6 },
    })
    this.down = pass(BLOOM_DOWN, { tInput: { value: null }, texel: { value: new THREE.Vector2() } })
    this.up = pass(BLOOM_UP, { tLow: { value: null }, tCurrent: { value: null }, texel: { value: new THREE.Vector2() } })
    this.composite = pass(COMPOSITE_FRAGMENT, {
      tScene: { value: this.sceneTarget.texture },
      tFog: { value: this.fogBlurTarget.texture },
      tBloom: { value: this.bloomUp[0].texture },
      bloomStrength: { value: 0 },
      exposure: { value: 1 },
      whiteBalance: { value: new THREE.Vector3(1, 1, 1) },
      contrast: { value: 1 },
      saturation: { value: 1 },
      vignette: { value: 0 },
      aspect: { value: 1 },
    })

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.quad = new THREE.Mesh(geometry, this.composite)
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
    this.applySettings()
  }

  /** The terrain heightmap (Unity space; three.js z is mirrored) the ground fog follows, or null. */
  setTerrain(terrain: { heightTexture: THREE.Texture; heightRes: number; position: number[]; size: number[]; oceanLevel: number } | null) {
    const u = this.fog.uniforms
    u.hasTerrain.value = terrain ? 1 : 0
    u.tTerrainHeight.value = terrain?.heightTexture ?? null
    if (terrain) {
      u.terrainHeightRes.value = terrain.heightRes
      u.terrainRect.value.set(terrain.position[0], terrain.position[2], terrain.size[0], terrain.size[2])
      u.oceanLevel.value = terrain.oceanLevel
    }
  }

  setSettings(settings: PostSettings) {
    this.settings = settings
    this.applySettings()
  }

  private applySettings() {
    const u = this.composite.uniforms
    if (this.settings.enabled) {
      // Graded towards Rust's own look: brighter and softer than plain ACES, slightly warm.
      u.bloomStrength.value = 0.05
      u.exposure.value = 1.08
      u.whiteBalance.value.set(1.04, 1.0, 0.94)
      u.contrast.value = 0.86
      u.saturation.value = 0.9
      u.vignette.value = 0.22
    } else {
      u.bloomStrength.value = 0
      u.exposure.value = 0.9
      u.whiteBalance.value.set(1, 1, 1)
      u.contrast.value = 1
      u.saturation.value = 1
      u.vignette.value = 0
    }
    u.tBloom.value = this.settings.enabled ? this.bloomUp[0].texture : this.blackTexture
  }

  /** Drawing-buffer size, in pixels. */
  setSize(width: number, height: number) {
    this.width = width
    this.height = height
    this.sceneTarget.setSize(width, height)
    const hw = Math.max(1, Math.ceil(width / 2))
    const hh = Math.max(1, Math.ceil(height / 2))
    this.fogTarget.setSize(hw, hh)
    this.fogBlurTarget.setSize(hw, hh)
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const w = Math.max(1, Math.ceil(width / 2 ** (i + 1)))
      const h = Math.max(1, Math.ceil(height / 2 ** (i + 1)))
      this.bloomDown[i].setSize(w, h)
      this.bloomUp[i].setSize(w, h)
    }
    this.composite.uniforms.aspect.value = width / Math.max(1, height)
  }

  private draw(material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null) {
    this.quad.material = material
    this.renderer.setRenderTarget(output)
    this.renderer.render(this.quadScene, this.quadCamera)
  }

  /**
   * Call after the scene was rendered into sceneTarget: draws the finished frame to the canvas.
   * groundHeight is the ground (or sea) right under the camera.
   */
  render(camera: THREE.PerspectiveCamera, groundHeight: number, input: VolumetricInput) {
    this.frame = (this.frame + 1) % 64

    // Ground fog is for walking around and low flights: it fades out as the camera climbs, and the
    // pass is skipped altogether over the map.
    const height = camera.position.y - groundHeight
    const fade = (1 - THREE.MathUtils.smoothstep(height, this.fadeStart, this.fadeEnd)) * Math.max(0, this.settings.fog)
    const fogOn = this.settings.volumetric && fade > 0
    const fogTexture = fogOn ? this.fogBlurTarget.texture : this.clearFog
    this.composite.uniforms.tFog.value = fogTexture
    this.prefilter.uniforms.tFog.value = fogTexture
    if (fogOn) {
      const u = this.fog.uniforms
      u.invProjection.value.copy(camera.projectionMatrixInverse)
      u.cameraWorld.value.copy(camera.matrixWorld)
      u.reversed.value = camera.reversedDepth ? 1 : 0
      u.sunDir.value.copy(input.sunDirection)
      u.sunColor.value.copy(input.sunColor).multiplyScalar(this.sunScatter)
      u.ambient.value.copy(input.ambient).multiplyScalar(this.skyScatter)
      // A faint haze everywhere, thicker in a layer that hugs the ground around the camera.
      u.medium.value.set(groundHeight, 1 / this.groundFogHeight, this.groundFogDensity * input.heightFactor * fade, this.hazeDensity * input.distanceFactor * fade)
      const shadowTexture = input.shadow?.map?.depthTexture ?? null
      u.tShadow.value = shadowTexture
      u.useShadow.value = shadowTexture ? 1 : 0
      if (input.shadow) {
        u.shadowMatrix.value.copy(input.shadow.matrix)
      }
      u.frame.value = this.frame
      this.draw(this.fog, this.fogTarget)
      this.blur.uniforms.texel.value.set(1 / this.fogTarget.width, 1 / this.fogTarget.height)
      this.draw(this.blur, this.fogBlurTarget)
    }

    if (this.settings.enabled) {
      this.prefilter.uniforms.texel.value.set(1 / this.width, 1 / this.height)
      this.draw(this.prefilter, this.bloomDown[0])
      for (let i = 1; i < BLOOM_LEVELS; i++) {
        const source = this.bloomDown[i - 1]
        this.down.uniforms.tInput.value = source.texture
        this.down.uniforms.texel.value.set(1 / source.width, 1 / source.height)
        this.draw(this.down, this.bloomDown[i])
      }
      // The smallest level seeds the chain: its "up" is itself.
      let low = this.bloomDown[BLOOM_LEVELS - 1]
      for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
        this.up.uniforms.tLow.value = low.texture
        this.up.uniforms.tCurrent.value = this.bloomDown[i].texture
        this.up.uniforms.texel.value.set(0.5 / low.width, 0.5 / low.height)
        this.draw(this.up, this.bloomUp[i])
        low = this.bloomUp[i]
      }
    }

    this.draw(this.composite, null)
  }

  dispose() {
    this.sceneTarget.depthTexture?.dispose()
    this.sceneTarget.dispose()
    this.fogTarget.dispose()
    this.fogBlurTarget.dispose()
    for (const t of [...this.bloomDown, ...this.bloomUp]) {
      t.dispose()
    }
    for (const m of [this.fog, this.blur, this.prefilter, this.down, this.up, this.composite]) {
      m.dispose()
    }
    this.clearFog.dispose()
    this.blackTexture.dispose()
    this.quad.geometry.dispose()
  }
}
