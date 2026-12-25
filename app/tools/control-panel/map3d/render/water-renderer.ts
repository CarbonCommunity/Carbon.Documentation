import * as THREE from 'three'
import { CLOUD_SHADOW_PARS, CLOUD_SHADOW_UNIFORMS } from './clouds'
import { SceneCopy } from './scene-copy'
import { CLOUD_GLSL } from './sky-environment'
import { drawNoise, RIPPLE_NOISE } from './noise-texture'
import type { WorldVolume } from './environment-volumes'
import { TERRAIN_GLSL, terrainUniforms } from './terrain-renderer'
import { FRESH, type TerrainField } from './terrain-field'

export interface WaterLighting {
  sunDirection: THREE.Vector3 // Unity space, towards the sun
  sunColor: THREE.Color
  skyColor: THREE.Color
  horizonColor: THREE.Color
}

const WATER_COMMON = /* glsl */ `
${TERRAIN_GLSL}
uniform float time;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform vec3 skyColor;
uniform vec3 horizonColor;
uniform vec3 shallowColor;
uniform vec3 deepColor;

uniform sampler2D tRipples;
uniform sampler2D tBehind;
uniform sampler2D tBehindDepth;
uniform vec4 unproject; // z, w: depth to distance
uniform vec2 screenSize;
uniform mat4 worldToClip;
varying float vAhead;
${CLOUD_GLSL}
${CLOUD_SHADOW_PARS}

float behindAt(vec2 uv) {
  return min(abs(unproject.w) / max(abs(texture2D(tBehindDepth, uv).r + unproject.z), 1e-7), 20000.0);
}

// The sky a ripple mirrors, clouds included. d is in Unity space.
vec3 mirroredSky(vec3 d) {
  vec3 sky = mix(horizonColor, skyColor, pow(clamp(d.y, 0.0, 1.0), 0.42));
  float cloud = cloudDensity(cloudUv(vec3(d.x, d.y, -d.z))) * smoothstep(0.02, 0.24, d.y);
  float day = clamp(dot(skyColor, vec3(1.3)), 0.0, 1.0);
  return mix(sky, vec3(0.8, 0.86, 0.94) * day, cloud * 0.7);
}

// Shading in Unity space. viewDir points from the surface to the camera, waves holds the slope of the big
// waves and how high this point stands on them.
vec4 shadeWater(vec3 at, float depth, vec3 waves, vec3 viewDir, float viewDistance, float flow) {
  vec2 p = at.xz + vec2(0.0, -time * flow);
  bool below = viewDir.y < 0.0;
  float isSea = flow > 0.0 ? 0.0 : 1.0;

  // Ripples of three sizes drifting across each other. Far off, their picture's smaller versions even them out.
  vec2 fine = texture2D(tRipples, p * 0.19 + time * vec2(0.021, 0.016)).rg;
  vec2 slope = fine * 0.5;
  slope += texture2D(tRipples, vec2(p.y, -p.x) * 0.061 + time * vec2(-0.011, 0.009)).rg;
  slope += texture2D(tRipples, p * 0.0131 + time * vec2(0.0032, 0.0021)).rg * 0.8;
  slope *= flow > 0.0 ? 0.07 : 0.2;
  slope += waves.xy;
  float far = smoothstep(80.0, 1500.0, viewDistance);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  // What lies under this point, seen through the surface: the ripples bend the way there.
  vec2 screen = gl_FragCoord.xy / screenSize;
  float straight = behindAt(screen);
  float thick = max(straight - vAhead, 0.0);
  vec2 bend = (transpose(inverse(mat3(viewMatrix))) * vec3(n.x, 0.0, -n.z)).xy;
  vec2 bent = screen + bend * 0.5 * min(thick, 3.0) / (vAhead + 3.0);
  float behind = behindAt(bent);
  if (behind < vAhead) {
    // Something standing out of the water: it isn't seen through it.
    bent = screen;
    behind = straight;
  }
  vec3 bottom = at - viewDir * viewDistance * (behind / vAhead - 1.0);
  float under = max(at.y - bottom.y, 0.0);
  float path = distance(at, bottom);
  // The sun mirrored by wet sand doesn't come through the surface.
  vec3 through = texture2D(tBehind, bent).rgb;
  through /= max(1.0, max(through.r, max(through.g, through.b)) * (below ? 0.5 : 2.6));

  float light = clamp(dot(skyColor, vec3(0.2126, 0.7152, 0.0722)) / 0.2, 0.002, 1.0);
  light *= mix(1.0, cloudLight(vec3(at.x, at.y, -at.z)), 0.7);
  // Sunlight gathered by the ripples dances over the bottom.
  if (under < 6.0 && !below) {
    vec2 c = bottom.xz + sunDirection.xz * under;
    float a = texture2D(tRipples, c * 0.11 + time * 0.018).b;
    float b = texture2D(tRipples, c.yx * 0.13 - time * 0.015).b;
    float net = 1.0 - smoothstep(0.0, 0.11, abs(a - b));
    through *= 1.0 + net * 0.4 * light * smoothstep(0.05, 0.6, under) * exp(-under * 0.45) * (1.0 - far);
  }

  // Water takes the red out of light first and the blue last, along the whole way it travels.
  vec3 passed = exp(-(path * 0.6 + under) * vec3(0.62, 0.21, 0.15));
  if (flow > 0.0) {
    // Fresh water carries mud and plants.
    passed = exp(-(path * 0.6 + under) * vec3(0.85, 0.5, 0.55));
  }
  vec3 body = mix(flow > 0.0 ? vec3(0.07, 0.1, 0.085) : shallowColor, flow > 0.0 ? vec3(0.035, 0.07, 0.1) : deepColor, 1.0 - exp(-max(under, depth * 0.5) * 0.16)) * light;
  // Thin crests glow with the light behind them.
  float crest = clamp(waves.z * 1.6 + 0.35, 0.0, 1.0);
  float towards = pow(clamp(dot(-viewDir, sunDirection) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  body += shallowColor * light * crest * (0.12 + 0.35 * towards) * isSea;
  vec3 color = through * passed + body * (1.0 - passed);

  // Slopes that face away lie behind other ripples.
  float facing = max(dot(n, viewDir), max(viewDir.y, 0.0) * 0.5 + 0.02);
  float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
  // From afar the slopes that face the camera win, so the sea never mirrors like flat glass.
  fresnel = min(fresnel, mix(0.9, 0.55, far));

  if (!below) {
    vec3 mirrored = reflect(-viewDir, n);
    mirrored.y = max(mirrored.y, 0.03);
    mirrored = normalize(mirrored);
    vec3 sky = mirroredSky(mirrored);
    // Follow the mirrored ray across the picture, for buildings, trees and shores.
    if (viewDistance < 700.0 && fresnel > 0.04) {
      vec3 ray = vec3(mirrored.x, mirrored.y, -mirrored.z);
      vec3 from = vec3(at.x, at.y, -at.z);
      float reach = 0.35 + viewDistance * 0.012;
      float walked = reach * (0.5 + fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))));
      float last = 0.0;
      for (int i = 0; i < 18; i++) {
        vec4 clip = worldToClip * vec4(from + ray * walked, 1.0);
        vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
        if (clip.w < 0.1 || uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
        float over = clip.w - behindAt(uv);
        if (over > 0.0 && over < (walked - last) * 2.0 + 1.0) {
          float low = last;
          float high = walked;
          for (int j = 0; j < 4; j++) {
            float middle = (low + high) * 0.5;
            vec4 c = worldToClip * vec4(from + ray * middle, 1.0);
            vec2 muv = c.xy / c.w * 0.5 + 0.5;
            if (c.w > behindAt(muv)) { high = middle; uv = muv; } else { low = middle; }
          }
          vec2 rim = smoothstep(vec2(0.0), vec2(0.08, 0.03), uv) * smoothstep(vec2(0.0), vec2(0.08, 0.03), 1.0 - uv);
          sky = mix(sky, texture2D(tBehind, uv).rgb, rim.x * rim.y);
          break;
        }
        last = walked;
        reach *= 1.32;
        walked += reach;
      }
    }
    // No mirror right at the edge, where water is a film over the sand.
    color = mix(color, sky, fresnel * smoothstep(0.0, 0.25, thick));

    // The sun's glint. Ripples too small to see spread it.
    float shininess = mix(900.0, 90.0, smoothstep(5.0, 500.0, viewDistance));
    float spec = pow(max(dot(reflect(-viewDir, n), sunDirection), 0.0), shininess) * shininess * 0.009 * step(0.0, sunDirection.y);
    color += sunColor * min(spec, 6.0) * smoothstep(0.0, 0.4, thick);
  } else {
    // From below: the world above through a bright window, and dark water around it.
    color = mix(through, body, clamp(1.0 - abs(dot(n, viewDir)) * 1.35, 0.0, 0.92));
  }

  // Foam: lines that roll up the shore, a rim around what stands in the water, crests and thin streaks at sea.
  float blotch = texture2D(tRipples, p * 0.09 + slope * 0.05 + time * 0.004).b;
  float lace = 1.0 - smoothstep(0.0, 0.1, abs(texture2D(tRipples, p * 0.23 - time * 0.006 + slope * 0.1).b - 0.53));
  float roll = fract(depth * 0.55 + time * 0.1 + texture2D(tRipples, p * 0.012).b * 1.4);
  float shore = isSea * smoothstep(0.72, 0.97, roll) * (1.0 - smoothstep(0.98, 1.0, roll)) * (1.0 - smoothstep(0.5, 2.4, depth));
  // Over a wide flat bed the water is shallow far from any shore: it takes the slope to tell the two apart.
  float ashore = 0.0;
  float edge = 0.0;
  if (isSea > 0.5 && depth < 2.4) {
    float here = terrainHeight(at.xz);
    vec2 rise = vec2(terrainHeight(at.xz + vec2(4.0, 0.0)), terrainHeight(at.xz + vec2(0.0, 4.0))) - here;
    float run = depth * 4.0 / max(length(rise), 0.04);
    // Waves only break where the ground rises. River mouths are flat, a few centimetres from the sea for a hundred metres.
    float slopes = smoothstep(0.1, 0.35, length(rise));
    ashore = (1.0 - smoothstep(6.0, 22.0, run)) * slopes;
    edge = (1.0 - smoothstep(0.8, 3.5, run)) * slopes;
  }
  shore *= (0.35 + 0.65 * lace) * ashore;
  float standing = (1.0 - smoothstep(0.02, 0.3, under)) * (1.0 - smoothstep(0.3, 0.7, under / max(depth, 0.01))) * smoothstep(0.1, 0.35, depth);
  float rim = isSea * max((1.0 - smoothstep(0.02, 0.3, depth)) * edge, standing) * smoothstep(0.4, 0.62, blotch);
  float caps = isSea * smoothstep(0.17, 0.4, waves.z) * lace * smoothstep(0.5, 0.65, blotch);
  float streak = texture2D(tRipples, vec2(p.x * 0.55 + p.y * 0.83, (p.y * 0.55 - p.x * 0.83) * 0.16) * 0.011 + time * 0.0007).b;
  float open = isSea * (1.0 - smoothstep(0.0, 0.014, abs(streak - 0.55))) * smoothstep(0.5, 0.68, blotch) * smoothstep(1.0, 5.0, depth);
  float foam = clamp(shore * 0.85 + rim * 0.6 + caps * 0.6 + open * 0.2, 0.0, 0.9);
  color = mix(color, vec3(0.66, 0.78, 0.92) * light, below ? foam * 0.3 : foam);
  return vec4(color, smoothstep(0.0, 0.05, max(thick, 0.02 * viewDistance * step(100.0, viewDistance))));
}
`

