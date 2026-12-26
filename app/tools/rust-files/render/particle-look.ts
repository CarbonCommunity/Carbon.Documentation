import * as THREE from 'three'
import type { EffectSystem } from '../effect'
import type { MaterialData, MaterialTexture } from '../unity/material'
import type { LoadedMesh } from './model-assets'
import type { ParticleSystem } from './particles'

/** `placed` ones stand in the world by themselves. The others turn to the viewer. */
type Facing = 'viewer' | 'upright' | 'stretched' | 'placed'

const enum Mode {
  Billboard = 0,
  Stretched = 1,
  Horizontal = 2,
  Vertical = 3,
  Mesh = 4,
}

const enum Alignment {
  View = 0,
  World = 1,
  Local = 2,
  Facing = 3,
  Velocity = 4,
}

interface Surface {
  isAdded: boolean
  isLit: boolean
  /** Holes instead of transparency. */
  isCutOut: boolean
  /** The colors are already multiplied with how opaque they are. */
  isMultiplied: boolean
  map: MaterialTexture | null
  tint: [number, number, number, number]
  /** Light it gives off by itself, on top. */
  glow: [number, number, number]
  /** Smoke with light from six sides in two pictures. */
  sides: [MaterialTexture, MaterialTexture] | null
  /** Its fire, which cools down as a particle gets older. */
  fire: { map: MaterialTexture; strength: number; /** It only says where the picture itself glows. */ isMask: boolean } | null
  /** The picture has a shape in each channel, and this says which one. */
  channel: [number, number, number, number] | null
  isBlended: boolean
}

type Rgba = [number, number, number, number]
const WHITE: Rgba = [1, 1, 1, 1]
const times = (c: Rgba, by: number, alpha = 1): Rgba => [c[0] * by, c[1] * by, c[2] * by, c[3] * alpha]

/** What the game's particle shaders do with their settings. Null for the ones that only bend the light behind them. */
export function surfaceOf({ shader, textures, colors, floats, keywords }: MaterialData): Surface | null {
  if (/Refraction|Distortion/i.test(shader)) {
    return null
  }
  const picture = (...names: string[]) => names.map((x) => textures[x]).find(Boolean) ?? null
  const surface: Surface = {
    isAdded: false,
    isLit: true,
    isCutOut: false,
    isMultiplied: false,
    map: picture('_MainTex', '_BaseColorMap', '_BaseMap'),
    tint: WHITE,
    glow: [0, 0, 0],
    sides: null,
    fire: null,
    channel: null,
    isBlended: keywords.some((x) => x.startsWith('_FRAMEBLENDINGMODE') && !x.endsWith('_OFF')),
  }
  const tint = colors._TintColor ?? WHITE
  if (/Pixel Add/.test(shader)) {
    return { ...surface, isAdded: true, isLit: false, map: picture('_EmissionMap', '_MainTex'), tint: times(tint, floats._ColorMultiplier ?? 1) }
  }
  if (/Additive \(HDR\)/.test(shader)) {
    return { ...surface, isAdded: true, isLit: false, tint: times(tint, floats._ColorMultiplier ?? 1) }
  }
  if (/Additive|Aurora/.test(shader)) {
    return { ...surface, isAdded: true, isLit: false, tint: times(colors._TintColor ?? [0.5, 0.5, 0.5, 0.5], 2) }
  }
  if (/6-Point/.test(shader)) {
    const { _LightmapPositive: positive, _LightmapNegative: negative, _EmissionMap: fire } = textures
    return {
      ...surface,
      sides: positive && negative ? [positive, negative] : null,
      fire: fire ? { map: fire, strength: floats._EmissionScale ?? 1, isMask: false } : null,
    }
  }
  if (/Pixel Lit Advanced|Emissive Flame/.test(shader)) {
    const fire = picture('_EmissionMap', '_EmisMask')
    return { ...surface, tint: [1, 1, 1, tint[3]], fire: fire ? { map: fire, strength: Math.min(floats._EmisMultiplier ?? 1, textures._EmissionMap ? 10 : 3), isMask: !textures._EmissionMap } : null }
  }
  if (/Blood/.test(shader)) {
    return { ...surface, tint, channel: colors._ChannelMask ?? [1, 0, 0, 0] }
  }
  if (/Premultiply/.test(shader)) {
    return { ...surface, isLit: false, isMultiplied: true }
  }
  if (/KriptoFX|Effects\/Explosions/.test(shader)) {
    return { ...surface, isLit: false, tint: times(tint, floats._ColorStrength ?? 1) }
  }
  if (/Standard Unlit/.test(shader)) {
    return { ...surface, isLit: false, tint: colors._Color ?? WHITE }
  }
  if (/^Particles\/Alpha Blended/.test(shader)) {
    return { ...surface, isLit: false, tint: times(colors._TintColor ?? [0.5, 0.5, 0.5, 0.5], 2, 2) }
  }
  if (/Particles\//.test(shader)) {
    const [r, g, b] = colors._EmisColor ?? [0, 0, 0]
    return { ...surface, isLit: !floats._Unlit, glow: [r, g, b], tint: /Water Drop/.test(shader) ? tint : WHITE, map: surface.map ?? picture('_CutOut') }
  }
  // Pieces of the world: shells, stones, splinters.
  return { ...surface, tint: colors._BaseColor ?? colors._Color ?? WHITE, isCutOut: keywords.includes('_ALPHATEST_ON') }
}

