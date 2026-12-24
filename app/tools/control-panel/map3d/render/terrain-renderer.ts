import * as THREE from 'three'
import type { SplatType } from '../world/map-data'
import type { TerrainField } from './terrain-field'

/** Quads per side of one terrain patch; every quadtree node draws one patch. */
const PATCH = 32
/** A node splits while the camera is closer than this many node sizes. */
const SPLIT_FACTOR = 2.2

export const TERRAIN_GLSL = /* glsl */ `
uniform sampler2D tTerrainHeight;
uniform float terrainHeightRes;
uniform vec4 terrainRect; // x, z, size x, size z

vec2 terrainUv(vec2 xz) {
  return clamp((xz - terrainRect.xy) / terrainRect.zw, 0.0, 1.0);
}

float terrainHeight(vec2 xz) {
  vec2 n = terrainUv(xz) * (terrainHeightRes - 1.0);
  ivec2 i0 = ivec2(floor(n));
  ivec2 maxIndex = ivec2(int(terrainHeightRes) - 1);
  ivec2 i1 = min(i0 + 1, maxIndex);
  vec2 f = n - vec2(i0);
  float h00 = texelFetch(tTerrainHeight, i0, 0).r;
  float h10 = texelFetch(tTerrainHeight, ivec2(i1.x, i0.y), 0).r;
  float h01 = texelFetch(tTerrainHeight, ivec2(i0.x, i1.y), 0).r;
  float h11 = texelFetch(tTerrainHeight, i1, 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}
`

export function terrainUniforms(field: TerrainField) {
  return {
    tTerrainHeight: { value: field.heightTexture },
    terrainHeightRes: { value: field.heightRes },
    terrainRect: { value: new THREE.Vector4(field.position[0], field.position[2], field.size[0], field.size[2]) },
  }
}

/** Unit patch [0,1]² with PATCH² quads plus a skirt ring (position.y = 1 marks skirt vertices). */
function buildPatchGeometry(): THREE.InstancedBufferGeometry {
  const n = PATCH
  const positions: number[] = []
  const indices: number[] = []
  for (let z = 0; z <= n; z++) {
    for (let x = 0; x <= n; x++) {
      positions.push(x / n, 0, z / n)
    }
  }
  const index = (x: number, z: number) => z * (n + 1) + x
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const a = index(x, z)
      const b = index(x + 1, z)
      const c = index(x, z + 1)
      const d = index(x + 1, z + 1)
      indices.push(a, c, b, b, c, d)
    }
  }
  // Skirts: a lowered copy of each edge, stitched to it, hides cracks between patches of different sizes.
  const edges: [number, number][][] = [
    Array.from({ length: n + 1 }, (_, i) => [i, 0] as [number, number]),
    Array.from({ length: n + 1 }, (_, i) => [n, i] as [number, number]),
    Array.from({ length: n + 1 }, (_, i) => [n - i, n] as [number, number]),
    Array.from({ length: n + 1 }, (_, i) => [0, n - i] as [number, number]),
  ]
  for (const edge of edges) {
    const start = positions.length / 3
    for (const [x, z] of edge) {
      positions.push(x / n, 1, z / n)
    }
    for (let i = 0; i < edge.length - 1; i++) {
      const top0 = index(edge[i][0], edge[i][1])
      const top1 = index(edge[i + 1][0], edge[i + 1][1])
      const bottom0 = start + i
      const bottom1 = start + i + 1
      indices.push(top0, top1, bottom0, top1, bottom1, bottom0)
    }
  }
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

/** Something drawn on top of the ground's own look, such as the map editor's brush. */
export interface TerrainOverlay {
  uniforms: Record<string, THREE.IUniform>
  declarations: string
  /** Adds to `totalEmissiveRadiance`, or changes `diffuseColor`. `vTerrainXZ` and `vTerrainHeight` are there. */
  fragment: string
}

/** Quads per side of what the ground casts its shadow with, and how much wider than the shadows' box it is. */
const CASTER_QUADS = 384
const CASTER_WIDE = 1.6

