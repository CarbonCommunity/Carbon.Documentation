import * as THREE from 'three'
import { TERRAIN_GLSL, terrainUniforms } from './terrain-renderer'
import type { TerrainField } from './terrain-field'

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

float waterHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float waterNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(waterHash(i), waterHash(i + vec2(1, 0)), u.x), mix(waterHash(i + vec2(0, 1)), waterHash(i + vec2(1, 1)), u.x), u.y);
}
// Octaves finer than a pixel (footprint = world size of one pixel) fade out instead of sparkling.
float octave(float frequency, float footprint) {
  return 1.0 - smoothstep(0.2, 0.5, frequency * footprint);
}
float waveHeight(vec2 p, float footprint) {
  float h = 0.0;
  h += waterNoise(p * 0.08 + vec2(time * 0.05, time * 0.03)) * 0.5 * octave(0.08, footprint);
  h += waterNoise(p * 0.21 - vec2(time * 0.07, -time * 0.04)) * 0.25 * octave(0.21, footprint);
  h += waterNoise(p * 0.55 + vec2(-time * 0.11, time * 0.09)) * 0.12 * octave(0.55, footprint);
  h += waterNoise(p * 1.4 + vec2(time * 0.2, time * 0.17)) * 0.05 * octave(1.4, footprint);
  return h;
}
vec3 waveNormal(vec2 p, float strength, float footprint) {
  float e = max(0.25, footprint * 0.5);
  float hx = waveHeight(p + vec2(e, 0.0), footprint) - waveHeight(p - vec2(e, 0.0), footprint);
  float hz = waveHeight(p + vec2(0.0, e), footprint) - waveHeight(p - vec2(0.0, e), footprint);
  return normalize(vec3(-hx * strength, 2.0 * e, -hz * strength));
}

// Shading in Unity space; viewDir points from the surface to the camera.
vec4 shadeWater(vec2 xz, float surfaceY, float depth, vec3 viewDir, float viewDistance, float flow) {
  float detail = 1.0 - smoothstep(200.0, 1500.0, viewDistance);
  vec2 dxz = fwidth(xz);
  float footprint = max(dxz.x, dxz.y);
  vec3 n = waveNormal(xz + vec2(0.0, -time * flow), mix(0.3, 2.4, detail), footprint);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, viewDir), 0.0), 5.0);
  vec3 reflected = reflect(-viewDir, n);
  vec3 sky = mix(horizonColor, skyColor, clamp(reflected.y * 2.0, 0.0, 1.0));
  // Waves finer than a pixel widen the sun's highlight instead of sparkling: lower the exponent with the
  // pixel footprint and keep the highlight's energy (normalised Blinn-Phong, (n + 2) / 2pi).
  float shininess = 380.0 / (1.0 + 12.0 * footprint * footprint);
  float spec = pow(max(dot(reflected, sunDirection), 0.0), shininess) * 6.0 * (shininess + 2.0) / 382.0 * step(0.0, sunDirection.y);
  float absorb = 1.0 - exp(-depth * 0.18);
  vec3 body = mix(shallowColor, deepColor, absorb) * (0.35 + 0.65 * max(sunDirection.y, 0.05));
  vec3 color = mix(body, sky, fresnel) + sunColor * spec;
  // Foam along the shore.
  float foam = (1.0 - smoothstep(0.0, 0.6, depth)) * (0.55 + 0.45 * waterNoise(xz * 1.7 + time * 0.3));
  color = mix(color, vec3(0.85), foam * 0.6 * detail);
  float alpha = mix(smoothstep(0.0, 2.5, depth) * 0.85 + 0.15, 1.0, fresnel);
  alpha = max(alpha, foam * 0.6 * detail);
  return vec4(color, clamp(alpha, 0.0, 1.0));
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

/**
 * The ocean (a plane at the server's ocean level reaching past the map) and rivers / lakes (a grid
 * displaced by the server's water map, cut away wherever the water isn't above the terrain).
 */
export class WaterRenderer {
  readonly group = new THREE.Group()
  private readonly uniforms: Record<string, THREE.IUniform>
  private readonly ocean: THREE.Mesh
  private rivers: THREE.Mesh | null = null

  constructor(private readonly field: TerrainField) {
    this.group.name = 'Water'
    this.uniforms = {
      ...terrainUniforms(field),
      time: { value: 0 },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(1, 1, 1) },
      skyColor: { value: new THREE.Color(0.35, 0.55, 0.85) },
      horizonColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
      shallowColor: { value: new THREE.Color(0.1, 0.35, 0.36) },
      deepColor: { value: new THREE.Color(0.01, 0.07, 0.12) },
      oceanLevel: { value: field.oceanLevel },
      tWaterHeight: { value: null },
      waterRes: { value: 1 },
    }