const VERTEX = /* glsl */ `
attribute vec3 iCenter;
attribute vec3 iSize;
attribute vec4 iTurn;
attribute vec4 iColor;
attribute vec3 iMotion;
attribute vec2 iFrame; // frame, part of its life
uniform vec2 sheet;
uniform vec3 pivot;
uniform vec2 stretch; // by its length, by its speed
uniform bool isBlended;
varying vec2 vUv;
varying vec2 vNextUv;
varying float vPart;
varying float vAge;
varying vec4 vColor;
varying vec3 vNormal2;
varying vec3 vRight;
varying vec3 vUp;
varying vec2 vCorner;

vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec2 onSheet(vec2 at, float frame) {
  float column = mod(frame, sheet.x);
  float row = floor(frame / sheet.x);
  return (at + vec2(column, sheet.y - 1.0 - row)) / sheet;
}

void main() {
  vec4 center = modelViewMatrix * vec4(iCenter, 1.0);
  vec3 corner = position + pivot;
  vCorner = position.xy;
  #if FACING == 2
    vec3 way = (modelViewMatrix * vec4(iMotion, 0.0)).xyz;
    float speed = length(way);
    way = speed > 1e-4 ? way / speed : vec3(0.0, 1.0, 0.0);
    vec3 side = cross(way, center.xyz);
    side = length(side) > 1e-5 ? normalize(side) : vec3(1.0, 0.0, 0.0);
    float reach = iSize.y * stretch.x + speed * stretch.y;
    center.xyz += way * reach * (position.x - 0.5) + side * iSize.x * position.y;
    vRight = way; vUp = side; vNormal2 = normalize(-center.xyz);
  #elif FACING == 3
    vec3 offset = turned(iTurn, corner * iSize);
    center = modelViewMatrix * vec4(iCenter + offset, 1.0);
    vNormal2 = normalize(normalMatrix * turned(iTurn, normal));
    vRight = normalize((modelViewMatrix * vec4(turned(iTurn, vec3(1.0, 0.0, 0.0)), 0.0)).xyz);
    vUp = normalize((modelViewMatrix * vec4(turned(iTurn, vec3(0.0, 1.0, 0.0)), 0.0)).xyz);
  #else
    float s = sin(-iTurn.z), c = cos(iTurn.z);
    vec2 flat2 = corner.xy * iSize.xy;
    flat2 = vec2(c * flat2.x - s * flat2.y, s * flat2.x + c * flat2.y);
    vRight = vec3(c, s, 0.0); vUp = vec3(-s, c, 0.0); vNormal2 = vec3(0.0, 0.0, 1.0);
    #if FACING == 1
      center.xyz += vec3(flat2.x, 0.0, 0.0) + normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * flat2.y;
    #else
      center.xy += flat2;
    #endif
  #endif
  float frame = floor(iFrame.x);
  float count = sheet.x * sheet.y;
  vUv = onSheet(uv, frame);
  vNextUv = onSheet(uv, mod(frame + 1.0, count));
  vPart = isBlended ? fract(iFrame.x) : 0.0;
  vAge = iFrame.y;
  vColor = iColor;
  gl_Position = projectionMatrix * center;
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D positiveMap;
uniform sampler2D negativeMap;
uniform sampler2D fireMap;
uniform bool hasMap;
uniform vec4 mapPlace;
uniform vec4 tint;
uniform vec3 glow;
uniform vec4 channel;
uniform float fire;
uniform float daylight;
varying vec2 vUv;
varying vec2 vNextUv;
varying float vPart;
varying float vAge;
varying vec4 vColor;
varying vec3 vNormal2;
varying vec3 vRight;
varying vec3 vUp;
varying vec2 vCorner;

vec4 pick(sampler2D from) { return mix(texture2D(from, vUv * mapPlace.xy + mapPlace.zw), texture2D(from, vNextUv * mapPlace.xy + mapPlace.zw), vPart); }

void main() {
  vec4 color = vColor * tint;
  vec4 texel = hasMap ? pick(map) : vec4(1.0);
  #ifdef BY_CHANNEL
    texel = vec4(vec3(1.0), dot(texel, channel));
  #endif
  color *= texel;
  // From above and a little to the side, with the sky around it.
  vec3 sun = normalize((viewMatrix * vec4(0.45, 0.85, -0.6, 0.0)).xyz);
  vec3 light = vec3(1.0);
  #ifdef SIDES
    vec4 positive = pick(positiveMap);
    vec4 negative = pick(negativeMap);
    vec3 at = vec3(dot(sun, normalize(vRight)), dot(sun, normalize(vUp)), -sun.z);
    vec3 weights = at * at;
    float sunlight = dot(mix(negative.rgb, positive.rgb, step(0.0, at)), weights);
    light = vec3(1.0, 0.95, 0.88) * sunlight * 1.6 + vec3(0.62, 0.68, 0.78) * dot(positive.rgb + negative.rgb, vec3(1.0 / 6.0)) * 0.9;
  #elif defined(LIT)
    #ifdef SOLID
      vec3 normal = normalize(vNormal2) * (gl_FrontFacing ? 1.0 : -1.0);
      light = vec3(0.42, 0.45, 0.5) + vec3(1.0, 0.95, 0.88) * max(dot(normal, sun), 0.0) * 1.1;
    #else
      // As round as a cloud is, though it is flat.
      vec2 out2 = vCorner * 1.5;
      vec3 normal = normalize(vRight * out2.x + vUp * out2.y + vec3(0.0, 0.0, 0.75));
      light = vec3(0.5, 0.52, 0.56) + vec3(1.0, 0.95, 0.88) * (0.5 + 0.5 * dot(normal, sun)) * 0.55;
    #endif
  #endif
  #if defined(LIT) || defined(SIDES)
    light *= daylight;
  #endif
  color.rgb = color.rgb * light + texel.rgb * vColor.rgb * glow;
  #ifdef FIRE
    color.rgb += pick(fireMap).rgb * fire * pow(1.0 - vAge, 2.0) * (MASKED > 0 ? texel.rgb : vec3(1.0));
  #endif
  #ifdef CUT_OUT
    if (color.a < 0.5) discard;
    color.a = 1.0;
  #elif defined(SOLID)
    color.a = clamp(vColor.a, 0.0, 1.0);
  #endif
  color.a = clamp(color.a, 0.0, 1.0);
  #ifdef MULTIPLIED
    color.rgb /= max(texel.a, 0.001);
  #endif
  // Light is added to what is behind it, everything else covers it. Faint light can still be very bright.
  gl_FragColor = vec4(color.rgb * (ADDED > 0 ? color.a : 1.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = ADDED > 0 ? vec4(gl_FragColor.rgb, 0.0) : vec4(gl_FragColor.rgb * color.a, color.a);
}
`