/**
 * The ground as something that casts: hills shade what is behind them, and no sun reaches tunnels through it.
 * It lies a little lower than it is seen, so that it never shades itself.
 */
export class TerrainCaster {
  readonly mesh: THREE.Mesh
  private readonly box = { value: new THREE.Vector4() }

  constructor(uniforms: Record<string, THREE.IUniform>) {
    const n = CASTER_QUADS
    const geometry = new THREE.PlaneGeometry(1, 1, n, n)
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, { casterBox: this.box })
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${TERRAIN_GLSL}\nuniform vec4 casterBox; // x, z, size, how much lower\nvarying vec2 vCasterUv;`)
        .replace(
          '#include <begin_vertex>',
          `vec2 casterAt = casterBox.xy + position.xy * casterBox.z;
vCasterUv = (casterAt - terrainRect.xy) / terrainRect.zw;
vec3 transformed = vec3(casterAt.x, terrainHeight(casterAt) - casterBox.w, casterAt.y);`
        )
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tAlpha;\nuniform float hasHoles;\nvarying vec2 vCasterUv;').replace(
        '#include <map_fragment>',
        `if (vCasterUv != clamp(vCasterUv, 0.0, 1.0)) discard;
if (hasHoles > 0.5 && texture2D(tAlpha, vCasterUv).r < 0.5) discard;`
      )
    }
    depth.customProgramCacheKey = () => 'terrain-caster'
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    this.mesh.customDepthMaterial = depth
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.name = 'Ground shadow'
  }

  /** Around a point (Unity space) for shadows that reach this far from it. */
  place(x: number, z: number, radius: number) {
    const size = radius * 2 * CASTER_WIDE
    const cell = size / CASTER_QUADS
    // On its own grid, so its shadows don't move along.
    this.box.value.set(Math.round(x / cell) * cell, Math.round(z / cell) * cell, size, 0.5 + cell * 0.35)
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.customDepthMaterial?.dispose()
  }
}

interface Node {
  x: number
  z: number
  size: number
  level: number
}

/**
 * Terrain as a quadtree of equal-resolution patches (finer near the camera), displaced on the GPU
 * from the server heightmap and shaded with its splat / biome maps, and Rust's own albedo and normal
 * texture arrays when the client bundles are loaded.
 */
export class TerrainRenderer {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>
  readonly caster: TerrainCaster
  canCast = false
  private material: THREE.MeshStandardMaterial
  private readonly geometry: THREE.InstancedBufferGeometry
  private readonly chunkAttribute: THREE.InstancedBufferAttribute
  private readonly chunkData: Float32Array
  private readonly maxLevel: number
  private readonly rootSize: number
  private readonly minMax: Float32Array[] = []
  private readonly uniforms: Record<string, THREE.IUniform>
  private readonly frustum = new THREE.Frustum()
  private readonly box = new THREE.Box3()

  /** Shader variant shown now, and the one asked for: a new one is built in the background first. */
  private shown = ''
  private wanted = ''
  private disposed = false