    // Ocean: dense near the map, then a coarse skirt out to the horizon.
    const extent = Math.max(field.size[0], field.size[2]) * 12
    const geometry = new THREE.PlaneGeometry(extent, extent, 64, 64)
    geometry.rotateX(-Math.PI / 2)
    const center = [field.position[0] + field.size[0] / 2, field.position[2] + field.size[2] / 2]
    geometry.translate(center[0], field.oceanLevel, center[1])
    this.ocean = new THREE.Mesh(
      geometry,
      waterMaterial(
        this.uniforms,
        /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vUnity;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vUnity = vec3(world.x, world.y, -world.z);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
        /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_COMMON}
varying vec3 vUnity;
void main() {
  // Past the terrain's edge the seabed carries on from the edge height and slopes away, so the
  // shallows fade out instead of ending in a hard square.
  vec2 edge = clamp(vUnity.xz, terrainRect.xy, terrainRect.xy + terrainRect.zw);
  float outside = distance(edge, vUnity.xz);
  float ground = terrainHeight(edge) - outside * 0.08;
  float depth = vUnity.y - ground;
  if (depth < -0.05) discard;
  vec3 camUnity = vec3(cameraPosition.x, cameraPosition.y, -cameraPosition.z);
  vec3 viewDir = normalize(camUnity - vUnity);
  vec4 color = shadeWater(vUnity.xz, vUnity.y, max(depth, 0.0), viewDir, distance(camUnity, vUnity), 0.0);
  gl_FragColor = color;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`
      )
    )
    this.ocean.frustumCulled = false
    this.ocean.renderOrder = 1
    this.group.add(this.ocean)
  }

  /** Rivers and lakes from the water map (heights above the ocean level). */
  setWaterMap() {
    const f = this.field
    if (!f.waterTexture || this.rivers) {
      return
    }
    this.uniforms.tWaterHeight.value = f.waterTexture
    this.uniforms.waterRes.value = f.waterRes
    const segments = Math.max(128, Math.min(768, Math.round((f.waterRes - 1) / 2)))
    const geometry = new THREE.PlaneGeometry(f.size[0], f.size[2], segments, segments)
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(f.position[0] + f.size[0] / 2, 0, f.position[2] + f.size[2] / 2)
    const sampleWater = /* glsl */ `
uniform sampler2D tWaterHeight;
uniform float waterRes;
uniform float oceanLevel;
float waterHeight(vec2 xz) {
  vec2 n = terrainUv(xz) * (waterRes - 1.0);
  ivec2 i0 = ivec2(floor(n));
  ivec2 i1 = min(i0 + 1, ivec2(int(waterRes) - 1));
  vec2 f = n - vec2(i0);
  float h00 = texelFetch(tWaterHeight, i0, 0).r;
  float h10 = texelFetch(tWaterHeight, ivec2(i1.x, i0.y), 0).r;
  float h01 = texelFetch(tWaterHeight, ivec2(i0.x, i1.y), 0).r;
  float h11 = texelFetch(tWaterHeight, i1, 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}`
    this.rivers = new THREE.Mesh(
      geometry,
      waterMaterial(
        this.uniforms,
        /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${TERRAIN_GLSL}
${sampleWater}
varying vec3 vUnity;
void main() {
  // The plane is authored in Unity space (the parent mirrors Z).
  vec2 xz = position.xz;
  float y = waterHeight(xz);
  vec4 world = modelMatrix * vec4(xz.x, y, xz.y, 1.0);
  vUnity = vec3(xz.x, y, xz.y);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
        /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_COMMON}
${sampleWater}
varying vec3 vUnity;
void main() {
  float surface = waterHeight(vUnity.xz);
  float depth = surface - terrainHeight(vUnity.xz);
  // The ocean plane covers everything at sea level.
  if (depth < 0.03 || surface < oceanLevel + 0.15) discard;
  vec3 camUnity = vec3(cameraPosition.x, cameraPosition.y, -cameraPosition.z);
  vec3 viewDir = normalize(camUnity - vUnity);
  vec4 color = shadeWater(vUnity.xz, surface, depth, viewDir, distance(camUnity, vUnity), 0.6);
  gl_FragColor = color;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`
      )
    )
    this.rivers.frustumCulled = false
    this.rivers.renderOrder = 1
    this.group.add(this.rivers)
  }

  update(time: number, lighting: WaterLighting) {
    this.uniforms.time.value = time
    this.uniforms.sunDirection.value.copy(lighting.sunDirection)
    this.uniforms.sunColor.value.copy(lighting.sunColor)
    this.uniforms.skyColor.value.copy(lighting.skyColor)
    this.uniforms.horizonColor.value.copy(lighting.horizonColor)
  }

  dispose() {
    for (const mesh of [this.ocean, this.rivers]) {
      if (mesh) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      }
    }
  }
}