export type LoadPicture = (key: string, linear: boolean) => Promise<THREE.Texture | null>

const quad = new THREE.PlaneGeometry(1, 1)
const LAYOUT = { iCenter: 3, iSize: 3, iTurn: 4, iColor: 4, iMotion: 3, iFrame: 2 }

const spin = new THREE.Quaternion()
const base = new THREE.Quaternion()
const angles = new THREE.Euler()
const FORWARD = new THREE.Vector3(0, 0, 1)
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
const spare = new THREE.Vector3()
const color = new THREE.Color()

/** Draws one system: a picture that turns to the viewer, or a mesh, for each of its particles. */
export class ParticleLook {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  readonly loading: Promise<unknown>[] = []
  private readonly attributes: Record<string, THREE.InstancedBufferAttribute> = {}
  private readonly facing: Facing
  private readonly isSorted: boolean
  private readonly data: EffectSystem
  private readonly rotation = new THREE.Quaternion()
  private textures: THREE.Texture[] = []

  /** Null when nothing of it can be drawn here. */
  static make(system: ParticleSystem, material: MaterialData, mesh: LoadedMesh | null, load: LoadPicture) {
    const surface = surfaceOf(material)
    return surface && (system.data.look!.mode !== Mode.Mesh || mesh) ? new ParticleLook(system, surface, mesh, load) : null
  }