  constructor(
    private readonly field: TerrainField,
    private readonly prepare: (objects: THREE.Object3D[]) => Promise<void>,
    private readonly overlay: TerrainOverlay | null = null
  ) {
    this.geometry = buildPatchGeometry()
    const maxNodes = 4096
    this.chunkData = new Float32Array(maxNodes * 4)
    this.chunkAttribute = new THREE.InstancedBufferAttribute(this.chunkData, 4)
    this.chunkAttribute.setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('chunk', this.chunkAttribute)
    this.geometry.instanceCount = 0

    const spacing = field.size[0] / (field.heightRes - 1)
    const leaf = PATCH * spacing
    this.maxLevel = Math.max(0, Math.ceil(Math.log2(field.size[0] / leaf)))
    this.rootSize = leaf * Math.pow(2, this.maxLevel)
    this.buildMinMax(leaf)

    this.uniforms = {
      ...terrainUniforms(field),
      tTerrainNormal: { value: field.normalTexture },
      tSea: { value: field.sea.texture },
      tSplat0: { value: null },
      tSplat1: { value: null },
      tBiome: { value: null },
      tMacro: { value: null },
      tAlpha: { value: null },
      tAlbedoArray: { value: null },
      tNormalArray: { value: null },
      splatTint: { value: Array.from({ length: 40 }, () => new THREE.Vector3(1, 1, 1)) },
      splatOverlay: { value: Array.from({ length: 40 }, () => new THREE.Vector4(1, 1, 1, 0)) },
      splatOverlayParams: { value: Array.from({ length: 40 }, () => new THREE.Vector4(0, 1, 0, 1)) },
      splatTiling: { value: new Array(8).fill(5) },
      splatUvMix: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0.33, 5, 100)) },
      oceanLevel: { value: field.oceanLevel },
      hasHoles: { value: 0 },
    }

    this.material = this.createMaterial([])
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.name = 'Terrain'
    this.mesh.visible = false
    this.caster = new TerrainCaster(this.uniforms)
    this.prepare([this.caster.mesh]).then(() => (this.canCast = true))
    this.refreshMaps()
  }

  /** Re-reads the field's optional maps (splat, biome, alpha, macro colour) after they arrive. */
  refreshMaps() {
    const f = this.field
    this.uniforms.tSplat0.value = f.splatTextures?.[0] ?? null
    this.uniforms.tSplat1.value = f.splatTextures?.[1] ?? null
    this.uniforms.tBiome.value = f.biomeTexture
    this.uniforms.tMacro.value = f.macroTexture
    this.uniforms.tAlpha.value = f.alphaTexture
    this.uniforms.hasHoles.value = f.alphaTexture ? 1 : 0
    this.refreshVariant()
  }

  setSplats(splats: SplatType[] | null) {
    if (!splats) {
      return
    }
    const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
    for (let layer = 0; layer < Math.min(8, splats.length); layer++) {
      const splat = splats[layer]
      this.uniforms.splatTiling.value[layer] = splat.tiling > 0 ? splat.tiling : 5
      this.uniforms.splatUvMix.value[layer].set(splat.uvMixMult || 1, splat.uvMixStart, Math.max(1, splat.uvMixDist))
      for (let b = 0; b < 5; b++) {
        const biome = splat.biomes[b]
        this.uniforms.splatTint.value[layer * 5 + b].set(srgbToLinear(biome.color[0]), srgbToLinear(biome.color[1]), srgbToLinear(biome.color[2]))
        this.uniforms.splatOverlay.value[layer * 5 + b].set(srgbToLinear(biome.overlay[0]), srgbToLinear(biome.overlay[1]), srgbToLinear(biome.overlay[2]), biome.overlay[3])
        this.uniforms.splatOverlayParams.value[layer * 5 + b].set(biome.smoothness, biome.normalIntensity, biome.blendFactor, biome.blendFalloff)
      }
    }
  }

  /** Rust's terrain albedo / normal Texture2DArrays (8 layers each). */
  setTextureArrays(albedo: THREE.Texture | null, normal: THREE.Texture | null) {
    this.uniforms.tAlbedoArray.value = albedo
    this.uniforms.tNormalArray.value = normal
    this.refreshVariant()
  }

  private createMaterial(defines: string[]) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide })
    material.onBeforeCompile = (shader) => this.patchShader(shader)
    material.customProgramCacheKey = () => `terrain:${defines.join()}${this.overlay ? ':overlay' : ''}`
    material.defines = Object.fromEntries(defines.map((name) => [name, '']))
    return material
  }

  /** Swaps to the shader for the maps there are now, once it is built. */
  private refreshVariant() {
    const u = this.uniforms
    const defines: string[] = []
    if (u.tAlbedoArray.value && u.tNormalArray.value) defines.push('USE_ARRAYS')
    if (u.tSplat0.value && u.tMacro.value) defines.push('USE_SPLAT')
    if (u.tAlpha.value) defines.push('USE_HOLES')
    const variant = `v:${defines.join()}`
    if (variant === this.wanted) {
      return
    }
    this.wanted = variant
    if (variant === this.shown) {
      return
    }
    const material = this.createMaterial(defines)
    const probe = new THREE.Mesh(this.geometry, material)
    probe.receiveShadow = true
    this.prepare([probe]).then(() => {
      if (this.disposed || this.wanted !== variant) {
        material.dispose()
        return
      }
      this.shown = variant
      this.material.dispose()
      this.material = material
      this.mesh.material = material
      this.mesh.visible = true
    })
  }

  /** Min / max heights per quadtree node, from the leaves up, for frustum culling. */
  private buildMinMax(leaf: number) {
    const spacing = this.field.size[0] / (this.field.heightRes - 1)
    this.leafSamples = Math.max(1, Math.round(leaf / spacing))
    for (let l = 0; l <= this.maxLevel; l++) {
      this.minMax[l] = new Float32Array(Math.pow(4, l) * 2)
    }
    this.updateBounds(0, 0, this.field.heightRes - 1, this.field.heightRes - 1)
  }

  private leafSamples = 1

  /** Call after heights changed, with the first and last samples that did. */
  updateBounds(fromX: number, fromZ: number, toX: number, toZ: number) {
    const f = this.field
    const res = f.heightRes
    const heights = f.heights!
    const { leafSamples } = this
    const cells = Math.pow(2, this.maxLevel)
    const level = this.minMax[this.maxLevel]
    // Neighbours share the samples on their edge.
    let cx0 = Math.max(0, Math.floor((fromX - 1) / leafSamples))
    let cz0 = Math.max(0, Math.floor((fromZ - 1) / leafSamples))
    let cx1 = Math.min(cells - 1, Math.floor(toX / leafSamples))
    let cz1 = Math.min(cells - 1, Math.floor(toZ / leafSamples))
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        let min = Infinity
        let max = -Infinity
        const x0 = Math.min(res - 1, cx * leafSamples)
        const z0 = Math.min(res - 1, cz * leafSamples)
        const x1 = Math.min(res - 1, x0 + leafSamples)
        const z1 = Math.min(res - 1, z0 + leafSamples)
        for (let z = z0; z <= z1; z++) {
          for (let x = x0; x <= x1; x++) {
            const h = heights[z * res + x]
            if (h < min) min = h
            if (h > max) max = h
          }
        }
        level[(cz * cells + cx) * 2] = min
        level[(cz * cells + cx) * 2 + 1] = max
      }
    }
    for (let l = this.maxLevel - 1; l >= 0; l--) {
      const n = Math.pow(2, l)
      const child = this.minMax[l + 1]
      const out = this.minMax[l]
      cx0 >>= 1
      cz0 >>= 1
      cx1 >>= 1
      cz1 >>= 1
      for (let z = cz0; z <= cz1; z++) {
        for (let x = cx0; x <= cx1; x++) {
          let min = Infinity
          let max = -Infinity
          for (let dz = 0; dz < 2; dz++) {
            for (let dx = 0; dx < 2; dx++) {
              const i = ((z * 2 + dz) * n * 2 + (x * 2 + dx)) * 2
              min = Math.min(min, child[i])
              max = Math.max(max, child[i + 1])
            }
          }
          out[(z * n + x) * 2] = min
          out[(z * n + x) * 2 + 1] = max
        }
      }
    }
  }

  /**
   * Picks the patches to draw for this camera. `cameraUnity` is the camera position in Unity space
   * (the scene root mirrors Z), `viewProjection` maps Unity space to clip space.
   */
  update(cameraUnity: THREE.Vector3, viewProjection: THREE.Matrix4, reversedDepth: boolean) {
    this.frustum.setFromProjectionMatrix(viewProjection, THREE.WebGLCoordinateSystem, reversedDepth)
    const out: Node[] = []
    const maxX = this.field.position[0] + this.field.size[0]
    const maxZ = this.field.position[2] + this.field.size[2]
    const visit = (node: Node, ix: number, iz: number) => {
      if (node.x >= maxX - 1e-3 || node.z >= maxZ - 1e-3) {
        return // padding: the root grid is rounded up to a power of two
      }
      const cells = Math.pow(2, node.level)
      const mm = this.minMax[node.level]
      const i = (iz * cells + ix) * 2
      const min = mm ? mm[i] : this.field.position[1]
      const max = mm ? mm[i + 1] : this.field.position[1] + this.field.size[1]
      this.box.min.set(node.x, min - 1, node.z)
      this.box.max.set(node.x + node.size, max + 1, node.z + node.size)
      if (!this.frustum.intersectsBox(this.box)) {
        return
      }
      const distance = this.box.distanceToPoint(cameraUnity)
      if (node.level < this.maxLevel && distance < node.size * SPLIT_FACTOR) {
        const half = node.size / 2
        for (let dz = 0; dz < 2; dz++) {
          for (let dx = 0; dx < 2; dx++) {
            visit({ x: node.x + dx * half, z: node.z + dz * half, size: half, level: node.level + 1 }, ix * 2 + dx, iz * 2 + dz)
          }
        }
        return
      }
      out.push(node)
    }
    visit({ x: this.field.position[0], z: this.field.position[2], size: this.rootSize, level: 0 }, 0, 0)

    const count = Math.min(out.length, this.chunkData.length / 4)
    for (let i = 0; i < count; i++) {
      const node = out[i]
      // Clamp patches to the terrain edge (the root is padded up to a power of two).
      this.chunkData[i * 4] = node.x
      this.chunkData[i * 4 + 1] = node.z
      this.chunkData[i * 4 + 2] = node.size
      this.chunkData[i * 4 + 3] = Math.max(2, node.size / PATCH) * 2
    }
    this.chunkAttribute.clearUpdateRanges()
    this.chunkAttribute.addUpdateRange(0, count * 4)
    this.chunkAttribute.needsUpdate = true
    this.geometry.instanceCount = count
  }

  private patchShader(shader: THREE.WebGLProgramParametersWithUniforms) {
    Object.assign(shader.uniforms, this.uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
${TERRAIN_GLSL}
uniform sampler2D tTerrainNormal;
uniform sampler2D tSea;
attribute vec4 chunk;
varying float vSea;
varying vec2 vTerrainXZ;
varying float vTerrainHeight;
vec3 terrainNormalAt(vec2 xz) {
  vec2 uv = (terrainUv(xz) * (terrainHeightRes - 1.0) + 0.5) / terrainHeightRes;
  return texture2D(tTerrainNormal, uv).xyz * 2.0 - 1.0;
}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `vec2 terrainXZ = min(chunk.xy + position.xz * chunk.z, terrainRect.xy + terrainRect.zw);
vec3 objectNormal = terrainNormalAt(terrainXZ);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `float terrainY = terrainHeight(terrainXZ);
vTerrainXZ = terrainXZ;
vTerrainHeight = terrainY;
vSea = texture2D(tSea, terrainUv(terrainXZ)).r;
vec3 transformed = vec3(terrainXZ.x, terrainY - position.y * chunk.w, terrainXZ.y);`
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform vec4 terrainRect;
uniform float terrainHeightRes;
uniform sampler2D tTerrainNormal;
uniform sampler2D tSplat0;
uniform sampler2D tSplat1;
uniform sampler2D tBiome;
uniform sampler2D tMacro;
uniform sampler2D tAlpha;
uniform float oceanLevel;
#ifdef USE_ARRAYS
uniform sampler2DArray tAlbedoArray;
uniform sampler2DArray tNormalArray;
uniform vec3 splatTint[40];
uniform vec4 splatOverlay[40];
uniform vec4 splatOverlayParams[40]; // smoothness, normal intensity, blend factor, blend falloff
uniform float splatTiling[8];
uniform vec3 splatUvMix[8];
#endif
varying float vSea;
varying vec2 vTerrainXZ;
varying float vTerrainHeight;

vec2 terrainUvF(vec2 xz) { return clamp((xz - terrainRect.xy) / terrainRect.zw, 0.0, 1.0); }

float terrainHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float terrainNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(terrainHash(i), terrainHash(i + vec2(1, 0)), u.x), mix(terrainHash(i + vec2(0, 1)), terrainHash(i + vec2(1, 1)), u.x), u.y);
}

struct TerrainSurface { vec3 albedo; vec3 normal; float roughness; };

TerrainSurface terrainSurface(vec2 xz, vec3 baseNormal, float viewDistance) {
  TerrainSurface s;
  vec2 uv = terrainUvF(xz);
  s.normal = baseNormal;
  s.roughness = 0.92;
#ifdef USE_SPLAT
  vec3 macro = texture2D(tMacro, uv).rgb;
  s.albedo = macro;
#else
  // No splat map (plugin missing): shade by height and slope.
  float slope = 1.0 - baseNormal.y;
  vec3 grass = vec3(0.16, 0.2, 0.09);
  vec3 dirt = vec3(0.27, 0.22, 0.16);
  vec3 rock = vec3(0.3, 0.29, 0.27);
  vec3 sand = vec3(0.55, 0.5, 0.4);
  s.albedo = mix(grass, dirt, smoothstep(0.15, 0.3, slope));
  s.albedo = mix(s.albedo, rock, smoothstep(0.35, 0.55, slope));
  s.albedo = mix(sand, s.albedo, smoothstep(oceanLevel + 1.0, oceanLevel + 3.0, vTerrainHeight));
#endif
#if defined(USE_ARRAYS) && defined(USE_SPLAT)
  vec4 s0 = texture2D(tSplat0, uv);
  vec4 s1 = texture2D(tSplat1, uv);
  float weights[8] = float[8](s0.r, s0.g, s0.b, s0.a, s1.r, s1.g, s1.b, s1.a);
  vec4 b = texture2D(tBiome, uv);
  float bsum = dot(b, vec4(1.0));
  float jungle = max(0.0, 1.0 - bsum);
  b /= max(bsum + jungle, 1e-4);
  jungle /= max(bsum + jungle, 1e-4);

  vec3 albedoSum = vec3(0.0);
  vec2 normalSum = vec2(0.0);
  float smoothSum = 0.0;
  float heights[8];
  vec4 albedos[8];
  vec4 normals[8];
  float maxHeight = 0.0;
  for (int i = 0; i < 8; i++) {
    heights[i] = 0.0;
    if (weights[i] < 0.004) continue;
    vec2 tuv = xz / splatTiling[i];
    vec3 mixParams = splatUvMix[i];
    float far = clamp((viewDistance - mixParams.y) / mixParams.z, 0.0, 1.0);
    vec4 a = texture(tAlbedoArray, vec3(tuv, float(i)));
    vec4 n = texture(tNormalArray, vec3(tuv, float(i)));
    if (far > 0.0) {
      a = mix(a, texture(tAlbedoArray, vec3(tuv * mixParams.x, float(i))), far * 0.5);
      n = mix(n, texture(tNormalArray, vec3(tuv * mixParams.x, float(i))), far * 0.5);
    }
    albedos[i] = a;
    normals[i] = n;
    heights[i] = weights[i] + a.a * 0.5;
    maxHeight = max(maxHeight, heights[i]);
  }
  // Tangent frame: +X and +Z in world space, re-orthogonalised against the terrain normal.
  vec3 t = normalize(vec3(1.0, 0.0, 0.0) - baseNormal * baseNormal.x);
  vec3 bt = normalize(cross(baseNormal, t)) * -1.0;
  float total = 0.0;
  for (int i = 0; i < 8; i++) {
    if (weights[i] < 0.004) continue;
    float w = max(heights[i] - (maxHeight - 0.25), 0.0) * weights[i];
    if (w <= 0.0) continue;
    int base = i * 5;
    vec3 tint = splatTint[base] * b.r + splatTint[base + 1] * b.g + splatTint[base + 2] * b.b + splatTint[base + 3] * b.a + splatTint[base + 4] * jungle;
    vec4 ov = splatOverlay[base] * b.r + splatOverlay[base + 1] * b.g + splatOverlay[base + 2] * b.b + splatOverlay[base + 3] * b.a + splatOverlay[base + 4] * jungle;
    vec4 ovp = splatOverlayParams[base] * b.r + splatOverlayParams[base + 1] * b.g + splatOverlayParams[base + 2] * b.b + splatOverlayParams[base + 3] * b.a + splatOverlayParams[base + 4] * jungle;
    vec3 c = albedos[i].rgb * tint;
    // Normal array: A = X, G = Y, R = smoothness.
    vec2 nxy = vec2(normals[i].a, normals[i].g) * 2.0 - 1.0;
    float smoothness = normals[i].r;
    // Overlay: a coat (snow, dry grass, moss) settling on upward-facing detail, with its own colour,
    // smoothness and how much of the layer's normal shows through.
    if (ov.a > 0.0 && ovp.z > 0.0) {
      vec3 wn = normalize(t * nxy.x + bt * nxy.y + baseNormal * sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
      float coat = ov.a * clamp(pow(clamp(wn.y, 0.0, 1.0), max(ovp.w, 1e-3)) * ovp.z, 0.0, 1.0);
      c = mix(c, ov.rgb, coat);
      smoothness = mix(smoothness, ovp.x, coat);
      nxy *= mix(1.0, ovp.y, coat);
    }
    albedoSum += c * w;
    normalSum += nxy * w;
    smoothSum += smoothness * w;
    total += w;
  }
  if (total > 0.0) {
    s.albedo = albedoSum / total;
    vec2 nxy = normalSum / total;
    vec3 tn = vec3(nxy, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
    s.normal = normalize(t * tn.x + bt * tn.y + baseNormal * tn.z);
    s.roughness = clamp(1.0 - (smoothSum / total), 0.3, 1.0);
  }
  // Past a few kilometres the macro colour is steadier than tiled textures.
  s.albedo = mix(s.albedo, macro, smoothstep(1500.0, 3500.0, viewDistance));
#elif defined(USE_SPLAT)
  s.albedo *= 0.85 + 0.3 * terrainNoise(xz * 0.35) * terrainNoise(xz * 0.07 + 3.1);
#endif
  // Wet sand near the waterline. The floor of a canyon can be lower and dry.
  float wet = vSea * (1.0 - smoothstep(oceanLevel + 0.1, oceanLevel + 1.2, vTerrainHeight));
  s.albedo *= mix(1.0, 0.55, wet);
  s.roughness = mix(s.roughness, 0.35, wet);
  return s;
}`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_HOLES
  if (texture2D(tAlpha, terrainUvF(vTerrainXZ)).r < 0.5) discard;
#endif
  vec2 terrainNormalUv = (terrainUvF(vTerrainXZ) * (terrainHeightRes - 1.0) + 0.5) / terrainHeightRes;
  vec3 terrainBaseNormal = normalize(texture2D(tTerrainNormal, terrainNormalUv).xyz * 2.0 - 1.0);
  TerrainSurface terrain = terrainSurface(vTerrainXZ, terrainBaseNormal, length(vViewPosition));
  diffuseColor.rgb = terrain.albedo;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `float roughnessFactor = terrain.roughness;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        // Unity space → the mirrored three.js world (z flipped) → view space.
        /* glsl */ `normal = normalize((viewMatrix * vec4(terrain.normal.x, terrain.normal.y, -terrain.normal.z, 0.0)).xyz);`
      )
    if (this.overlay) {
      Object.assign(shader.uniforms, this.overlay.uniforms)
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${this.overlay.declarations}\nvoid main() {`)
        .replace('#include <emissivemap_fragment>', this.overlay.fragment)
    }
  }

  dispose() {
    this.disposed = true
    this.caster.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