/** The sea's rolling waves: height, and its slope, at a point. Same code for the shape and the light on it. */
const WAVES = /* glsl */ `
vec3 seaWaves(vec2 p, float strength) {
  vec3 sum = vec3(0.0);
  float size = 0.17;
  float number = 0.17;
  float turn = 0.6;
  for (int i = 0; i < 6; i++) {
    vec2 dir = vec2(cos(turn), sin(turn));
    float phase = dot(dir, p) * number + time * sqrt(9.81 * number) * 0.8 + float(i) * 1.7;
    // Sharp crests and wide troughs.
    float height = size * exp(sin(phase) - 1.0);
    vec2 slope = dir * height * cos(phase) * number;
    sum += vec3(slope, height - size * 0.47);
    // Each wave rides on the ones before it.
    p -= slope * 1.5;
    size *= 0.66;
    number *= 1.55;
    turn += 1.9 + float(i) * 0.7;
  }
  return sum * strength;
}
// Waves calm down in the shallows and too far off to see.
float seaStrength(float depth, float distanceAway) {
  return (0.12 + 0.88 * smoothstep(0.3, 7.0, depth)) * (1.0 - smoothstep(250.0, 1100.0, distanceAway));
}
`

function waterMaterial(uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string) {
  return new THREE.ShaderMaterial({
    // Fog uniforms are per material; the water uniforms are shared objects, updated once per frame.
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: true,
    fog: true,
    side: THREE.DoubleSide,
  })
}