  private constructor(
    private readonly system: ParticleSystem,
    surface: Surface,
    mesh: LoadedMesh | null,
    load: LoadPicture
  ) {
    this.data = system.data
    const { mode, alignment, pivot, lengthScale, speedScale, order } = this.data.look!
    const isSolid = mode === Mode.Mesh
    this.facing =
      mode === Mode.Stretched ? 'stretched' : mode === Mode.Vertical ? 'upright' : mode === Mode.Billboard && (alignment === Alignment.View || alignment === Alignment.Facing) ? 'viewer' : 'placed'
    this.isSorted = !surface.isAdded
    this.rotation.setFromRotationMatrix(system.rotation)

    const geometry = new THREE.InstancedBufferGeometry()
    const source = isSolid ? mesh!.geometry : quad
    geometry.setIndex(source.index)
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = source.attributes[name]
      geometry.setAttribute(name, attribute ?? new THREE.BufferAttribute(new Float32Array(source.attributes.position.count * 2), 2))
    }
    for (const [name, size] of Object.entries(LAYOUT)) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(this.data.maxParticles * size), size)
      attribute.setUsage(THREE.DynamicDrawUsage)
      geometry.setAttribute(name, attribute)
      this.attributes[name] = attribute
    }
    geometry.instanceCount = 0

    // Meshes with a particle shader are as see-through as pictures are.
    const isOpaque = isSolid && surface.isLit && !surface.isAdded && !surface.sides && !surface.channel
    const { map } = surface
    const uniforms = {
      map: { value: null as THREE.Texture | null },
      positiveMap: { value: null as THREE.Texture | null },
      negativeMap: { value: null as THREE.Texture | null },
      fireMap: { value: null as THREE.Texture | null },
      hasMap: { value: false },
      mapPlace: { value: new THREE.Vector4(...(map?.scale ?? [1, 1]), ...(map?.offset ?? [0, 0])) },
      tint: { value: new THREE.Vector4(...surface.tint) },
      glow: { value: new THREE.Vector3(...surface.glow) },
      channel: { value: new THREE.Vector4(...(surface.channel ?? WHITE)) },
      fire: { value: surface.fire?.strength ?? 0 },
      daylight: { value: 1 },
      sheet: { value: new THREE.Vector2(this.data.frames?.columns ?? 1, this.data.frames?.rows ?? 1) },
      pivot: { value: new THREE.Vector3(...pivot) },
      stretch: { value: new THREE.Vector2(lengthScale, speedScale) },
      isBlended: { value: surface.isBlended },
    }
    const shader = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms,
      defines: {
        FACING: { viewer: 0, upright: 1, stretched: 2, placed: 3 }[this.facing],
        ADDED: surface.isAdded ? 1 : 0,
        ...(surface.isLit ? { LIT: '' } : {}),
        ...(isOpaque ? { SOLID: '' } : {}),
        ...(surface.isCutOut ? { CUT_OUT: '' } : {}),
        ...(surface.isMultiplied ? { MULTIPLIED: '' } : {}),
        ...(surface.sides ? { SIDES: '' } : {}),
        ...(surface.fire ? { FIRE: '', MASKED: surface.fire.isMask ? 1 : 0 } : {}),
        ...(surface.channel ? { BY_CHANNEL: '' } : {}),
      },
      transparent: true,
      depthWrite: isOpaque,
      side: isOpaque && !surface.isCutOut ? THREE.FrontSide : THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
    const use = (name: 'map' | 'positiveMap' | 'negativeMap' | 'fireMap', texture: MaterialTexture | null | undefined, linear: boolean) => {
      if (texture) {
        this.loading.push(
          load(texture.key, linear).then((loaded) => {
            if (loaded) {
              this.textures.push(loaded)
              uniforms[name].value = loaded
              uniforms.hasMap.value ||= name === 'map'
            }
          })
        )
      }
    }
    use('map', map, !!surface.channel)
    use('positiveMap', surface.sides?.[0], true)
    use('negativeMap', surface.sides?.[1], true)
    use('fireMap', surface.fire?.map, false)

    this.mesh = new THREE.Mesh(geometry, shader)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order + 1 + (isOpaque ? -0.5 : 0)
  }

  /** Has it look like the system is now. `camera` is where the viewer is, below the root of the effect. `daylight` goes from 0 to 1, for what doesn't glow. */
  update(camera: THREE.Vector3, daylight = 1) {
    this.mesh.material.uniforms.daylight.value = daylight
    let { particles } = this.system
    if (this.isSorted && particles.length > 1) {
      // What is far away goes first.
      const far = new Map(particles.map((x) => [x, x.position.distanceToSquared(camera)]))
      particles = [...particles].sort((a, b) => far.get(b)! - far.get(a)!)
    }
    const { iCenter, iSize, iTurn, iColor, iMotion, iFrame } = this.attributes
    const { isColorConverted } = this.data.look!
    particles.forEach((p, i) => {
      iCenter.setXYZ(i, p.position.x, p.position.y, p.position.z)
      iSize.setXYZ(i, p.size.x, p.size.y, p.size.z)
      const { r, g, b } = isColorConverted ? color.setRGB(p.color.x, p.color.y, p.color.z).convertSRGBToLinear() : color.setRGB(p.color.x, p.color.y, p.color.z)
      iColor.setXYZW(i, r, g, b, p.color.w)
      iMotion.setXYZ(i, p.motion.x, p.motion.y, p.motion.z)
      iFrame.setXY(i, p.frame, Math.min(p.age / p.lifetime, 1))
      if (this.facing === 'placed') {
        this.turnOf(p)
        iTurn.setXYZW(i, spin.x, spin.y, spin.z, spin.w)
      } else {
        iTurn.setXYZW(i, 0, 0, p.rotation.z, 0)
      }
    })
    this.mesh.geometry.instanceCount = particles.length
    this.mesh.visible = particles.length > 0
    for (const attribute of Object.values(this.attributes)) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, particles.length * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }

  private turnOf({ rotation, axis, motion }: ParticleSystem['particles'][number]) {
    const { mode, alignment } = this.data.look!
    if (mode === Mode.Mesh && !this.data.hasRotation3 && !this.data.spin?.slice(0, 2).some((x) => x.max !== 0)) {
      spin.setFromAxisAngle(axis, rotation.z)
    } else {
      spin.setFromEuler(angles.set(rotation.x, rotation.y, rotation.z, 'YXZ'))
    }
    if (mode === Mode.Horizontal) {
      spin.premultiply(FLAT)
    } else if (alignment === Alignment.Velocity && motion.lengthSq() > 1e-8) {
      spin.premultiply(base.setFromUnitVectors(FORWARD, spare.copy(motion).normalize()))
    } else if (alignment === Alignment.Local) {
      spin.premultiply(this.rotation)
    }
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.textures.forEach((x) => x.dispose())
  }
}