/** A disc of rings around (0, 0), each a bit further from the last than the one before. */
function ringGeometry(radius: number) {
  const around = 224
  const rings = 120
  const positions = new Float32Array((rings * around + 1) * 3)
  const indices: number[] = []
  const grow = Math.pow(radius / 1.5, 1 / (rings - 1))
  for (let ring = 0; ring < rings; ring++) {
    const distance = 1.5 * Math.pow(grow, ring)
    for (let i = 0; i < around; i++) {
      const angle = ((i + (ring % 2) * 0.5) / around) * Math.PI * 2
      const at = (ring * around + i + 1) * 3
      positions[at] = Math.cos(angle) * distance
      positions[at + 2] = Math.sin(angle) * distance
      const next = (i + 1) % around
      const a = ring * around + i + 1
      const b = ring * around + next + 1
      if (ring === 0) {
        indices.push(0, b, a)
      } else {
        const c = a - around
        const d = b - around
        indices.push(c, b, a, c, d, b)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

/** The most dry rooms that water is kept out of at once. Only those that reach the surface matter. */
const DRY_ROOMS = 32
/** The sea is looked for again once the land has been left alone for this long (ms). */
const SETTLED = 200

const DRY = /* glsl */ `
uniform sampler2D tSea;
uniform vec4 dryRooms[${DRY_ROOMS * 3}];
uniform int dryCount;
bool isInDryRoom(vec3 p) {
  for (int i = 0; i < dryCount; i++) {
    vec4 q = vec4(p, 1.0);
    vec3 a = abs(vec3(dot(dryRooms[i * 3], q), dot(dryRooms[i * 3 + 1], q), dot(dryRooms[i * 3 + 2], q)));
    if (max(a.x, max(a.y, a.z)) < 0.5) return true;
  }
  return false;
}
`

/** Rivers and lakes are drawn in this many tiles a side, and only those that have some. */
const TILES = 64
/** A corner of their surface at every so many cells of the water map. */
const STEP = 2

/**
 * The surface of rivers and lakes. The game only fills in the water map where there is water, and has it far below the
 * ground everywhere else. So the surface goes on level under the banks, and the ground is what ends it, as in the game.
 */
const FRESH_WATER = /* glsl */ `
uniform sampler2D tWaterHeight;
uniform float waterRes;
uniform float oceanLevel;
bool isFresh(float height) {
  return height > oceanLevel + ${FRESH.toFixed(2)};
}
float waterTexel(ivec2 i) {
  return texelFetch(tWaterHeight, clamp(i, ivec2(0), ivec2(int(waterRes) - 1)), 0).r;
}
`

/**
 * The ocean (rings around the camera, at the server's ocean level reaching past the map) and rivers / lakes (a grid
 * displaced by the server's water map, cut away wherever the water isn't above the terrain).
 */
export class WaterRenderer {
  readonly group = new THREE.Group()
  private readonly uniforms: Record<string, THREE.IUniform>
  private readonly ocean: THREE.Mesh
  private readonly copy: SceneCopy
  private copiedFrame = -1
  private frame = 0
  private readonly ripples: THREE.WebGLRenderTarget
  private rivers: THREE.Mesh<THREE.InstancedBufferGeometry> | null = null
  /** The lowest and highest water of each tile. The highest is -Infinity for one that is dry. */
  private readonly wet = new Float32Array(TILES * TILES * 2)
  private dry: { x0: number; z0: number; x1: number; z1: number } | null = null
  private readonly box = new THREE.Box3()

  constructor(
    private readonly field: TerrainField,
    renderer: THREE.WebGLRenderer,
    clouds: Record<string, THREE.IUniform>
  ) {
    this.copy = new SceneCopy(renderer)
    this.ripples = drawNoise(renderer, RIPPLE_NOISE)
    this.group.name = 'Water'
    this.uniforms = {
      ...terrainUniforms(field),
      time: { value: 0 },
      ...clouds,
      ...CLOUD_SHADOW_UNIFORMS,
      tBehind: { value: this.copy.target.texture },
      tBehindDepth: { value: this.copy.target.depthTexture },
      unproject: { value: new THREE.Vector4() },
      screenSize: { value: new THREE.Vector2(1, 1) },
      worldToClip: { value: new THREE.Matrix4() },
      tRipples: { value: this.ripples.texture },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(1, 1, 1) },
      skyColor: { value: new THREE.Color(0.35, 0.55, 0.85) },
      horizonColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
      shallowColor: { value: new THREE.Color(0.1, 0.215, 0.3) },
      deepColor: { value: new THREE.Color(0.06, 0.12, 0.29) },
      oceanLevel: { value: field.oceanLevel },
      tWaterHeight: { value: null },
      waterRes: { value: 1 },
      tSea: { value: field.sea.texture },
      dryRooms: { value: Array.from({ length: DRY_ROOMS * 3 }, () => new THREE.Vector4()) },
      dryCount: { value: 0 },
    }

    // Ocean: rings around the camera, close together near it and wide apart towards the horizon.
    const extent = Math.max(field.size[0], field.size[2]) * 6
    const geometry = ringGeometry(extent)
    this.ocean = new THREE.Mesh(
      geometry,
      waterMaterial(
        this.uniforms,
        /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${TERRAIN_GLSL}
uniform float time;
uniform float oceanLevel;
${WAVES}
varying vec3 vUnity;
varying float vAhead;
void main() {
  vec2 xz = position.xz + vec2(cameraPosition.x, -cameraPosition.z);
  vec2 edge = clamp(xz, terrainRect.xy, terrainRect.xy + terrainRect.zw);
  float depth = oceanLevel - terrainHeight(edge) + distance(edge, xz) * 0.08;
  float away = distance(vec3(xz.x, oceanLevel, -xz.y), cameraPosition);
  // Rings too far apart to carry a wave leave it to the light alone.
  float height = seaWaves(xz, seaStrength(depth, away * 2.5)).z;
  vUnity = vec3(xz.x, oceanLevel + height, xz.y);
  vec4 world = vec4(vUnity.x, vUnity.y, -vUnity.z, 1.0);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  vAhead = -mvPosition.z;
  #include <fog_vertex>
}`,
        /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_COMMON}
${WAVES}
${DRY}
uniform float oceanLevel;
varying vec3 vUnity;
void main() {
  // Past the terrain's edge the seabed carries on from the edge height and slopes away, so the
  // shallows fade out instead of ending in a hard square.
  vec2 edge = clamp(vUnity.xz, terrainRect.xy, terrainRect.xy + terrainRect.zw);
  float outside = distance(edge, vUnity.xz);
  float ground = terrainHeight(edge) - outside * 0.08;
  float depth = oceanLevel - ground;
  if (vUnity.y < ground - 0.05) discard;
  if (outside <= 0.0 && texture2D(tSea, terrainUv(vUnity.xz)).r < 0.5) discard;
  if (isInDryRoom(vUnity)) discard;
  vec3 camUnity = vec3(cameraPosition.x, cameraPosition.y, -cameraPosition.z);
  vec3 viewDir = normalize(camUnity - vUnity);
  float away = distance(camUnity, vUnity);
  vec4 color = shadeWater(vUnity, max(depth, 0.0), seaWaves(vUnity.xz, seaStrength(depth, away)), viewDir, away, 0.0);
  // Thins out over ground about as high as the sea, where the waves would come through in patches.
  color.a *= smoothstep(-0.02, 0.14, depth);
  gl_FragColor = color;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`
      )
    )
    this.ocean.frustumCulled = false
    this.ocean.onBeforeRender = this.takeCopy
    this.ocean.renderOrder = 1
    this.group.add(this.ocean)
  }

  /** Rivers and lakes from the water map (heights above the ocean level). */
  setWaterMap() {
    this.seaChanged()
    const f = this.field
    if (!f.waterTexture || this.rivers) {
      return
    }
    this.uniforms.tWaterHeight.value = f.waterTexture
    this.uniforms.waterRes.value = f.waterRes
    const segments = Math.max(4, Math.ceil((f.waterRes - 1) / TILES / STEP))
    // One tile, 1 by 1, drawn once for each place with water.
    const tile = new THREE.PlaneGeometry(1, 1, segments, segments).rotateX(-Math.PI / 2).translate(0.5, 0, 0.5)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', tile.getAttribute('position'))
    geometry.setIndex(tile.getIndex())
    geometry.setAttribute('tile', new THREE.InstancedBufferAttribute(new Float32Array(TILES * TILES * 2), 2).setUsage(THREE.DynamicDrawUsage))
    geometry.instanceCount = 0
    this.changed(f.position[0], f.position[2], f.position[0] + f.size[0], f.position[2] + f.size[2])
    this.rivers = new THREE.Mesh(
      geometry,
      waterMaterial(
        this.uniforms,
        /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${TERRAIN_GLSL}
${FRESH_WATER}
attribute vec2 tile;
varying vec3 vUnity;
varying float vAhead;
// Next to the water: as high as the closest of it.
float surfaceAt(ivec2 at) {
  float here = waterTexel(at);
  if (isFresh(here)) return here;
  for (int ring = 1; ring <= ${STEP + 1}; ring++) {
    float sum = 0.0;
    float count = 0.0;
    for (int z = -ring; z <= ring; z++) {
      for (int x = -ring; x <= ring; x++) {
        if (max(abs(x), abs(z)) != ring) continue;
        float near = waterTexel(at + ivec2(x, z));
        if (!isFresh(near)) continue;
        sum += near;
        count++;
      }
    }
    if (count > 0.0) return sum / count;
  }
  return oceanLevel;
}
void main() {
  // On the points of the water map, so none of the water is missed. In Unity space (the parent mirrors Z).
  vec2 at = floor((tile + position.xz) / ${TILES}.0 * (waterRes - 1.0) + 0.5);
  vec2 xz = terrainRect.xy + at / (waterRes - 1.0) * terrainRect.zw;
  float y = surfaceAt(ivec2(at));
  vec4 world = modelMatrix * vec4(xz.x, y, xz.y, 1.0);
  vUnity = vec3(xz.x, y, xz.y);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  vAhead = -mvPosition.z;
  #include <fog_vertex>
}`,
        /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_COMMON}
${FRESH_WATER}
${DRY}
varying vec3 vUnity;
void main() {
  // There is only water between points that have some. Without this it would run on over low land.
  ivec2 at = ivec2(floor(terrainUv(vUnity.xz) * (waterRes - 1.0)));
  if (!isFresh(max(max(waterTexel(at), waterTexel(at + ivec2(1, 0))), max(waterTexel(at + ivec2(0, 1)), waterTexel(at + 1))))) discard;
  float depth = vUnity.y - terrainHeight(vUnity.xz);
  if (depth < 0.01 || isInDryRoom(vUnity)) discard;
  vec3 camUnity = vec3(cameraPosition.x, cameraPosition.y, -cameraPosition.z);
  vec3 viewDir = normalize(camUnity - vUnity);
  vec4 color = shadeWater(vUnity, depth, vec3(0.0), viewDir, distance(camUnity, vUnity), 0.6);
  // At its mouth a river turns into the sea, which is below it there.
  if (texture2D(tSea, terrainUv(vUnity.xz)).r > 0.5 && terrainHeight(vUnity.xz) < oceanLevel) color.a *= smoothstep(${FRESH.toFixed(2)}, 1.0, vUnity.y - oceanLevel);
  gl_FragColor = color;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`
      )
    )
    this.rivers.frustumCulled = false
    this.rivers.onBeforeRender = this.takeCopy
    // After the sea, to show it through where they end in it.
    this.rivers.renderOrder = 2
    this.group.add(this.rivers)
  }

  /** The water or the ground under it is another here now (Unity space). */
  changed(x0: number, z0: number, x1: number, z1: number) {
    this.seaChanged()
    const dry = (this.dry ??= { x0, z0, x1, z1 })
    dry.x0 = Math.min(dry.x0, x0)
    dry.z0 = Math.min(dry.z0, z0)
    dry.x1 = Math.max(dry.x1, x1)
    dry.z1 = Math.max(dry.z1, z1)
  }

  /** The land or its topology is another, and with it where the sea is. */
  seaChanged() {
    this.changedAt = performance.now()
  }

  private changedAt = -1
  private isSeaKnown = false

  private findSea() {
    // At once for a new map. After that it takes too long to do while someone is still at it.
    if (this.changedAt < 0 || (this.isSeaKnown && performance.now() - this.changedAt < SETTLED)) return
    this.changedAt = -1
    this.isSeaKnown = true
    this.field.sea.refresh()
    this.rooms = null
  }

  private rooms: WorldVolume[] | null = null

  /** Hands the shaders the dry rooms that the surface of the water would go through. */
  private setRooms(rooms: WorldVolume[], camera: THREE.Vector3) {
    if (rooms === this.rooms) return
    this.rooms = rooms
    const { field } = this
    const far = ({ min, max }: WorldVolume) => Math.hypot((min.x + max.x) / 2 - camera.x, (min.z + max.z) / 2 - camera.z)
    // All but a few are boxes.
    const wet = rooms.filter(({ min, max, data }) => data.shape === 0 && [[min.x, min.z], [max.x, min.z], [min.x, max.z], [max.x, max.z], [(min.x + max.x) / 2, (min.z + max.z) / 2]].some(([x, z]) => {
      const level = field.waterLevelAt(x, z)
      return level > min.y - 1 && level < max.y + 1
    }))
    if (wet.length > DRY_ROOMS) wet.sort((a, b) => far(a) - far(b)).length = DRY_ROOMS
    wet.forEach(({ rows }, i) => {
      for (let row = 0; row < 3; row++) this.uniforms.dryRooms.value[i * 3 + row].fromArray(rows, row * 4)
    })
    this.uniforms.dryCount.value = wet.length
  }

  /** Looks where there is water that isn't the sea's. */
  private findWater() {
    const { x0, z0, x1, z1 } = this.dry!
    this.dry = null
    const { position, size, water, waterRes: res, heights, heightRes, oceanLevel } = this.field
    if (!water || !heights) return
    const cells = (res - 1) / TILES
    const scale = (heightRes - 1) / (res - 1)
    const tileOf = (at: number, from: number, span: number) => Math.min(TILES - 1, Math.max(0, Math.floor(((at - from) / span) * TILES)))
    for (let tz = tileOf(z0, position[2], size[2]); tz <= tileOf(z1, position[2], size[2]); tz++) {
      for (let tx = tileOf(x0, position[0], size[0]); tx <= tileOf(x1, position[0], size[0]); tx++) {
        let low = Infinity
        let high = -Infinity
        let isWet = false
        for (let z = Math.floor(tz * cells); z <= Math.min(res - 1, Math.ceil((tz + 1) * cells)); z++) {
          const ground = Math.round(z * scale) * heightRes
          for (let x = Math.floor(tx * cells); x <= Math.min(res - 1, Math.ceil((tx + 1) * cells)); x++) {
            const surface = water[z * res + x]
            if (surface <= oceanLevel + FRESH) continue
            if (surface < low) low = surface
            if (surface > high) high = surface
            // With some room, as the ground can be lower between the places looked at.
            isWet ||= surface > heights[ground + Math.round(x * scale)] - 3
          }
        }
        this.wet[(tz * TILES + tx) * 2] = low
        this.wet[(tz * TILES + tx) * 2 + 1] = isWet ? high : -Infinity
      }
    }
  }

  private placeTiles(frustum: THREE.Frustum) {
    if (!this.rivers) return
    if (this.dry) this.findWater()
    const { position, size } = this.field
    const { geometry } = this.rivers
    const tiles = geometry.getAttribute('tile') as THREE.InstancedBufferAttribute
    const { box, wet } = this
    let count = 0
    let isSame = true
    for (let i = 0; i < TILES * TILES; i++) {
      const high = wet[i * 2 + 1]
      if (high === -Infinity) continue
      const x = i % TILES
      const z = Math.floor(i / TILES)
      box.min.set(position[0] + (x / TILES) * size[0], wet[i * 2], position[2] + (z / TILES) * size[2])
      box.max.set(box.min.x + size[0] / TILES, high, box.min.z + size[2] / TILES)
      if (!frustum.intersectsBox(box)) continue
      isSame &&= tiles.array[count * 2] === x && tiles.array[count * 2 + 1] === z
      tiles.array[count * 2] = x
      tiles.array[count * 2 + 1] = z
      count++
    }
    geometry.instanceCount = count
    this.rivers.visible = count > 0
    if (!isSame) {
      tiles.clearUpdateRanges()
      tiles.addUpdateRange(0, count * 2)
      tiles.needsUpdate = true
    }
  }

  /** Right before the frame is drawn to a target: gets ready to copy what is behind the water. */
  beforeDraw(target: THREE.WebGLRenderTarget) {
    this.copy.resize(target.width, target.height)
    this.uniforms.screenSize.value.set(target.width, target.height)
    this.frame++
  }

  /** How far away everything solid is in this frame, where water is in front of it. Null without water in view. */
  get depthBehind() {
    return this.copiedFrame === this.frame ? this.copy.target.depthTexture : null
  }

  /** The first water of the frame takes the copy: by then everything solid is drawn. */
  private readonly takeCopy = (_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) => {
    const u = this.uniforms
    const p = camera.projectionMatrix.elements
    if ((camera as THREE.PerspectiveCamera).reversedDepth) {
      u.unproject.value.set(0, 0, p[10], p[14])
    } else {
      u.unproject.value.set(0, 0, -(1 - p[10]) / 2, p[14] / 2)
    }
    u.worldToClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.copy.take(this.frame)
    this.copiedFrame = this.frame
  }

  /** `frustum` is what the camera sees, `rooms` what is dry around it and `camera` where it is, all in Unity space. */
  update(time: number, lighting: WaterLighting, frustum: THREE.Frustum, rooms: WorldVolume[], camera: THREE.Vector3) {
    this.findSea()
    this.setRooms(rooms, camera)
    this.placeTiles(frustum)
    this.uniforms.time.value = time
    this.uniforms.sunDirection.value.copy(lighting.sunDirection)
    this.uniforms.sunColor.value.copy(lighting.sunColor)
    this.uniforms.skyColor.value.copy(lighting.skyColor)
    this.uniforms.horizonColor.value.copy(lighting.horizonColor)
  }

  dispose() {
    this.ripples.dispose()
    this.copy.dispose()
    for (const mesh of [this.ocean, this.rivers]) {
      if (mesh) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      }
    }
  }
}
