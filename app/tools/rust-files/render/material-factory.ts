import * as THREE from 'three'
import { shareTexture } from './gpu-textures'
import { PAINTED } from '../skin'
import { SIDE_STEP } from '../unity/builtin-meshes'
import type { MaterialData, MaterialTexture } from '../unity/material'

export type MaterialKind = 'skip' | 'standard' | 'foliage' | 'cliff' | 'cliffLod' | 'transparent' | 'decal'

export interface MaterialEntry {
  material: THREE.MeshStandardMaterial
  kind: MaterialKind
  /** Not for what lies on a surface, nor for what light mostly gets through: the shadow pass only knows solid or not. */
  castsShadow: boolean
  /** The generated shader reads vertex colours. */
  vertexColors: boolean
  /** Its textures repeat by how large the object is, so merging has to keep the size (static-merge.ts). */
  tiled: boolean
  /** Resolves once its textures are in (or failed). */
  loaded: Promise<unknown>
}

/** Loads (and caches) a texture by asset key; `linear` forces non-sRGB sampling. */
export type TextureLoader = (key: string, linear: boolean) => Promise<THREE.Texture | null>

/**
 * Terrain data shared with prop shaders: "biome layer" materials take their tint from the splat colour
 * of the biome they stand in, and terrain-blended materials (cliffs, rocks, shore ice) fade into the
 * terrain's own albedo where they meet it.
 */
export interface TerrainSharedUniforms {
  /** 0: lit as usual. 1: plain colour, 2: normal (see map3d/render/impostors.ts). */
  rustBake: { value: number }
  /** Where the wind blows (Unity x and z), how strong it is (0 = everything stands still), and seconds. */
  rustWind: { value: THREE.Vector4 }
  tTerrainBiome: THREE.IUniform<THREE.Texture | null>
  tTerrainHeightShared: THREE.IUniform<THREE.Texture | null>
  tSplat0Shared: THREE.IUniform<THREE.Texture | null>
  tSplat1Shared: THREE.IUniform<THREE.Texture | null>
  tAlbedoArrayShared: THREE.IUniform<THREE.Texture | null>
  tNormalArrayShared: THREE.IUniform<THREE.Texture | null>
  terrainRectShared: THREE.IUniform<THREE.Vector4>
  /** x: splat maps present, y: terrain albedo arrays present, z: ocean level, w: heightmap resolution. */
  terrainInfoShared: THREE.IUniform<THREE.Vector4>
  splatTintShared: THREE.IUniform<Float32Array>
  /** Linear overlay colour (rgb) and opacity (a). */
  splatOverlayShared: THREE.IUniform<Float32Array>
  /** Overlay smoothness, normal intensity, blend factor, blend falloff. */
  splatOverlayParamsShared: THREE.IUniform<Float32Array>
  splatTilingShared: THREE.IUniform<number[]>
}

export function createTerrainSharedUniforms(): TerrainSharedUniforms {
  return {
    rustBake: { value: 0 },
    rustWind: { value: new THREE.Vector4(0.83, 0.56, 0, 0) },
    tTerrainBiome: { value: null },
    tTerrainHeightShared: { value: null },
    tSplat0Shared: { value: null },
    tSplat1Shared: { value: null },
    tAlbedoArrayShared: { value: null },
    tNormalArrayShared: { value: null },
    terrainRectShared: { value: new THREE.Vector4(0, 0, 1, 1) },
    terrainInfoShared: { value: new THREE.Vector4(0, 0, 0, 1) },
    splatTintShared: { value: new Float32Array(40 * 3).fill(1) },
    splatOverlayShared: { value: Float32Array.from({ length: 40 * 4 }, (_, i) => (i % 4 === 3 ? 0 : 1)) },
    splatOverlayParamsShared: { value: Float32Array.from({ length: 40 * 4 }, (_, i) => i % 2) },
    splatTilingShared: { value: new Array(8).fill(5) },
  }
}

const SKIP_SHADER = /^(Hidden\/|Particles\/|UI\/|Sprites\/|Skybox\/|TextMeshPro)|Decal|Water|Billboard|Impostor|Glass Refraction|Fog|Volumetric|Lightshaft|\/Flare$|\/Pixelate$|\/BRZone$/i

/** Boards of signs and the like: whole surfaces with room for a picture, not decals. */
const PAINTABLE_SHADER = /StandardWith(Two)?Decal/

export function classifyMaterial(data: MaterialData): MaterialKind {
  const shader = data.shader
  // Mesh decals (DeferredMeshDecal): geometry laid just above a surface, e.g. monument roads and paving.
  if (shader?.startsWith('Rust/Standard Decal')) {
    return 'decal'
  }
  if (!shader || (SKIP_SHADER.test(shader) && !PAINTABLE_SHADER.test(shader))) {
    return 'skip'
  }
  if (shader.startsWith('Nature/Cliff_LOD')) {
    return 'cliffLod'
  }
  if (shader.startsWith('Nature/Cliff')) {
    return 'cliff'
  }
  if (/Foliage|Grass|Leaves|\bTree\b|Bark Branch|Vegetation/i.test(shader) || data.renderType === 'TreeLeaf') {
    return 'foliage'
  }
  // Its materials don't say so themselves: the shader always blends.
  if (data.shader.includes('Refraction') || data.keywords.includes('_ALPHABLEND_ON') || data.keywords.includes('_ALPHAPREMULTIPLY_ON') || data.renderType === 'Transparent' || data.renderQueue >= 3000) {
    return 'transparent'
  }
  return 'standard'
}

/** Like Unity, which has another curve for what is brighter than white. */
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : c < 1 ? Math.pow((c + 0.055) / 1.055, 2.4) : Math.pow(c, 2.2))

function solidTexture(rgba: [number, number, number, number], srgb: boolean) {
  const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat)
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.needsUpdate = true
  return texture
}

/** Stand-ins while a texture loads (or if it can't be decoded). */
const PLACEHOLDER = {
  white: solidTexture([255, 255, 255, 255], true),
  // Unity's "grey": neutral for ×2 detail blending.
  grey: solidTexture([128, 128, 128, 255], true),
  normal: solidTexture([128, 128, 255, 255], false),
  black: solidTexture([0, 0, 0, 255], true),
}
type Placeholder = keyof typeof PLACEHOLDER

/**
 * The white albedo placeholder per UV channel: the program variant depends on the map's channel,
 * so a material starts on the channel its real map will use and swapping the map in never recompiles.
 */
const WHITE_ON_UV1 = (() => {
  const t = PLACEHOLDER.white.clone()
  t.channel = 1
  return t
})()

/** Texture units every prop program needs besides its own maps: sun shadow map, environment map, environment volumes, shadows of the clouds, three.js's DFG LUT. */
const RESERVED_UNITS = 5

// ---------------------------------------------------------------------------------------------------
// GLSL shared by every generated program
// ---------------------------------------------------------------------------------------------------

const TERRAIN_HEIGHT_GLSL = /* glsl */ `
uniform sampler2D tTerrainHeightShared;
uniform vec4 terrainRectShared;
uniform vec4 terrainInfoShared;
vec2 rustTerrainUv(vec2 xz) { return clamp((xz - terrainRectShared.xy) / terrainRectShared.zw, 0.0, 1.0); }
float rustTerrainHeight(vec2 xz) {
  float res = max(terrainInfoShared.w, 2.0);
  vec2 n = rustTerrainUv(xz) * (res - 1.0);
  ivec2 i0 = ivec2(floor(n));
  ivec2 maxIndex = ivec2(int(res) - 1);
  ivec2 i1 = min(i0 + 1, maxIndex);
  vec2 f = n - vec2(i0);
  float h00 = texelFetch(tTerrainHeightShared, i0, 0).r;
  float h10 = texelFetch(tTerrainHeightShared, ivec2(i1.x, i0.y), 0).r;
  float h01 = texelFetch(tTerrainHeightShared, ivec2(i0.x, i1.y), 0).r;
  float h11 = texelFetch(tTerrainHeightShared, i1, 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}
`

const VARYINGS_GLSL = /* glsl */ `
varying vec4 vRustUv;      // xy: uv0, zw: uv1
varying vec4 vRustColor;
varying vec3 vUnityWorld;
varying vec3 vUnityNormal;
varying vec2 vRustExtra;   // x: per-instance random, y: height above the terrain
#ifdef RUST_UV2
varying vec2 vRustUv2;
#endif
`

const VERTEX_DECLS = /* glsl */ `
#ifndef USE_UV1
attribute vec2 uv1;
#endif
#if !defined( USE_COLOR ) && !defined( USE_COLOR_ALPHA )
attribute vec4 color;
#endif
#if defined( RUST_UV2 ) && !defined( USE_UV2 )
attribute vec2 uv2;
#endif
${VARYINGS_GLSL}
${TERRAIN_HEIGHT_GLSL}
#ifdef RUST_WIND
uniform vec4 rustWind;
uniform vec4 rustWindBend;
uniform vec4 rustWindShake;
#endif
#ifdef RUST_TILED
uniform vec3 rustTileScale;
uniform vec3 rustTileOffset;
#endif
`

const VERTEX_BODY = /* glsl */ `
{
  mat4 rustModel = modelMatrix;
  #ifdef USE_BATCHING
    rustModel = rustModel * batchingMatrix;
  #endif
  #ifdef USE_INSTANCING
    rustModel = rustModel * instanceMatrix;
  #endif
  vec4 rustWorld = rustModel * vec4( transformed, 1.0 );
  // The scene root mirrors Z (Unity is left-handed); undo it for Unity-space lookups.
  vUnityWorld = vec3( rustWorld.x, rustWorld.y, -rustWorld.z );
  vec3 rustN = normalize( mat3( rustModel ) * objectNormal );
  vUnityNormal = vec3( rustN.x, rustN.y, -rustN.z );
  vRustUv = vec4( uv, uv1 );
  #ifdef RUST_TILED
    // Repeats per metre. What is merged has its size in uv1 already, and a matrix without one.
    float rustSide = floor( uv1.x / RUST_TILED + 0.001 );
    vec3 rustSize = vec3( length( rustModel[ 0 ].xyz ), length( rustModel[ 1 ].xyz ), length( rustModel[ 2 ].xyz ) );
    vec3 rustTile = rustSize * rustTileScale;
    vec2 rustFace = vec2( uv1.x - rustSide * RUST_TILED, uv1.y );
    vRustUv.xy = rustSide > 1.5 ? rustFace * rustTile.xz + rustTileOffset.xz
      : rustSide > 0.5 ? rustFace * rustTile.zy + rustTileOffset.zy
      : rustFace * rustTile.xy + rustTileOffset.xy;
    vRustUv.zw = vRustUv.xy;
  #endif
  #ifdef RUST_UV2
    vRustUv2 = uv2;
  #endif
  vRustColor = color;
  vRustExtra = vec2( 0.5, 0.0 );
  #ifdef USE_INSTANCING
    vec3 rustOrigin = ( rustModel * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
    if ( dot( rustOrigin, rustOrigin ) > 1e-6 ) vRustExtra.x = fract( sin( dot( mod( floor( rustOrigin * 2.0 ), 4096.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
  #endif
  #ifdef RUST_TERRAIN_DELTA
    vRustExtra.y = vUnityWorld.y - rustTerrainHeight( vUnityWorld.xz );
  #endif
  #ifdef RUST_DECAL
    // Rust offsets mesh decals in depth; pulling them 0.1% towards the camera keeps them on top of the
    // surface they lie on at any distance, whatever the depth buffer's layout.
    gl_Position = projectionMatrix * vec4( mvPosition.xyz * 0.999, 1.0 );
  #endif
}
`

/**
 * Wind, with the settings the material has in Rust. Plants (RUST_WIND 1): the whole plant bends more the
 * higher up, branches sway by the vertex colour's green and leaf edges flutter by its red. Cloth
 * (RUST_WIND 2): ripples run through it, held back where its red is dark.
 */
const VERTEX_WIND = /* glsl */ `
#ifdef RUST_CABLE
{
  // Cables get thicker with distance, as in the game, or they would break up into dots.
  mat4 cableModel = modelMatrix;
  #ifdef USE_INSTANCING
    cableModel = cableModel * instanceMatrix;
  #endif
  float cableAway = -( viewMatrix * cableModel * vec4( transformed, 1.0 ) ).z;
  vec3 cableOut = normalize( mat3( cableModel ) * objectNormal + 1e-6 ) * max( 0.0, cableAway * RUST_CABLE - 0.01 );
  mat3 cableAxes = mat3( cableModel );
  transformed += vec3( dot( cableAxes[ 0 ], cableOut ), dot( cableAxes[ 1 ], cableOut ), dot( cableAxes[ 2 ], cableOut ) )
    / max( vec3( dot( cableAxes[ 0 ], cableAxes[ 0 ] ), dot( cableAxes[ 1 ], cableAxes[ 1 ] ), dot( cableAxes[ 2 ], cableAxes[ 2 ] ) ), 1e-8 );
}
#endif
#ifdef RUST_WIND
if ( rustWind.z > 0.0 ) {
  mat4 windModel = modelMatrix;
  #ifdef USE_INSTANCING
    windModel = windModel * instanceMatrix;
  #endif
  vec3 windOrigin = windModel[ 3 ].xyz;
  vec3 windAt = ( windModel * vec4( transformed, 1.0 ) ).xyz;
  // Merged pieces have no place of their own: they go by where each point is.
  bool windMerged = dot( windOrigin, windOrigin ) < 1e-6;
  float windTime = rustWind.w;
  vec3 windDir = vec3( rustWind.x, 0.0, -rustWind.y );
  // Gusts roll over the land.
  float along = dot( windAt.xz, windDir.xz );
  float across = dot( windAt.xz, vec2( -windDir.z, windDir.x ) );
  float gust = 0.5 + 0.5 * sin( along * 0.09 - windTime * 1.1 + 1.7 * sin( across * 0.045 + windTime * 0.23 ) );
  gust = 0.35 + 0.65 * gust * gust;
  vec3 windMove = vec3( 0.0 );
  #if RUST_WIND == 1
    float windScale = windMerged ? 1.0 : length( windModel[ 1 ].xyz );
    float windHeight = windMerged ? color.g * 1.5 : max( transformed.y, 0.0 ) * windScale;
    float windPhase = windMerged ? 0.0 : fract( dot( windOrigin.xz, vec2( 0.137, 0.271 ) ) ) * 6.2831853;
    float windBend = min( rustWindBend.x * pow( windHeight + 1e-4, rustWindBend.y ), windHeight * 3.0 );
    float windLean = min( windBend * rustWindBend.w * 0.3, windHeight * 0.12 );
    float windSwing = sin( windTime * rustWindBend.z * 6.2831853 * 0.6 + windPhase + along * 0.05 );
    windMove += windDir * windLean * gust * ( 1.0 + 0.45 * windSwing );
    windMove += vec3( -windDir.z, 0.0, windDir.x ) * windLean * 0.3 * sin( windTime * rustWindBend.z * 4.1 + windPhase * 1.7 );
    float windBranch = clamp( rustWindShake.x, -1.5, 1.5 ) * color.g * 0.22 * clamp( windHeight * 0.4, 0.08, 1.0 ) * gust;
    windMove += ( windDir * 0.6 + vec3( 0.0, 0.55, 0.0 ) ) * windBranch * sin( windTime * rustWindShake.y * 6.2831853 + windPhase + dot( windAt, vec3( 0.55, 0.35, 0.45 ) ) );
    float windLeaf = rustWindShake.z * color.r * 0.12 * clamp( windHeight, 0.1, 1.0 ) * ( 0.4 + 0.6 * gust );
    windMove += vec3( 0.5, 0.8, 0.5 ) * windLeaf * sin( windTime * ( 2.0 + rustWindShake.w * 9.0 ) + dot( windAt, vec3( 5.1, 3.7, 4.3 ) ) );
  #else
    float clothMask = color.r * gust * 0.01;
    float clothTime = windTime * ( 1.0 + rustWindBend.z * 6.0 ) + rustWindBend.w;
    float clothWave = sin( dot( windAt, vec3( 1.3, 0.9, 1.1 ) ) * rustWindShake.x - clothTime * 1.7 ) * rustWindBend.x
      + sin( dot( windAt, vec3( -2.9, 3.3, 2.3 ) ) * rustWindShake.x - clothTime * 3.1 ) * rustWindBend.y * 0.4;
    windMove += normalize( mat3( windModel ) * objectNormal + 1e-5 ) * clothWave * clothMask;
  #endif
  // Back into the mesh's own space; an instance's axes are at right angles to each other.
  windMove *= rustWind.z;
  mat3 windAxes = mat3( windModel );
  transformed += vec3(
    dot( windAxes[ 0 ], windMove ) / max( dot( windAxes[ 0 ], windAxes[ 0 ] ), 1e-8 ),
    dot( windAxes[ 1 ], windMove ) / max( dot( windAxes[ 1 ], windAxes[ 1 ] ), 1e-8 ),
    dot( windAxes[ 2 ], windMove ) / max( dot( windAxes[ 2 ], windAxes[ 2 ] ), 1e-8 ) );
}
#endif
`

/**
 * How the ground's layers go over one another, from the game's ground material (Terrain.v3): each covers what is below
 * it by its share and by the height in its texture. Factors are the material's with the 1 added that the shader adds.
 * The first texture array holds colour and the normal's x, the second smoothness, height, occlusion and the normal's y.
 * The second is in sRGB as well, so that height comes out lower than it is stored.
 */
export const GROUND_LAYERS_GLSL = /* glsl */ `
const float GROUND_FACTOR[8] = float[8](17.0, 5.5, 9.0, 5.5, 5.5, 5.5, 5.5, 5.5);
const float GROUND_FALLOFF[8] = float[8](16.0, 16.0, 4.0, 16.0, 16.0, 16.0, 16.0, 16.0);
const vec3 GROUND_FALLBACK = vec3(0.01);`

const FRAGMENT_LIB = /* glsl */ `
${VARYINGS_GLSL}
${TERRAIN_HEIGHT_GLSL}
uniform sampler2D tTerrainBiome;
uniform sampler2D tSplat0Shared;
uniform sampler2D tSplat1Shared;
uniform sampler2DArray tAlbedoArrayShared;
uniform sampler2DArray tNormalArrayShared;
${GROUND_LAYERS_GLSL}
uniform float rustBake;
uniform vec3 splatTintShared[40];
uniform vec4 splatOverlayShared[40];
uniform vec4 splatOverlayParamsShared[40];
uniform float splatTilingShared[8];

struct RustSurface {
  vec3 albedo;
  float alpha;
  vec3 normal;        // tangent space
  float metallic;
  float smoothness;
  vec3 specular;      // specular-setup F0
  float occlusion;
  vec3 emission;
  vec3 translucency;
  float terrain;      // blend toward the terrain surface
  vec2 ground;        // tilt of the ground's own relief, along world x and z
};

float rustMax3(vec3 v) { return max(v.x, max(v.y, v.z)); }

vec2 rustUvSet(float set) { return set > 0.5 ? vRustUv.zw : vRustUv.xy; }

// Unity packs normals as RG (BC5), AG (DXT5nm) or RGB (BC7): x = r * a covers all three.
vec3 rustNormal(vec4 p, float scale) {
  p.x *= p.w;
  vec3 n;
  n.xy = (p.xy * 2.0 - 1.0) * scale;
  n.z = sqrt(saturate(1.0 - dot(n.xy, n.xy)));
  return n;
}

vec3 rustBlendNormals(vec3 a, vec3 b) { return normalize(vec3(a.xy + b.xy, a.z * b.z)); }

// Turns one normal by another, which keeps more of both than adding them up.
vec3 rustReorientNormal(vec3 base, vec3 detail) {
  vec3 t = normalize(base) + vec3(0.0, 0.0, 1.0);
  vec3 u = detail * vec3(-1.0, -1.0, 1.0);
  return normalize(t * dot(t, u) / max(t.z, 1e-3) - u);
}

// Rust's BlendFactor / BlendFalloff pair. The factor goes in before the falloff, so a mask of 1 always covers fully and
// what lies under it is let through sharply.
float rustBlendWeight(float mask, float factor, float falloff) {
  return min(1.0, pow(max(mask, 0.0) * (factor + 1.0), max(falloff, 1e-3)));
}

mat3 rustTangentFrame(vec3 eyePos, vec3 surfNormal, vec2 uv) {
  vec3 q0 = dFdx(eyePos);
  vec3 q1 = dFdy(eyePos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 q1perp = cross(q1, surfNormal);
  vec3 q0perp = cross(surfNormal, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float scale = (det == 0.0) ? 0.0 : inversesqrt(det);
  return mat3(T * scale, B * scale, surfNormal);
}

vec4 rustBiomeWeights(vec2 xz, out float jungle) {
  vec4 b = texture2D(tTerrainBiome, rustTerrainUv(xz));
  float sum = dot(b, vec4(1.0));
  jungle = max(0.0, 1.0 - sum);
  float norm = 1.0 / max(sum + jungle, 1e-4);
  jungle *= norm;
  return b * norm;
}

vec3 rustSplatTint(int layer, vec4 b, float jungle) {
  int base = clamp(layer, 0, 7) * 5;
  return splatTintShared[base] * b.r + splatTintShared[base + 1] * b.g + splatTintShared[base + 2] * b.b + splatTintShared[base + 3] * b.a + splatTintShared[base + 4] * jungle;
}

vec3 rustBiomeTint(float layer, vec2 xz) {
  if (terrainInfoShared.x < 0.5) return vec3(1.0);
  float jungle;
  vec4 b = rustBiomeWeights(xz, jungle);
  return rustSplatTint(int(layer + 0.5), b, jungle);
}

struct RustGround {
  vec3 albedo;
  float height;
  vec2 normal;
  float smoothness;
};

// The ground at a point: the same layers, put over one another the same way, as the terrain draws.
RustGround rustGround(vec2 xz) {
  RustGround g;
  g.albedo = GROUND_FALLBACK;
  g.height = 0.0;
  g.normal = vec2(0.0);
  g.smoothness = 0.1;
  vec2 uv = rustTerrainUv(xz);
  vec4 s0 = texture2D(tSplat0Shared, uv);
  vec4 s1 = texture2D(tSplat1Shared, uv);
  float weights[8] = float[8](s0.r, s0.g, s0.b, s0.a, s1.r, s1.g, s1.b, s1.a);
  float jungle;
  vec4 b = rustBiomeWeights(xz, jungle);
  if (terrainInfoShared.y < 0.5) {
    // Without its textures: about as bright as they are.
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) sum += rustSplatTint(i, b, jungle) * weights[i];
    g.albedo = sum / max(dot(s0, vec4(1.0)) + dot(s1, vec4(1.0)), 1e-4) * 0.25;
    g.height = 0.72;
    return g;
  }
  float norm = inversesqrt(max(dot(s0, s0) + dot(s1, s1), 1e-5));
  for (int i = 0; i < 8; i++) {
    float most = weights[i] * norm * GROUND_FACTOR[i];
    if (pow(most, GROUND_FALLOFF[i]) < 0.004) continue;
    vec3 at = vec3(xz / splatTilingShared[i], float(i));
    vec4 a = texture(tAlbedoArrayShared, at);
    vec4 n = texture(tNormalArrayShared, at);
    int base = i * 5;
    vec4 ov = splatOverlayShared[base] * b.r + splatOverlayShared[base + 1] * b.g + splatOverlayShared[base + 2] * b.b + splatOverlayShared[base + 3] * b.a + splatOverlayShared[base + 4] * jungle;
    vec4 ovp = splatOverlayParamsShared[base] * b.r + splatOverlayParamsShared[base + 1] * b.g + splatOverlayParamsShared[base + 2] * b.b + splatOverlayParamsShared[base + 3] * b.a + splatOverlayParamsShared[base + 4] * jungle;
    float coat = min(1.0, pow(max((1.0 - n.g) * ov.a * (ovp.z + 1.0), 0.0), max(ovp.w, 1e-3)));
    float w = min(1.0, pow(most * n.g, GROUND_FALLOFF[i]));
    g.albedo = mix(g.albedo, mix(a.rgb * rustSplatTint(i, b, jungle), ov.rgb, coat), w);
    g.height = mix(g.height, n.g, w);
    g.normal = mix(g.normal, (vec2(a.a, n.a) * 2.0 - 1.0) * mix(1.0, ovp.y, coat), w);
    g.smoothness = mix(g.smoothness, mix(n.r, ovp.x, coat), w);
  }
  return g;
}

vec3 rustTerrainNormal(vec2 xz) {
  float e = terrainRectShared.z / max(terrainInfoShared.w - 1.0, 1.0);
  float hl = rustTerrainHeight(xz - vec2(e, 0.0));
  float hr = rustTerrainHeight(xz + vec2(e, 0.0));
  float hd = rustTerrainHeight(xz - vec2(0.0, e));
  float hu = rustTerrainHeight(xz + vec2(0.0, e));
  return normalize(vec3(hl - hr, 2.0 * e, hd - hu));
}

// With the relief of its layers on it.
vec3 rustGroundNormal(vec2 xz, vec2 relief) {
  vec3 n = rustTerrainNormal(xz);
  vec3 t = normalize(vec3(1.0, 0.0, 0.0) - n * n.x);
  return normalize(t * relief.x + cross(t, n) * relief.y + n * sqrt(max(0.0, 1.0 - dot(relief, relief))));
}

// Unity world space (left-handed) → three.js view space.
vec3 rustUnityToView(vec3 n) { return normalize((viewMatrix * vec4(n.x, n.y, -n.z, 0.0)).xyz); }
vec3 rustViewToUnity(vec3 n) { vec3 w = (vec4(n, 0.0) * viewMatrix).xyz; return vec3(w.x, w.y, -w.z); }
`

/** Replaces <map_fragment>: evaluates the material, then hands albedo / alpha to three.js. */
/**
 * How a double-sided material's normal behaves on back faces (HDRP _DoubleSidedNormalMode): flip it
 * (0), mirror it across the face's plane (1), or keep it (2). Grass and foliage cards carry custom
 * upward normals for soft lighting: flipping those points them into the ground and the back of
 * every blade goes black, while mirroring keeps them pointing up.
 */
export type BackFaceNormal = 'flip' | 'mirror' | 'none'

function backFaceCode(mode: BackFaceNormal) {
  if (mode === 'none') {
    return ''
  }
  if (mode === 'mirror') {
    return /* glsl */ `
#ifdef DOUBLE_SIDED
  if (!gl_FrontFacing) {
    vec3 rustFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    rustGeoNormal = normalize(rustGeoNormal - 2.0 * dot(rustGeoNormal, rustFace) * rustFace);
  }
#endif`
  }
  return /* glsl */ `
#ifdef DOUBLE_SIDED
  rustGeoNormal *= gl_FrontFacing ? 1.0 : -1.0;
#endif`
}

function surfaceCall(terrainNormal: 'none' | 'terrain' | 'geometry', backFace: BackFaceNormal) {
  const blend =
    terrainNormal === 'none'
      ? ''
      : /* glsl */ `
if (rustSurf.terrain > 0.0) {
  vec3 rustTn = ${terrainNormal === 'terrain' ? 'rustUnityToView(rustGroundNormal(vUnityWorld.xz, rustSurf.ground))' : 'rustGeoNormal'};
  rustNormalView = normalize(mix(rustNormalView, rustTn, rustSurf.terrain));
}`
  return /* glsl */ `
vec3 rustGeoNormal = normalize( vNormal );${backFaceCode(backFace)}
mat3 rustTBN = rustTangentFrame( - vViewPosition, rustGeoNormal, vRustUv.xy );
#ifdef DOUBLE_SIDED
  rustTBN[0] *= gl_FrontFacing ? 1.0 : -1.0;
  rustTBN[1] *= gl_FrontFacing ? 1.0 : -1.0;
#endif
RustSurface rustSurf = rustSurface( rustTBN, rustGeoNormal );
vec3 rustNormalView = rustTBN * rustSurf.normal;
rustNormalView = dot( rustNormalView, rustNormalView ) > 1e-8 ? normalize( rustNormalView ) : rustGeoNormal;${blend}
// HDRP saturates albedo; some materials carry HDR tints (Icicles_SSS: _BaseColor ≈ 5.5) that would glow.
diffuseColor.rgb = clamp( rustSurf.albedo, 0.0, 1.0 );
diffuseColor.a *= rustSurf.alpha;
`
}

const SPECULAR_SETUP = /* glsl */ `
material.metalness = 0.0;
material.specularColor = rustSurf.specular;
material.specularColorBlended = rustSurf.specular;
material.diffuseContribution = diffuseColor.rgb * ( 1.0 - rustMax3( rustSurf.specular ) );
`

// Unity applies occlusion to indirect light only.
const OCCLUSION = /* glsl */ `
reflectedLight.indirectDiffuse *= rustSurf.occlusion;
#if defined( USE_ENVMAP ) && defined( STANDARD )
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), rustSurf.occlusion, material.roughness );
#else
  reflectedLight.indirectSpecular *= rustSurf.occlusion;
#endif
`

// A picture of the surface itself instead of how it is lit. Colours are stored as their square root.
const BAKE = /* glsl */ `
if ( rustBake > 0.5 ) {
  gl_FragColor = rustBake < 1.5
    ? vec4( sqrt( diffuseColor.rgb * mix( 0.5, 1.0, rustSurf.occlusion ) ), 1.0 )
    : vec4( ( vec4( normal, 0.0 ) * viewMatrix ).xyz * 0.5 + 0.5, 1.0 );
}
`

// Sunlight passing through leaves: lit from behind, strongest looking towards the sun.
const TRANSLUCENCY = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  vec3 rustL = directionalLights[ 0 ].direction;
  float rustShadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow rustDls = directionalLightShadows[ 0 ];
    rustShadow = receiveShadow ? getShadow( directionalShadowMap[ 0 ], rustDls.shadowMapSize, rustDls.shadowIntensity, rustDls.shadowBias, rustDls.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
  #endif
  float rustBack = saturate( dot( -normal, rustL ) );
  float rustThrough = pow( saturate( dot( -geometryViewDir, rustL ) ), 6.0 );
  // Saturated like albedo: Icicles_SSS carries an HDR _Translucency (≈ 6) that would glow.
  reflectedLight.directDiffuse += saturate( rustSurf.translucency ) * directionalLights[ 0 ].color * rustShadow * min( rustBack + rustThrough, 1.0 ) * 0.75 * RECIPROCAL_PI;
}
#endif
`

// ---------------------------------------------------------------------------------------------------
// Program builder
// ---------------------------------------------------------------------------------------------------

interface TexOptions {
  /** Uses sharper copies of the picture, so that thin strands don't fade away. */
  isSharp?: boolean
  normal?: boolean
  /** Texture whose tiling / offset this map uses (Unity Standard maps share _MainTex_ST). */
  st?: string
  placeholder?: Placeholder
}

interface Slot {
  prop: string
  normal: boolean
  placeholder: Placeholder
}

const glslName = (prop: string) => prop.replace(/^_+/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/__+/g, '_')

/** The game goes down to -5 and smooths over several frames, which would flicker here. */
const MOST_SHARP = -2

/**
 * Collects one material's generated GLSL. The code depends only on the material's features (keywords,
 * which maps it has), never on its values, which become uniforms: materials with the same feature set
 * share one compiled program.
 */
class Builder {
  readonly decls: string[] = []
  readonly lines: string[] = []
  readonly uniforms: Record<string, THREE.IUniform> = {}
  readonly slots = new Map<string, Slot>()
  readonly requests: { prop: string; priority: number }[] = []
  albedoProp: string | null = null
  specular = false
  translucency = false
  terrainNormal: 'none' | 'terrain' | 'geometry' = 'none'
  backFace: BackFaceNormal = 'flip'
  terrainDelta = false
  usesUv2 = false
  usesBiome = false
  usesTerrainAlbedo = false
  private readonly declared = new Set<string>()
  /** The sampler each texture is in. Painted materials use the same few for several of their layers. */
  private readonly samplers = new Map<string, string>()

  constructor(
    readonly data: MaterialData,
    private readonly granted: Set<string> | null
  ) {}

  /** Whether the material has (and the texture budget allows) a map; lower priority wins units first. */
  has(prop: string | null, priority: number): prop is string {
    if (!prop || !this.data.textures[prop]) {
      return false
    }
    if (!this.granted) {
      if (!this.requests.some((r) => r.prop === prop)) {
        this.requests.push({ prop, priority })
      }
      return true
    }
    return this.granted.has(this.data.textures[prop].key)
  }

  hasKeyword(keyword: string) {
    return this.data.keywords.includes(keyword)
  }

  private declare(name: string, glsl: string, value: unknown) {
    if (!this.declared.has(name)) {
      this.declared.add(name)
      this.decls.push(glsl)
      this.uniforms[name] = { value }
    }
    return name
  }

  /**
   * Values sit packed in one array: a uniform each costs more than anything else in switching materials.
   * The order they come in depends only on the material's features, like the code.
   */
  readonly values: number[] = []
  private floatsAt = 0

  private pack(name: string, value: number | THREE.Vector4) {
    if (this.declared.has(name)) {
      return name
    }
    this.declared.add(name)
    if (typeof value !== 'number') {
      this.decls.push(`#define ${name} rustValues[${this.values.length / 4}]`)
      this.values.push(value.x, value.y, value.z, value.w)
      return name
    }
    if (this.floatsAt % 4 === 0) {
      this.floatsAt = this.values.length
      this.values.push(0, 0, 0, 0)
    }
    this.decls.push(`#define ${name} rustValues[${Math.floor(this.floatsAt / 4)}].${'xyzw'[this.floatsAt % 4]}`)
    this.values[this.floatsAt++] = value
    return name
  }

  float(prop: string, fallback: number) {
    return this.pack(`rp_${glslName(prop)}`, prop in this.data.floats ? this.data.floats[prop] : fallback)
  }

  /** A colour property, converted from Unity's stored sRGB to linear (alpha untouched). */
  color(prop: string, fallback: [number, number, number, number], linear = false) {
    const c = this.data.colors[prop] ?? fallback
    const value = linear ? new THREE.Vector4(c[0], c[1], c[2], c[3]) : new THREE.Vector4(srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]), c[3])
    return this.pack(`rp_${glslName(prop)}`, value)
  }

  /** GLSL sampling a granted map at `uv` with its tiling / offset. */
  tex(prop: string, uv: string, options: TexOptions = {}) {
    const name = glslName(prop)
    const stTexture: MaterialTexture | undefined = (options.st && this.data.textures[options.st]) || this.data.textures[prop]
    const st = this.pack(`rt_${name}_ST`, new THREE.Vector4(stTexture?.scale[0] ?? 1, stTexture?.scale[1] ?? 1, stTexture?.offset[0] ?? 0, stTexture?.offset[1] ?? 0))
    const picture = `${this.data.textures[prop]?.key ?? prop} ${!!options.normal}`
    let sampler = prop === this.albedoProp ? 'map' : this.samplers.get(picture)
    if (!sampler) {
      sampler = `rt_${name}`
      const placeholder = options.placeholder ?? (options.normal ? 'normal' : 'white')
      this.declare(sampler, `uniform sampler2D ${sampler};`, PLACEHOLDER[placeholder])
      if (!this.slots.has(prop)) {
        this.slots.set(prop, { prop, normal: !!options.normal, placeholder })
      }
    }
    this.samplers.set(picture, sampler)
    const bias = options.isSharp ? `, ${this.declare('rp_Sharpness', 'uniform float rp_Sharpness;', Math.max(this.data.floats._MipBias ?? 0, MOST_SHARP))}` : ''
    return `texture2D(${sampler}, (${uv}) * ${st}.xy + ${st}.zw${bias})`
  }

  line(...code: string[]) {
    this.lines.push(...code)
  }
}

function firstTexture(data: MaterialData, ...names: string[]) {
  return names.find((n) => data.textures[n]) ?? null
}

function firstColor(data: MaterialData, ...names: string[]) {
  return names.find((n) => data.colors[n]) ?? names[0]
}

function firstFloat(data: MaterialData, ...names: string[]) {
  return names.find((n) => n in data.floats) ?? names[0]
}

// ---------------------------------------------------------------------------------------------------
// Rust shader families
// ---------------------------------------------------------------------------------------------------

/** These have no `_ApplyVertexColor`: with some, it's left over from another shader, and the colours are where the layers go. */
const WITHOUT_VERTEX_COLOR = /Blend 4-Way|StandardWithDecal/

/** What glows, the way Rust/Standard has it: often only small bulbs, which have their places in the second set of UVs. */
function emissionLayer(b: Builder, st: string) {
  const { textures, floats } = b.data
  const glow = [`${b.color('_EmissionColor', [0, 0, 0, 1])}.rgb`]
  if (b.has('_EmissionMap', 8)) {
    const tiling = b.hasKeyword('_INDEPENDENT_EMISSION_TILING_OFFSET') ? undefined : st
    glow.push(`${b.tex('_EmissionMap', `rustUvSet(${b.float('_EmissionUVSec', 0)})`, { st: tiling, placeholder: 'black' })}.rgb`)
  } else if (textures._EmissionMap) {
    return // Without its map all of it would glow.
  }
  if (b.has('_EmissionMask', 9)) {
    glow.push(`${b.tex('_EmissionMask', 'uvMain')}.r`)
  }
  b.line(`s.emission = ${glow.join(' * ')};`)
  if ((floats._EmissionFresnel ?? 0) > 0.5) {
    // Lamps are brightest where they face the camera, or the other way around.
    b.line(
      '{',
      '  float facing = clamp(dot(normalize(tbn * s.normal), normalize(vViewPosition)), 0.0, 1.0);',
      `  facing = mix(facing, 1.0 - facing, step(0.5, ${b.float('_EmissionFresnelInvert', 0)}));`,
      `  s.emission *= pow(max(facing, 1e-4), ${b.float('_EmissionFresnelPower', 1)});`,
      '}'
    )
  }
}

/**
 * How smooth a surface is whose map for it doesn't fit. The sliders only make sense together with the map: concrete
 * often has them at full metal. Nearly all maps that get left out say no metal, and about this smooth.
 */
const SMOOTHNESS_WITHOUT_MAP = '0.23'

/** Base layer of Rust/Standard (metallic or specular setup), shared by its Blend / Terrain variants. */
function standardBase(b: Builder) {
  const d = b.data
  const albedo = firstTexture(d, '_MainTex', '_BaseColorMap', '_Albedo', '_BaseMap')
  const st = albedo ?? '_MainTex'
  b.line(`vec2 uvMain = rustUvSet(${b.float('_MainTexUVSet', 0)});`)
  if (b.has(albedo, 0)) {
    b.albedoProp = albedo
    b.line(`vec4 albedoTex = ${b.tex(albedo, 'uvMain', { isSharp: b.hasKeyword('_OPACITYMASK_ON') })};`)
  } else {
    b.line('vec4 albedoTex = vec4(1.0);')
  }
  const tint = b.color(firstColor(d, '_Color', '_BaseColor'), [1, 1, 1, 1])
  // _AlbedoTintMask: White (tint everywhere) or Albedo Alpha (alpha masks the tint, no transparency).
  const tintMask = b.float('_AlbedoTintMask', 0)
  b.line(
    `float tintMask = mix(1.0, albedoTex.a, ${tintMask});`,
    `s.albedo = albedoTex.rgb * mix(vec3(1.0), ${tint}.rgb, tintMask);`,
    `s.alpha = mix(albedoTex.a, 1.0, ${tintMask}) * ${tint}.a;`
  )

  // Metallic / specular and smoothness; with a map the sliders scale it.
  const glossiness = b.float('_Glossiness', 0.5)
  if (b.specular) {
    const specColor = b.color('_SpecColor', [0.2, 0.2, 0.2, 1])
    if (b.has('_SpecGlossMap', 4)) {
      b.line(`vec4 specGloss = ${b.tex('_SpecGlossMap', 'uvMain', { st })};`, `s.specular = specGloss.rgb * ${specColor}.rgb;`, `s.smoothness = specGloss.a * ${glossiness};`)
    } else {
      b.line(`s.specular = ${specColor}.rgb;`, `s.smoothness = ${glossiness};`)
    }
  } else {
    const metallic = b.float('_Metallic', 0)
    if (b.has('_MetallicGlossMap', 4)) {
      b.line(`vec4 metalGloss = ${b.tex('_MetallicGlossMap', 'uvMain', { st })};`, `s.metallic = metalGloss.r * ${metallic};`, `s.smoothness = metalGloss.a * ${glossiness};`)
    } else if (d.textures._MetallicGlossMap) {
      b.line(`s.smoothness = ${SMOOTHNESS_WITHOUT_MAP};`)
    } else {
      b.line(`s.metallic = ${metallic};`, `s.smoothness = ${glossiness};`)
    }
  }

  const normal = firstTexture(d, '_BumpMap', '_NormalMap', '_Normal')
  if (b.has(normal, 1)) {
    b.line(`s.normal = rustNormal(${b.tex(normal, 'uvMain', { normal: true, st })}, ${b.float(firstFloat(d, '_BumpScale', '_NormalScale'), 1)});`)
  }

  if (b.has('_OcclusionMap', 6)) {
    b.line(`s.occlusion = mix(1.0, ${b.tex('_OcclusionMap', `rustUvSet(${b.float('_OcclusionUVSet', 0)})`, { st })}.g, ${b.float('_OcclusionStrength', 1)});`)
  }

  // _ApplyVertexColor: Off / Albedo / AO; _ApplyVertexAlpha: Off / Alpha / AO.
  if ((d.floats._ApplyVertexColor ?? 0) > 0.5 && !WITHOUT_VERTEX_COLOR.test(d.shader)) {
    const mode = b.float('_ApplyVertexColor', 0)
    const strength = b.float('_ApplyVertexColorStrength', 1)
    b.line(
      `s.albedo *= mix(vec3(1.0), vRustColor.rgb, ${strength} * step(abs(${mode} - 1.0), 0.5));`,
      `s.occlusion *= mix(1.0, dot(vRustColor.rgb, vec3(1.0 / 3.0)), ${strength} * step(abs(${mode} - 2.0), 0.5));`
    )
  }
  if ((d.floats._ApplyVertexAlpha ?? 0) > 0.5) {
    const mode = b.float('_ApplyVertexAlpha', 0)
    const strength = b.float('_ApplyVertexAlphaStrength', 1)
    b.line(`s.alpha *= mix(1.0, vRustColor.a, ${strength} * step(abs(${mode} - 1.0), 0.5));`, `s.occlusion *= mix(1.0, vRustColor.a, ${strength} * step(abs(${mode} - 2.0), 0.5));`)
  }

  if (b.hasKeyword('_EMISSION')) {
    const emission = d.colors._EmissionColor
    if (emission && emission[0] + emission[1] + emission[2] > 0.01) {
      emissionLayer(b, st)
    }
  }
  return st
}

interface DetailProps {
  mask: string
  color: string
  albedo: string
  normal: string
  normalScale: string
  blendType: string
  uvSet: string
  overlaySmoothness: string
  overlaySpecular: string
}

const DETAIL: DetailProps = {
  mask: '_DetailMask',
  color: '_DetailColor',
  albedo: '_DetailAlbedoMap',
  normal: '_DetailNormalMap',
  normalScale: '_DetailNormalMapScale',
  blendType: '_DetailBlendType',
  uvSet: '_UVSec',
  overlaySmoothness: '_DetailOverlaySmoothness',
  overlaySpecular: '_DetailOverlaySpecular',
}

const SECONDARY_DETAIL: DetailProps = {
  mask: '_SecondaryDetail_Mask',
  color: '_SecondaryDetail_Color',
  albedo: '_SecondaryDetail_AlbedoMap',
  normal: '_SecondaryDetail_NormalMap',
  normalScale: '_SecondaryDetail_NormalMapScale',
  blendType: '_SecondaryDetail_BlendType',
  uvSet: '_SecondaryDetail_UVSet',
  overlaySmoothness: '_SecondaryDetail_OverlaySmoothness',
  overlaySpecular: '_SecondaryDetail_OverlaySpecular',
}

/** Unity-style detail layer: ×2 (in linear space, unity_ColorSpaceDouble) or lerp, masked. */
function detailLayer(b: Builder, p: DetailProps, mainSt: string, priority: number, vertexAlphaMask: boolean) {
  const color = b.color(p.color, [1, 1, 1, 1])
  b.line('{', `  vec2 duv = rustUvSet(${b.float(p.uvSet, 0)});`, `  float dmask = ${color}.a;`)
  if (b.has(p.mask, priority + 2)) {
    b.line(`  dmask *= ${b.tex(p.mask, 'uvMain', { st: mainSt })}.r;`)
  }
  if (vertexAlphaMask && (b.data.floats._DetailApplyVertexAlphaToMask ?? 0) > 0.5) {
    b.line('  dmask *= vRustColor.a;')
  }
  b.line(
    b.has(p.albedo, priority) ? `  vec3 dcol = ${color}.rgb * ${b.tex(p.albedo, 'duv', { placeholder: 'grey' })}.rgb;` : `  vec3 dcol = ${color}.rgb * 0.2158605;`,
    `  float dlerp = step(0.5, ${b.float(p.blendType, 0)});`,
    '  s.albedo = mix(s.albedo * mix(vec3(1.0), dcol * 4.59479380, dmask), mix(s.albedo, dcol, dmask), dlerp);',
    `  s.smoothness = mix(s.smoothness, ${b.float(p.overlaySmoothness, 0)}, dmask * ${b.float(p.overlaySpecular, 0)} * dlerp);`
  )
  if (b.has(p.normal, priority + 1)) {
    b.line(`  vec3 dn = rustNormal(${b.tex(p.normal, 'duv', { normal: true, st: p.albedo })}, ${b.float(p.normalScale, 1)});`, '  s.normal = normalize(mix(s.normal, mix(rustBlendNormals(s.normal, dn), dn, dlerp), dmask));')
  }
  b.line('}')
}

/** The detail layer of Packed Mask Blend, with a factor and falloff for its mask. The game leaves out its normals when it goes on last. */
function blendedDetailLayer(b: Builder, mainSt: string, hasNormal: boolean) {
  const color = b.color('_DetailColor', [1, 1, 1, 1])
  const hasOwnTiling = (b.data.floats._DetailMaskSeparateTilingOffset ?? 0) > 0.5
  b.line(
    '{',
    `  vec2 duv = rustUvSet(${b.float('_UVSec', 0)});`,
    `  float dmask = ${b.has('_DetailMask', 7) ? `${b.tex('_DetailMask', 'uvMain', { st: hasOwnTiling ? undefined : mainSt })}.g` : '1.0'};`,
    `  dmask = rustBlendWeight(dmask, ${b.float('_DetailLayer_BlendFactor', 0)}, ${b.float('_DetailLayer_BlendFalloff', 1)}) * ${color}.a;`,
    b.has('_DetailAlbedoMap', 5) ? `  vec3 dcol = ${color}.rgb * ${b.tex('_DetailAlbedoMap', 'duv', { placeholder: 'grey' })}.rgb;` : `  vec3 dcol = ${color}.rgb * 0.2158605;`,
    `  float dlerp = step(0.5, ${b.float('_DetailBlendType', 0)});`,
    '  s.albedo = mix(s.albedo * mix(vec3(1.0), dcol * 4.59479380, dmask), mix(s.albedo, dcol, dmask), dlerp);'
  )
  if (hasNormal && b.has('_DetailNormalMap', 6)) {
    b.line(`  vec3 dn = rustNormal(${b.tex('_DetailNormalMap', 'duv', { normal: true, st: '_DetailAlbedoMap' })}, ${b.float('_DetailNormalMapScale', 1)});`, '  s.normal = normalize(mix(s.normal, mix(rustBlendNormals(s.normal, dn), dn, dlerp), dmask));')
  }
  b.line('}')
}

function biomeLayer(b: Builder, mainSt: string, layerProp = '_BiomeLayer_TintSplatIndex', fallbackLayer = 0) {
  b.usesBiome = true
  const layer = b.float(layerProp, fallbackLayer)
  const mask = b.has('_BiomeLayer_TintMask', 7) ? `${b.tex('_BiomeLayer_TintMask', 'vRustUv.xy', { st: mainSt })}.g` : '1.0'
  b.line(`s.albedo *= mix(vec3(1.0), rustBiomeTint(${layer}, vUnityWorld.xz), ${mask});`)
}

function shoreWetness(b: Builder) {
  const range = b.float('_ShoreWetnessLayer_Range', 5)
  b.line(
    '{',
    `  float shore = saturate(1.0 - (vUnityWorld.y - terrainInfoShared.z) / max(${range}, 1e-3));`,
    `  float wet = saturate(pow(shore * ${b.float('_ShoreWetnessLayer_BlendFactor', 2)}, ${b.float('_ShoreWetnessLayer_BlendFalloff', 2)}));`,
    `  s.albedo *= mix(1.0, ${b.float('_ShoreWetnessLayer_WetAlbedoScale', 0.8)}, wet);`,
    `  s.smoothness = mix(s.smoothness, ${b.float('_ShoreWetnessLayer_WetSmoothness', 0.85)}, wet);`,
    '}'
  )
}

/** Terrain Blend: the ground lies over it, the higher parts of the ground's own relief first. */
function terrainLayer(b: Builder) {
  b.usesTerrainAlbedo = true
  b.terrainDelta = true
  b.terrainNormal = 'terrain'
  const weight = (mask: string) => `rustBlendWeight(${mask}, ${b.float('_TerrainLayer_BlendFactor', 1)}, ${b.float('_TerrainLayer_BlendFalloff', 10)})`
  b.line(
    '{',
    '  RustGround ground = rustGround(vUnityWorld.xz);',
    '  float facing = saturate(rustViewToUnity(normalize(tbn * s.normal)).y);',
    `  float detail = mix(ground.height, facing, step(0.5, ${b.float('_TerrainLayer_BlendDetail', 0)}));`
  )
  let mask: string | null = null
  if (b.hasKeyword('_TERRAINLAYER_BLEND_VERTEXALPHA')) {
    mask = 'vRustColor.a'
  } else if (b.hasKeyword('_TERRAINLAYER_BLEND_VERTEXCOLOR')) {
    mask = 'vRustColor.r'
  } else if (b.hasKeyword('_TERRAINLAYER_BLEND_MASK')) {
    mask = 'tmask'
    b.line(
      b.has('_TerrainLayer_BlendMask', 2) ? `  float tmask = ${b.tex('_TerrainLayer_BlendMask', `rustUvSet(${b.float('_TerrainLayer_BlendMaskUVSet', 0)})`)}.r;` : '  float tmask = 1.0;',
      `  tmask = mix(tmask, 1.0 - tmask, ${b.float('_TerrainLayer_BlendMaskInvert', 0)});`
    )
  }
  if (mask) {
    b.line(`  float tw = ${weight(`detail * ${mask}`)};`, '  float tn = tw;')
  } else {
    // Where it comes near the ground, and on what faces up; less with height. A thin coat settles on what is left.
    b.line(
      '  float above = vRustExtra.y;',
      `  float close = 1.0 - smoothstep(0.0, 1.0, (above - ${b.float('_TerrainLayer_DistanceFadeStart', 0)}) / max(${b.float('_TerrainLayer_DistanceFadeRange', 1)}, 1e-3));`,
      '  float slope = saturate(normalize(vUnityNormal).y);',
      `  float level = smoothstep(0.0, 1.0, (slope - ${b.float('_TerrainLayer_SteepnessFadeStart', 0.5)}) / max(${b.float('_TerrainLayer_SteepnessFadeRange', 0.5)}, 1e-3));`,
      `  float low = 1.0 - smoothstep(0.0, 1.0, (above - ${b.float('_TerrainLayer_HeightFadeStart', 2)}) / max(${b.float('_TerrainLayer_HeightFadeRange', 15)}, 1e-3));`,
      `  float tn = ${weight('slope * close * (1.0 + detail)')};`,
      `  low = ${weight('low * (1.0 + detail)')};`,
      `  float tw = min(1.0, tn + ${weight('level * (1.0 + detail)')}) * low;`,
      `  float coat = rustBlendWeight(facing, ${b.float('_TerrainLayer_CoatBlendFactor', 1.5)}, ${b.float('_TerrainLayer_CoatBlendFalloff', 5)}) * low;`,
      '  tw = 1.0 - (1.0 - tw) * (1.0 - coat);'
    )
  }
  b.line(
    '  tw *= terrainInfoShared.x;',
    '  s.terrain = tn * terrainInfoShared.x;',
    '  s.ground = ground.normal;',
    '  s.albedo = mix(s.albedo, ground.albedo, tw);',
    '  s.smoothness = mix(s.smoothness, ground.smoothness, tw);',
    '  s.metallic = mix(s.metallic, 0.0, tw);',
    '  s.specular = mix(s.specular, vec3(0.04), tw);',
    '  s.occlusion = mix(s.occlusion, 1.0, tw);',
    '}'
  )
}

/** Clothes that come in many colours: light cloth, with a mask that says where each of four tints goes. */
function colorizeLayer(b: Builder, mainSt: string) {
  b.line('{', b.has('_ColorizeMask', 2) ? `  vec4 cmask = ${b.tex('_ColorizeMask', 'uvMain', { st: mainSt })};` : '  vec4 cmask = vec4(1.0);')
  for (const channel of ['R', 'G', 'B', 'A']) {
    const color = b.color(`_ColorizeColor${channel}`, [1, 1, 1, 0])
    b.line(`  s.albedo *= mix(vec3(1.0), ${color}.rgb, cmask.${channel.toLowerCase()} * ${color}.a);`)
  }
  b.line('}')
}

function standardFamily(b: Builder) {
  const st = standardBase(b)
  if (b.hasKeyword('_COLORIZELAYER_ON')) {
    colorizeLayer(b, st)
  }
  if (b.hasKeyword('_DETAILLAYER_ON')) {
    detailLayer(b, DETAIL, st, 5, true)
  }
  if (b.hasKeyword('_SECONDARYDETAILLAYER_ON')) {
    detailLayer(b, SECONDARY_DETAIL, st, 9, false)
  }
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, st)
  }
  if (b.hasKeyword('_TERRAINLAYER_ON')) {
    terrainLayer(b)
  }
  if (b.hasKeyword('_SHOREWETNESSLAYER_ON')) {
    shoreWetness(b)
  }
}

/** Rust/Standard Blend Layer: a second full material (the "detail" maps) blended over the base. */
function blendLayerFamily(b: Builder) {
  const st = standardBase(b)
  const color = b.color('_DetailColor', [1, 1, 1, 1])
  b.line('{', `  vec2 luv = rustUvSet(${b.float('_UVSec', 0)});`)
  b.line(b.has('_DetailAlbedoMap', 3) ? `  vec3 lalb = ${b.tex('_DetailAlbedoMap', 'luv')}.rgb * ${color}.rgb;` : `  vec3 lalb = ${color}.rgb;`)
  b.line(b.has('_DetailNormalMap', 5) ? `  vec3 ln = rustNormal(${b.tex('_DetailNormalMap', 'luv', { normal: true, st: '_DetailAlbedoMap' })}, ${b.float('_DetailNormalMapScale', 1)});` : '  vec3 ln = vec3(0.0, 0.0, 1.0);')
  const glossiness = b.float('_DetailGlossiness', 0.5)
  if (b.specular) {
    const spec = b.color('_DetailSpecColor', [0.2, 0.2, 0.2, 1])
    if (b.hasKeyword('_DETAIL_SPECGLOSSMAP') && b.has('_DetailSpecGlossMap', 4)) {
      b.line(`  vec4 lsg = ${b.tex('_DetailSpecGlossMap', 'luv', { st: '_DetailAlbedoMap' })};`, `  vec3 lspec = lsg.rgb * ${spec}.rgb;`, `  float lsmooth = lsg.a * ${glossiness};`)
    } else {
      b.line(`  vec3 lspec = ${spec}.rgb;`, `  float lsmooth = ${glossiness};`)
    }
    b.line('  float lmetal = 0.0;')
  } else {
    const metallic = b.float('_DetailMetallic', 0)
    if (b.hasKeyword('_DETAIL_METALLICGLOSSMAP') && b.has('_DetailMetallicGlossMap', 4)) {
      b.line(`  vec4 lmg = ${b.tex('_DetailMetallicGlossMap', 'luv', { st: '_DetailAlbedoMap' })};`, `  float lmetal = lmg.r * ${metallic};`, `  float lsmooth = lmg.a * ${glossiness};`)
    } else {
      b.line(`  float lmetal = ${metallic};`, `  float lsmooth = ${glossiness};`)
    }
    b.line('  vec3 lspec = vec3(0.04);')
  }
  // Mask: vertex alpha (or colour) painted by the artist, modulated by the blend mask map.
  b.line(`  float lmask = mix(vRustColor.a, vRustColor.r, ${b.float('_DetailBlendMaskVertexSource', 0)}) * ${color}.a;`)
  if (b.has('_DetailBlendMaskMap', 2)) {
    b.line(
      `  float lm = ${b.tex('_DetailBlendMaskMap', `rustUvSet(${b.float('_DetailBlendMaskUVSet', 0)})`)}.g;`,
      `  lmask *= mix(lm, 1.0 - lm, ${b.float('_DetailBlendMaskMapInvert', 0)});`
    )
  }
  b.line(
    `  float lw = rustBlendWeight(lmask, ${b.float('_DetailBlendFactor', 1)}, ${b.float('_DetailBlendFalloff', 1)});`,
    '  s.albedo = mix(s.albedo, lalb, lw);',
    '  s.normal = normalize(mix(s.normal, ln, lw));',
    '  s.metallic = mix(s.metallic, lmetal, lw);',
    '  s.smoothness = mix(s.smoothness, lsmooth, lw);',
    '  s.specular = mix(s.specular, lspec, lw);',
    `  s.occlusion = mix(s.occlusion, 1.0, lw * ${b.float('_DetailBlendOverrideBaseOcclusion', 0)});`,
    '}'
  )
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, st)
  }
  if (b.hasKeyword('_SHOREWETNESSLAYER_ON')) {
    shoreWetness(b)
  }
}

/** Whether a layer is on and its paint and mask fit. Without one of them it would cover everything in one colour. */
function hasLayer(b: Builder, n: number, paint: number, mask: number) {
  const { textures } = b.data
  const fits = (prop: string, priority: number) => !textures[prop] || b.has(prop, priority)
  return b.hasKeyword(`_BLENDLAYER${n}_ON`) && fits(`_BlendLayer${n}_AlbedoMap`, paint) && fits(`_BlendLayer${n}_BlendMaskMap`, mask)
}

/** Rust/Standard Blend 4-Way: up to three extra layers, each masked by a vertex colour channel. */
function fourWayFamily(b: Builder) {
  const st = standardBase(b)
  const detailFirst = b.hasKeyword('_DETAILLAYER_ON') && (b.data.floats._DetailApplyBeforeBlendLayers ?? 0) > 0.5
  if (detailFirst) {
    detailLayer(b, DETAIL, st, 8, false)
  }
  for (const n of [1, 2, 3]) {
    const priority = 1 + n
    if (!hasLayer(b, n, priority, priority)) {
      continue
    }
    const p = `_BlendLayer${n}_`
    const color = b.color(`${p}Color`, [1, 1, 1, 1])
    b.line('{', `  vec2 luv = rustUvSet(${b.float(`${p}UVSet`, 0)});`)
    b.line(b.has(`${p}AlbedoMap`, priority) ? `  vec4 la = ${b.tex(`${p}AlbedoMap`, 'luv')};` : '  vec4 la = vec4(1.0);')
    b.line(`  vec3 lalb = la.rgb * mix(vec3(1.0), ${color}.rgb, mix(1.0, la.a, ${b.float(`${p}AlbedoTintMask`, 0)}));`)
    b.line(
      b.has(`${p}NormalMap`, priority + 4) ? `  vec3 ln = rustNormal(${b.tex(`${p}NormalMap`, 'luv', { normal: true, st: `${p}AlbedoMap` })}, ${b.float(`${p}NormalMapScale`, 1)});` : '  vec3 ln = vec3(0.0, 0.0, 1.0);'
    )
    const glossiness = b.float(`${p}Glossiness`, 0.5)
    if (b.specular) {
      const spec = b.color(`${p}SpecColor`, [0.2, 0.2, 0.2, 1])
      const hasMap = b.hasKeyword(`_LAYER${n}_SPECGLOSSMAP`) && !!b.data.textures[`${p}SpecGlossMap`]
      if (hasMap && b.has(`${p}SpecGlossMap`, priority + 7)) {
        b.line(`  vec4 lsg = ${b.tex(`${p}SpecGlossMap`, 'luv', { st: `${p}AlbedoMap` })};`, `  vec3 lspec = lsg.rgb * ${spec}.rgb;`, `  float lsmooth = lsg.a * ${glossiness};`)
      } else if (hasMap) {
        b.line('  vec3 lspec = vec3(0.04);', `  float lsmooth = ${SMOOTHNESS_WITHOUT_MAP};`)
      } else {
        b.line(`  vec3 lspec = ${spec}.rgb;`, `  float lsmooth = ${glossiness};`)
      }
      b.line('  float lmetal = 0.0;')
    } else {
      const metallic = b.float(`${p}Metallic`, 0)
      const hasMap = b.hasKeyword(`_LAYER${n}_METALLICGLOSSMAP`) && !!b.data.textures[`${p}MetallicGlossMap`]
      if (hasMap && b.has(`${p}MetallicGlossMap`, priority + 7)) {
        b.line(`  vec4 lmg = ${b.tex(`${p}MetallicGlossMap`, 'luv', { st: `${p}AlbedoMap` })};`, `  float lmetal = lmg.r * ${metallic};`, `  float lsmooth = lmg.a * ${glossiness};`)
      } else if (hasMap) {
        b.line('  float lmetal = 0.0;', `  float lsmooth = ${SMOOTHNESS_WITHOUT_MAP};`)
      } else {
        b.line(`  float lmetal = ${metallic};`, `  float lsmooth = ${glossiness};`)
      }
      b.line('  vec3 lspec = vec3(0.04);')
    }
    b.line(`  float lmask = vRustColor.${'rgb'[n - 1]};`)
    if (b.has(`${p}BlendMaskMap`, priority)) {
      b.line(`  float lm = ${b.tex(`${p}BlendMaskMap`, `rustUvSet(${b.float(`${p}BlendMaskUVSet`, 0)})`)}.g;`, `  lmask *= mix(lm, 1.0 - lm, ${b.float(`${p}BlendMaskMapInvert`, 0)});`)
    }
    b.line(
      `  float lw = rustBlendWeight(lmask, ${b.float(`${p}BlendFactor`, 1)}, ${b.float(`${p}BlendFalloff`, 1)});`,
      '  s.albedo = mix(s.albedo, lalb, lw);',
      '  s.normal = normalize(mix(s.normal, ln, lw));',
      '  s.metallic = mix(s.metallic, lmetal, lw);',
      '  s.smoothness = mix(s.smoothness, lsmooth, lw);',
      '  s.specular = mix(s.specular, lspec, lw);',
      '}'
    )
  }
  if (b.hasKeyword('_DETAILLAYER_ON') && !detailFirst) {
    detailLayer(b, DETAIL, st, 8, false)
  }
  if (b.hasKeyword('_DETAILLAYER_ON') && b.has('_DetailOcclusionMap', 10)) {
    b.line(`s.occlusion *= mix(1.0, ${b.tex('_DetailOcclusionMap', `rustUvSet(${b.float('_UVSec', 0)})`, { st: '_DetailAlbedoMap' })}.g, ${b.float('_DetailOcclusionStrength', 1)});`)
  }
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, st)
  }
  if (b.hasKeyword('_TERRAINLAYER_ON')) {
    terrainLayer(b)
  }
  if (b.hasKeyword('_SHOREWETNESSLAYER_ON')) {
    shoreWetness(b)
  }
}

/** Rust/Standard Packed Mask Blend (buses, cranes, painted concrete): like the 4-Way, but one map for the whole object says where the layers go. */
function packedMaskFamily(b: Builder) {
  const st = standardBase(b)
  const { floats } = b.data
  const detailFirst = (floats._DetailApplyBeforeBlendLayers ?? 0) > 0.5
  if (b.hasKeyword('_DETAILLAYER_ON') && detailFirst) {
    blendedDetailLayer(b, st, true)
  }
  const macroUv = `rustUvSet(${b.float('_MacroUVSet', 0)})`
  // Packed mask: R, G and B where each layer goes, A occlusion.
  b.line(b.has('_MacroPackedMaskMap', 1) ? `vec4 spots = ${b.tex('_MacroPackedMaskMap', macroUv, { placeholder: 'black' })};` : 'vec4 spots = vec4(0.0, 0.0, 0.0, 1.0);')
  for (const n of [1, 2, 3]) {
    if (!hasLayer(b, n, 2, 4)) {
      continue
    }
    const p = `_BlendLayer${n}_`
    const layer = { st: `${p}AlbedoMap` }
    b.line('{', `  vec2 luv = rustUvSet(${b.float(`${p}UVSet`, 0)});`, `  float lmask = spots.${'rgb'[n - 1]};`)
    if (b.has(`${p}BlendMaskMap`, 4)) {
      b.line(`  float lm = ${b.tex(`${p}BlendMaskMap`, `rustUvSet(${b.float(`${p}BlendMaskUVSet`, 0)})`)}.g;`, `  lmask *= mix(lm, 1.0 - lm, ${b.float(`${p}BlendMaskMapInvert`, 0)});`)
    }
    b.line(
      `  float lw = rustBlendWeight(lmask, ${b.float(`${p}BlendFactor`, 1)}, ${b.float(`${p}BlendFalloff`, 1)});`,
      `  vec4 la = ${b.color(`${p}Color`, [1, 1, 1, 1])}${b.has(`${p}AlbedoMap`, 2) ? ` * ${b.tex(`${p}AlbedoMap`, 'luv')}` : ''};`,
      '  s.albedo = mix(s.albedo, la.rgb, lw);',
      '  s.alpha = mix(s.alpha, la.a, lw);'
    )
    if (b.has(`${p}NormalMap`, 5)) {
      b.line(`  s.normal = mix(s.normal, rustNormal(${b.tex(`${p}NormalMap`, 'luv', { normal: true, ...layer })}, ${b.float(`${p}NormalMapScale`, 1)}), lw);`)
    } else if (!b.data.textures[`${p}NormalMap`]) {
      b.line('  s.normal = mix(s.normal, vec3(0.0, 0.0, 1.0), lw);')
    }
    // With a map the sliders count for nothing. One there's no room for leaves things the way they are below.
    if (!b.hasKeyword(`_LAYER${n}_METALLICGLOSSMAP`)) {
      b.line(`  s.metallic = mix(s.metallic, ${b.float(`${p}Metallic`, 0)}, lw);`, `  s.smoothness = mix(s.smoothness, ${b.float(`${p}Glossiness`, 0.5)}, lw);`)
    } else if (b.has(`${p}MetallicGlossMap`, 6)) {
      b.line(`  vec4 lmg = ${b.tex(`${p}MetallicGlossMap`, 'luv', layer)};`, '  s.metallic = mix(s.metallic, lmg.r, lw);', '  s.smoothness = mix(s.smoothness, lmg.a, lw);')
    }
    b.line('}')
  }
  b.line('s.occlusion *= spots.a;')
  // The shape of the whole object, which the relief of the layers lies on.
  if (b.has('_MacroNormalMap', 3)) {
    b.line('{', `  vec3 macro = rustNormal(${b.tex('_MacroNormalMap', macroUv, { normal: true })}, ${b.float('_MacroNormalScale', 1)});`)
    if ((floats._MacroUVSet ?? 0) > 0.5) {
      b.line(
        '  mat3 macroFrame = rustTangentFrame(-vViewPosition, geoNormal, vRustUv.zw);',
        '  #ifdef DOUBLE_SIDED',
        '    macroFrame[0] *= gl_FrontFacing ? 1.0 : -1.0;',
        '    macroFrame[1] *= gl_FrontFacing ? 1.0 : -1.0;',
        '  #endif',
        '  macro = (macroFrame * macro) * tbn;'
      )
    }
    b.line('  s.normal = rustReorientNormal(s.normal, macro);', '}')
  }
  if (b.hasKeyword('_DETAILLAYER_ON') && !detailFirst) {
    blendedDetailLayer(b, st, false)
  }
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, st)
  }
  // No terrain layer: the ground's own textures would leave no room for the masks. Only the ziggurat's pipes have one, for the soil at their foot.
  if (b.hasKeyword('_SHOREWETNESSLAYER_ON')) {
    shoreWetness(b)
  }
}

/** Core/Foliage (leaves, bushes, palms): translucent, two-sided, near-diffuse. */
function foliageFamily(b: Builder) {
  const d = b.data
  b.specular = true
  b.translucency = true
  const normalMode = d.floats._DoubleSidedNormalMode
  b.backFace = normalMode === 1 ? 'mirror' : normalMode === 2 ? 'none' : 'flip'
  const albedo = firstTexture(d, '_BaseColorMap', '_MainTex', '_Albedo')
  const st = albedo ?? '_BaseColorMap'
  if (b.has(albedo, 0)) {
    b.albedoProp = albedo
    b.line(`vec4 base = ${b.tex(albedo, 'vRustUv.xy')};`)
  } else {
    b.line('vec4 base = vec4(1.0);')
  }
  // FoliageGrid's instanced grass materials (_FOLIAGE_INSTANCING_ON) carry a dark _BaseColor (~0.1) that isn't a
  // tint: their atlas already holds the plants' colours, and multiplying by it turns the grass black. The same
  // ground_plants materials placed by clutter prefabs (road/monument grass) lack that keyword but fade with distance.
  // The jungle's plants are shaded by themselves: their base colour is one, and they say how much light each corner gets.
  const isShaded = (d.floats._VertexOcclusionStrength ?? 0) > 0
  const ignoreBase = !isShaded && (b.hasKeyword('_FOLIAGE_INSTANCING_ON') || b.hasKeyword('_DISTANCEFADEENABLED_ON'))
  // Core/Foliage's colours are HDR properties, used as stored (linear): decoding them as sRGB turns the swamp
  // trees' 0.33 grey into 0.09, near black, and the icicles' 5.5 into 40.
  const linear = d.shader === 'Core/Foliage'
  const color = b.color(firstColor(d, '_BaseColor', '_Color'), [1, 1, 1, 1], linear)
  if (ignoreBase) {
    // Its hue still counts: olive in the temperate biome, straw in the desert. Blades are dark down at the
    // roots, where the others keep the light out (the vertex colour's red is the height along the blade).
    b.line(
      `vec3 grassHue = ${color}.rgb / max(rustMax3(${color}.rgb), 1e-3);`,
      // Frosted plants are cold, not purple.
      'grassHue = min(grassHue, vec3(1.0, 1.0, grassHue.g * 1.06));',
      'grassHue.r = max(grassHue.r, grassHue.b * 0.8);',
      'float grassOpen = smoothstep(0.0, 0.75, vRustColor.r);',
      's.albedo = base.rgb * mix(vec3(1.0), grassHue, 0.7) * mix(0.22, 0.52, grassOpen);',
      's.alpha = base.a;'
    )
  } else {
    // Snow on trees has colours past white.
    b.line(`s.albedo = min(base.rgb * ${color}.rgb, vec3(0.62));`, 's.alpha = base.a;')
  }
  // Translucency map: RGB the colour light picks up passing through, A the leaf's thickness.
  b.line(b.has('_TranslucencyMap', 2) ? `vec4 trans = ${b.tex('_TranslucencyMap', 'vRustUv.xy', { st })};` : 'vec4 trans = vec4(0.5, 0.5, 0.5, 0.5);')
  b.line(`s.translucency = trans.rgb * ${b.color('_Translucency', [0.5, 0.5, 0.5, 1], linear)}.rgb${ignoreBase ? ' * mix(vec3(1.0), grassHue, 0.7) * grassOpen * 0.55' : ''};`)
  const normal = firstTexture(d, '_NormalMap', '_BumpMap')
  if (b.has(normal, 1)) {
    const scale = b.float(firstFloat(d, '_NormalScale', '_BumpScale'), 1)
    const fromThickness = b.hasKeyword('_NORMALSCALEFROMTHICKNESSENABLED_ON') ? ' * (1.0 - trans.a)' : ''
    b.line(`s.normal = rustNormal(${b.tex(normal, 'vRustUv.xy', { normal: true, st })}, ${scale}${fromThickness});`)
  }
  // HDRP / Unreal-style inputs: perceptual roughness and a 0..1 specular level (F0 = 0.08 × level).
  b.line(`s.smoothness = 1.0 - ${b.float('_Roughness', 0.8)};`, `s.specular = vec3(0.08 * ${b.float('_Specular', 0.5)});`)
  b.line(`s.occlusion = mix(1.0, vRustColor.a, ${b.float('_VertexOcclusionStrength', 0)});`)

  if (b.hasKeyword('_TINTENABLED_ON')) {
    let mask = '1.0'
    if (b.hasKeyword('_TINTMASKSOURCE_BLACK')) {
      mask = '0.0'
    } else if (b.hasKeyword('_TINTMASKSOURCE_TEXTURE')) {
      mask = b.has('_TintMask', 3) ? `${b.tex('_TintMask', 'vRustUv.xy', { st })}.r` : '1.0'
    }
    b.line(
      '{',
      '  float r = vRustExtra.x;',
      `  vec3 tbase = mix(${b.color('_TintBase1', [1, 1, 1, 1])}.rgb, ${b.color('_TintBase2', [1, 1, 1, 1])}.rgb, r);`,
      `  vec3 tcol = mix(${b.color('_TintColor1', [1, 1, 1, 1])}.rgb, ${b.color('_TintColor2', [1, 1, 1, 1])}.rgb, r);`
    )
    if ((d.floats._TintBiome ?? -1) >= 0) {
      b.usesBiome = true
      // Brighter than the plain tint, by eye: leaves let light through that is not worked out here.
      b.line(`  tcol *= rustBiomeTint(${b.float('_TintBiome', 4)}, vUnityWorld.xz) * 1.55;`)
    }
    b.line(`  s.albedo *= mix(tbase, tcol, ${mask});`, '}')
  }
}

/** Nature/Cliff (rock formations): tiled rock detail over a baked global normal / cavity / AO map. */
function cliffFamily(b: Builder) {
  const d = b.data
  b.terrainNormal = 'geometry'
  const rock = firstTexture(d, '_RockAlbedo', '_Albedo', '_MainTex')
  if (b.has(rock, 0)) {
    b.albedoProp = rock
    b.line(`s.albedo = ${b.tex(rock, 'vRustUv.xy')}.rgb;`)
  } else {
    b.line('s.albedo = vec3(0.3);')
  }
  // Cliff data: R ambient occlusion, G cavities, B peaks.
  b.line(b.has('_CliffDataMap', 2) ? `vec4 cliff = ${b.tex('_CliffDataMap', 'vRustUv.xy')};` : 'vec4 cliff = vec4(1.0, 0.0, 0.0, 1.0);')
  // Packed spec: G smoothness, B occlusion.
  b.line(b.has('_RockPackedSpec', 4) ? `vec4 rockSpec = ${b.tex('_RockPackedSpec', 'vRustUv.xy')};` : 'vec4 rockSpec = vec4(0.0, 0.3, 1.0, 1.0);')
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, '_GlobalNormal', '_BiomeLayer_TintSplatIndex', 3)
  }
  b.line(
    `float cavity = saturate(pow(cliff.g, ${b.float('_CavityMaskPower', 8)}) * ${b.float('_CavityMaskBrightness', 1)});`,
    `float peaks = saturate(pow(cliff.b, ${b.float('_PeaksMaskPower', 8)}) * ${b.float('_PeaksMaskBrightness', 1)});`,
    `s.albedo *= mix(vec3(1.0), ${b.color('_CavityTinting', [1, 1, 1, 1])}.rgb, cavity);`,
    `s.albedo *= mix(1.0, ${b.float('_PeaksBrightness', 1)}, peaks);`,
    `s.occlusion = mix(1.0, cliff.r, ${b.float('_AOIntensity', 1)}) * rockSpec.b;`,
    's.smoothness = rockSpec.g * 0.5;'
  )
  const global = b.has('_GlobalNormal', 1) ? `rustNormal(${b.tex('_GlobalNormal', 'vRustUv.xy', { normal: true })}, 1.0)` : 'vec3(0.0, 0.0, 1.0)'
  const detail = b.has('_RockNormal', 3) ? `rustNormal(${b.tex('_RockNormal', 'vRustUv.xy', { normal: true })}, 1.0)` : 'vec3(0.0, 0.0, 1.0)'
  b.line(`s.normal = rustBlendNormals(${global}, ${detail});`)
  // Upward-facing rock takes on the terrain surface around it.
  if ('_TerrainBlendFactor' in d.floats) {
    b.usesTerrainAlbedo = true
    b.line(
      '{',
      '  vec3 up = rustViewToUnity(normalize(tbn * s.normal));',
      `  float tw = saturate((up.y - ${b.float('_TerrainBlendOffset', 0.5)}) * ${b.float('_TerrainBlendFactor', 4)}) * terrainInfoShared.x;`,
      '  s.terrain = tw;',
      '  s.albedo = mix(s.albedo, rustGround(vUnityWorld.xz).albedo, tw);',
      '  s.smoothness = mix(s.smoothness, 0.1, tw);',
      '  s.occlusion = mix(s.occlusion, 1.0, tw * 0.5);',
      '}'
    )
  }
  if (b.hasKeyword('_SHOREWETNESSLAYER_ON')) {
    shoreWetness(b)
  }
}

/** Nature/Cliff_LOD: baked albedo / normal, with a baked mask of where the terrain shows through. */
function cliffLodFamily(b: Builder) {
  const d = b.data
  b.terrainNormal = 'geometry'
  const albedo = firstTexture(d, '_Albedo', '_MainTex')
  if (b.has(albedo, 0)) {
    b.albedoProp = albedo
    b.line(`s.albedo = ${b.tex(albedo, 'vRustUv.xy')}.rgb;`)
  } else {
    b.line('s.albedo = vec3(0.3);')
  }
  if (b.hasKeyword('_BIOMELAYER_ON')) {
    biomeLayer(b, albedo ?? '_Albedo', '_BiomeLayer_TintSplatIndex', 3)
  }
  if (b.has('_Normal', 1)) {
    b.line(`s.normal = rustNormal(${b.tex('_Normal', 'vRustUv.xy', { normal: true })}, 1.0);`)
  }
  b.line('s.smoothness = 0.15;')
  if (b.has('_TerrainMask', 2)) {
    b.usesTerrainAlbedo = true
    b.line(
      `float tw = ${b.tex('_TerrainMask', 'vRustUv.xy')}.r * terrainInfoShared.x;`,
      's.terrain = tw;',
      's.albedo = mix(s.albedo, rustGround(vUnityWorld.xz).albedo, tw);',
      's.smoothness = mix(s.smoothness, 0.1, tw);'
    )
  }
}

/** Core/Skin (bodies, faces and eyes): coloured skin with pores up close, and short hair painted on. */
function skinFamily(b: Builder) {
  const { textures } = b.data
  b.specular = true
  if (b.has('_BaseColorMap', 0)) {
    b.albedoProp = '_BaseColorMap'
    b.line(`vec4 base = ${b.tex('_BaseColorMap', 'vRustUv.xy')};`)
  } else {
    b.line('vec4 base = vec4(0.5, 0.35, 0.28, 1.0);')
  }
  // The alpha says where the tint goes: only the iris, on eyes.
  b.line(`s.albedo = base.rgb * mix(vec3(1.0), ${b.color('_BaseColorTint', [1, 1, 1, 1])}.rgb, base.a) * ${b.float('_BaseColorBrightness', 1)};`)
  b.line(b.has('_SpecularMap', 2) ? `vec4 spec = ${b.tex('_SpecularMap', 'vRustUv.xy')};` : `vec4 spec = vec4(0.5, 0.5, 0.5, ${b.float('_Glossiness', 0.5)});`)
  b.line(`float roughness = saturate((1.0 - spec.a) * ${b.float('_Roughness', 1)});`, `s.specular = vec3(clamp(0.08 * mix(${b.float('_SpecularMin', 0)}, ${b.float('_SpecularMax', 1)}, spec.g), 0.0, 0.12));`)
  if (b.has('_NormalMap', 1)) {
    b.line(`s.normal = rustNormal(${b.tex('_NormalMap', 'vRustUv.xy', { normal: true })}, 1.0);`)
  }
  if (b.has('_ScatterMap', 3)) {
    b.line(`s.occlusion = mix(1.0, ${b.tex('_ScatterMap', 'vRustUv.xy')}.b, ${b.float('_OcclusionStrength', 1)});`)
  }
  if (b.has('_DetailNormalMap', 6)) {
    b.line(`s.normal = rustBlendNormals(s.normal, rustNormal(${b.tex('_DetailNormalMap', `vRustUv.xy * ${b.float('_DetailScale', 15)}`, { normal: true })}, ${b.float('_DetailAmount', 0.3)}));`)
  }
  for (const [map, color, uv] of [
    ['_HairPackedMapUV1', '_HairBaseColorUV1', 'vRustUv.zw'],
    ['_HairPackedMapUV2', '_HairBaseColorUV2', 'vRustUv2'],
  ] as const) {
    if (!textures[map] || !b.has(map, 4)) {
      continue
    }
    b.usesUv2 ||= uv === 'vRustUv2'
    // R how much hair, G and A its normal, B its roughness.
    b.line(
      '{',
      `  vec4 hair = ${b.tex(map, uv)};`,
      `  float amount = hair.r * ${b.color(color, [0, 0, 0, 1])}.a;`,
      `  s.albedo = mix(s.albedo, ${b.color(color, [0, 0, 0, 1])}.rgb, amount);`,
      `  s.specular = mix(s.specular, vec3(0.08 * ${b.float('_HairSpecular', 0.05)}), amount);`,
      `  roughness = mix(roughness, ${b.float('_HairRoughness', 0.9)}, amount);`,
      '}'
    )
  }
  b.line('s.smoothness = 1.0 - roughness;')
}

/** Core/Hair (manes, beards, tassels): cards with strands on them, coloured from the root to the tip. */
function hairFamily(b: Builder) {
  b.specular = true
  if (b.has('_BaseColorMap', 0)) {
    b.albedoProp = '_BaseColorMap'
    b.line(`vec4 base = ${b.tex('_BaseColorMap', 'vRustUv.xy', { isSharp: true })};`)
  } else {
    b.line('vec4 base = vec4(1.0);')
  }
  // Composite map: B how far along the strand.
  b.line(b.has('_CompositeMap', 1) ? `float along = ${b.tex('_CompositeMap', 'vRustUv.xy')}.b;` : 'float along = 0.5;')
  // Only how light the map is counts: Santa's beard has a yellow one. The colours are HDR, stored linear, and some tips are at 1024, for white.
  const color = `mix(${b.color('_RootColor', [1, 1, 1, 1], true)}.rgb, ${b.color('_TipColor', [1, 1, 1, 1], true)}.rgb, pow(along, max(${b.float('_TipPower', 1)}, 0.01)))`
  b.line(`s.albedo = vec3(dot(base.rgb, vec3(0.2126, 0.7152, 0.0722))) * clamp(${color} * ${b.float('_Brightness', 1)}, 0.0, 1.0);`, 's.alpha = base.a;')
  b.line(`s.smoothness = 1.0 - ${b.float('_HairRoughness', 0.5)};`, `s.specular = vec3(clamp(0.08 * ${b.float('_HairSpecular', 0.5)}, 0.0, 0.12));`)
}

/** Core/Fur: many copies of the skin around each other, with less of every strand the further out they are. */
function furFamily(b: Builder) {
  b.specular = true
  if (b.has('_BaseColorMap', 0)) {
    b.albedoProp = '_BaseColorMap'
    b.line(`vec4 base = ${b.tex('_BaseColorMap', 'vRustUv.xy')};`)
  } else {
    b.line('vec4 base = vec4(1.0);')
  }
  // Vertex colour: RGB how far out this copy is, A how long the fur is there. The map's alpha is how high its strands are.
  // The copy at 0 is the skin itself. Hats don't have one: close to the skin, strands leave hardly any gaps.
  b.line(
    'float height = vRustColor.r;',
    `float needed = height * height * mix(0.5, 1.0, saturate(${b.float('_TipThinning', 0.5)})) * mix(1.3, 0.8, saturate(${b.float('_Density', 0.75)}));`,
    's.alpha = height < 0.02 ? 1.0 : saturate(0.5 + (base.a * vRustColor.a - needed) * 2.0);',
    `s.albedo = base.rgb * ${b.color('_BaseColor', [1, 1, 1, 1])}.rgb;`,
    `s.occlusion = mix(1.0 - ${b.float('_RootShadow', 0.5)}, 1.0, height);`
  )
  if (b.has('_OcclusionMap', 2)) {
    b.line(`s.occlusion *= ${b.tex('_OcclusionMap', 'vRustUv.xy')}.g;`)
  }
  if (b.has('_NormalMap', 1)) {
    b.line(`s.normal = rustNormal(${b.tex('_NormalMap', 'vRustUv.xy', { normal: true })}, ${b.float('_NormalScale', 1)});`)
  }
  b.line(`s.smoothness = 1.0 - ${b.float('_Roughness', 0.8)};`, `s.specular = vec3(0.08 * ${b.float('_Specular', 0.3)});`)
}

/** What somebody painted on a sign, over everything else. Its place is in the second set of UVs, and nothing goes past its edges. */
function paintedLayer(b: Builder) {
  const { floats, keywords } = b.data
  const of = (...names: string[]) => names.find((x) => x in floats) ?? names[0]
  const [glossiness, metallic] = keywords.includes('_DECAL_LAYER1AND2_ON')
    ? [of('_DecalGlossiness2'), of('_DecalMetallic2')]
    : [of('_DecalGlossiness', '_Decal2Glossiness'), of('_DecalMetalic', '_Decal2Metallic')]
  b.line(
    '{',
    `  vec4 painted = ${b.tex(PAINTED, 'vRustUv.zw')};`,
    '  vec2 off = abs(vRustUv.zw - 0.5);',
    '  float cover = painted.a * step(max(off.x, off.y), 0.501);',
    '  s.albedo = mix(s.albedo, painted.rgb, cover);',
    `  s.smoothness = mix(s.smoothness, ${b.float(glossiness, 0)}, cover);`,
    `  s.metallic = mix(s.metallic, ${b.float(metallic, 0)}, cover);`
  )
  if (keywords.includes('_ALPHAPREMULTIPLY_ON') || keywords.includes('_ALPHABLEND_ON')) {
    b.line('  s.alpha = max(s.alpha, cover);')
  }
  b.line('}')
}

type Family = 'skin' | 'hair' | 'fur' | 'standard' | 'blendLayer' | 'fourWay' | 'packedMask' | 'foliage' | 'cliff' | 'cliffLod'

function familyOf(data: MaterialData, kind: MaterialKind): Family {
  if (kind === 'cliffLod' || kind === 'cliff' || kind === 'foliage') {
    return kind
  }
  if (data.shader === 'Core/Skin') {
    return 'skin'
  }
  if (data.shader === 'Core/Hair') {
    return 'hair'
  }
  if (data.shader === 'Core/Fur') {
    return 'fur'
  }
  if (data.shader.includes('Blend 4-Way')) {
    return 'fourWay'
  }
  if (data.shader.includes('Packed Mask')) {
    return 'packedMask'
  }
  if (data.shader.includes('Blend Layer') || data.keywords.includes('_DETAILBLENDLAYER_ON')) {
    return 'blendLayer'
  }
  return 'standard'
}

function generate(data: MaterialData, family: Family, granted: Set<string> | null) {
  const b = new Builder(data, granted)
  b.specular = family !== 'foliage' && family !== 'cliff' && family !== 'cliffLod' && data.shader.includes('Specular')
  switch (family) {
    case 'skin':
      skinFamily(b)
      break
    case 'hair':
      hairFamily(b)
      break
    case 'fur':
      furFamily(b)
      break
    case 'foliage':
      foliageFamily(b)
      break
    case 'cliff':
      cliffFamily(b)
      break
    case 'cliffLod':
      cliffLodFamily(b)
      break
    case 'fourWay':
      fourWayFamily(b)
      break
    case 'packedMask':
      packedMaskFamily(b)
      break
    case 'blendLayer':
      blendLayerFamily(b)
      break
    default:
      standardFamily(b)
  }
  if (b.has(PAINTED, 0)) {
    paintedLayer(b)
  }
  return b
}

/** Texture units the shared terrain data takes in a program. */
function sharedUnits(b: Builder) {
  // Biome map; the ground adds splat 0/1 and its two arrays; height adds one more.
  return (b.usesBiome || b.usesTerrainAlbedo ? 1 : 0) + (b.usesTerrainAlbedo ? 4 : 0) + (b.terrainDelta || b.terrainNormal === 'terrain' ? 1 : 0)
}

function surfaceFunction(b: Builder) {
  return [
    ...(b.values.length > 0 ? [`uniform vec4 rustValues[${b.values.length / 4}];`] : []),
    ...b.decls,
    'RustSurface rustSurface(mat3 tbn, vec3 geoNormal) {',
    '  RustSurface s;',
    '  s.albedo = vec3(1.0);',
    '  s.alpha = 1.0;',
    '  s.normal = vec3(0.0, 0.0, 1.0);',
    '  s.metallic = 0.0;',
    '  s.smoothness = 0.5;',
    '  s.specular = vec3(0.04);',
    '  s.occlusion = 1.0;',
    '  s.emission = vec3(0.0);',
    '  s.translucency = vec3(0.0);',
    '  s.terrain = 0.0;',
    '  s.ground = vec2(0.0);',
    ...b.lines.map((l) => `  ${l}`),
    '  return s;',
    '}',
  ].join('\n')
}

/**
 * Turns Unity materials into three.js materials running ports of Rust's own shaders: Rust/Standard
 * (metallic / specular setup, detail, Blend Layer, Blend 4-Way, Packed Mask Blend, Terrain Blend, biome tint, shore
 * wetness), Core/Foliage, Core/Skin and the Nature/Cliff family. The client's compiled shaders are Direct3D
 * bytecode, so each family is re-expressed from its real properties, keywords and maps, as GLSL patched
 * into MeshStandardMaterial's lighting. Textures arrive asynchronously and are slotted in as they load.
 */
/** What a created material holds on to besides itself: the textures it asked for, and its albedo map's copy. */
interface MaterialHolds {
  textures: [key: string, linear: boolean][]
  /** What puts a loaded texture to use, one for each of `textures`. */
  uses: ((texture: THREE.Texture | null) => void)[]
  map: THREE.Texture | null
  released: boolean
}

/** The cubes for map makers. */
const TILED_SHADER = /^Developer\/LocalCoord/

/** Bundles call it one thing, Ferrite's files the other. */
const CABLE_SHADER = /^(Custom|Rust)\/Wire$/

/** How the wind moves a material, from its settings in Rust. Null for what stands still. */
function windOf(data: MaterialData) {
  const f = data.floats
  if (data.shader === 'Core/Foliage' && data.keywords.includes('_WINDENABLED_ON')) {
    const bend = new THREE.Vector4(f._WindHeightBendAmplitude ?? 0, f._WindHeightBendExponent ?? 1, f._WindHeightBendFrequency ?? 0, f._WindHeightBendDirAdherence ?? 0)
    const shake = new THREE.Vector4(f._WindBranchAmplitude ?? 0, f._WindBranchFrequency ?? 0, f._WindFlutterAmplitude ?? 0, f._WindFlutterFrequency ?? 0)
    return { kind: 1, bend, shake }
  }
  if (data.shader.includes('+ Wind') && (f._Wind ?? 0) > 0.5) {
    // Amplitudes are centimetres.
    const bend = new THREE.Vector4(f._WindAmplitude1 ?? 2, f._WindAmplitude2 ?? 5, f._WindFrequency ?? 0.33, f._WindPhase ?? 1)
    return { kind: 2, bend, shake: new THREE.Vector4(f._WindNoiseScale ?? 1, 0, 0, 0) }
  }
  return null
}

/**
 * A number for each shader the generated code makes. One list for every factory: a renderer keeps its
 * programs by these numbers, also after the factory that asked for them was replaced.
 */
const PROGRAM_IDS = new Map<string, number>()

/** However clear glass is, what it reflects shows in full. */
const GLASS = /* glsl */ `
#ifdef RUST_GLASS
{
	vec3 shine = totalSpecular + totalEmissiveRadiance;
	float clear = diffuseColor.a;
	diffuseColor.a = clear + ( 1.0 - clear ) * clamp( max( shine.r, max( shine.g, shine.b ) ), 0.0, 1.0 );
	outgoingLight = ( ( outgoingLight - shine ) * clear + shine ) / max( diffuseColor.a, 1e-3 );
}
#endif
`

export class MaterialFactory {
  private readonly cache = new Map<string, MaterialEntry | null>()
  private readonly holds = new Map<string, MaterialHolds>()
  /** Who asked for each texture. */
  private readonly users = new Map<string, Set<MaterialHolds>>()

  constructor(
    private readonly loadTexture: TextureLoader,
    private readonly shared: TerrainSharedUniforms,
    private readonly alphaToCoverage: boolean,
    private readonly maxTextures = 16
  ) {}

  get(key: string, data: MaterialData | null): MaterialEntry | null {
    let entry = this.cache.get(key)
    if (entry === undefined) {
      entry = data ? this.create(key, data) : null
      this.cache.set(key, entry)
    }
    return entry
  }

  /** The textures a material asked for. */
  texturesOf(key: string) {
    return this.holds.get(key)?.textures ?? []
  }

  /** Puts another copy of a texture (another size of it) to use everywhere the texture is. */
  replaceTexture(key: string, linear: boolean, texture: THREE.Texture) {
    for (const holds of this.users.get(key) ?? []) {
      holds.textures.forEach(([other, isLinear], i) => {
        if (other === key && isLinear === linear) {
          holds.uses[i](texture)
        }
      })
    }
  }

  has(key: string) {
    return this.cache.has(key)
  }

  /** Resolves once a material has its textures, or right away without one. */
  async whenLoaded(key: string) {
    await this.cache.get(key)?.loaded
  }

  /** Keys of the materials there are now. */
  keys() {
    return [...this.cache.keys()]
  }

  /**
   * Disposes a material nothing draws with any more. Returns the textures it asked for, which the
   * caller hands back to whoever loaded them. A later get() creates it afresh.
   */
  release(key: string): [key: string, linear: boolean][] {
    const entry = this.cache.get(key)
    this.cache.delete(key)
    entry?.material.dispose()
    const holds = this.holds.get(key)
    this.holds.delete(key)
    if (!holds) {
      return []
    }
    holds.released = true
    holds.map?.dispose()
    for (const [texture] of holds.textures) {
      const users = this.users.get(texture)
      users?.delete(holds)
      if (users?.size === 0) {
        this.users.delete(texture)
      }
    }
    return holds.textures
  }

  private create(key: string, data: MaterialData): MaterialEntry | null {
    const kind = classifyMaterial(data)
    if (kind === 'skip') {
      return null
    }
    const holds: MaterialHolds = { textures: [], uses: [], map: null, released: false }
    this.holds.set(key, holds)
    const loads: Promise<unknown>[] = []
    const load = (textureKey: string, linear: boolean, use: (texture: THREE.Texture | null) => void) => {
      const users = this.users.get(textureKey)
      if (users) users.add(holds)
      else this.users.set(textureKey, new Set([holds]))
      holds.textures.push([textureKey, linear])
      holds.uses.push(use)
      loads.push(
        this.loadTexture(textureKey, linear).then((texture) => {
          if (!holds.released) {
            use(texture)
          }
        })
      )
    }
    const family = familyOf(data, kind)

    // Two passes: the first lists the maps the material would sample, by priority; the second
    // generates code for those textures that fit in the GPU's units.
    const plan = generate(data, family, null)
    const budget = Math.max(4, this.maxTextures - RESERVED_UNITS - sharedUnits(plan))
    const granted = new Set(
      [...new Set([...plan.requests].sort((a, b) => a.priority - b.priority).map((r) => data.textures[r.prop].key))].slice(0, budget)
    )
    const b = generate(data, family, granted)

    const material = new THREE.MeshStandardMaterial({ name: `${data.name} (${data.shader})`, roughness: 1, metalness: 0 })
    ;(material as THREE.MeshStandardMaterial & { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { color: [1, 1, 1, 1], uv1: [0, 0] }
    const f = data.floats

    switch (family) {
      case 'foliage':
        material.side = (f._FaceCulling ?? 0) === 1 ? THREE.BackSide : (f._FaceCulling ?? 0) === 0 || (f._TwoSided ?? 1) > 0.5 ? THREE.DoubleSide : THREE.FrontSide
        material.alphaTest = f._OpacityMaskClip ?? f._Cutoff ?? f._AlphaCutoff ?? 0.5
        material.alphaToCoverage = this.alphaToCoverage
        break
      case 'cliff':
      case 'cliffLod':
        break
      case 'hair':
        material.side = THREE.DoubleSide
        material.alphaTest = f._OpacityMaskClip ?? 0.333
        material.alphaToCoverage = this.alphaToCoverage
        break
      case 'fur':
        material.alphaTest = 0.5
        material.alphaToCoverage = this.alphaToCoverage
        break
      default:
        if ((f._DoubleSided ?? 0) > 0.5 || f._Cull === 0) {
          material.side = THREE.DoubleSide
        } else if (f._Cull === 1) {
          material.side = THREE.BackSide
        }
        if (data.keywords.includes('_ALPHATEST_ON')) {
          // Some materials cut at 1, which keeps what is fully solid. Smoothed edges would leave nothing there.
          material.alphaTest = Math.min(f._Cutoff ?? f._AlphaCutoff ?? 0.5, 0.95)
          material.alphaToCoverage = this.alphaToCoverage
        }
        // Core/Generic, such as cobwebs, has its own name for the same.
        if (data.keywords.includes('_OPACITYMASK_ON')) {
          material.alphaTest = f._OpacityMaskClip ?? 0.333
          material.alphaToCoverage = this.alphaToCoverage
        }
        if (kind === 'transparent' || kind === 'decal') {
          material.transparent = true
          material.depthWrite = false
        }
    }
    // Tunnels and halls often only have their inner side, and thin roofs only their outer one: both keep the sun out.
    material.shadowSide = THREE.DoubleSide

    // The albedo map rides in three.js's own `map` slot, so shadow casting picks up its alpha cut-out.
    if (b.albedoProp) {
      const albedo = data.textures[b.albedoProp]
      const channel = (f._MainTexUVSet ?? 0) === 1 ? 1 : 0
      // Objects draw with the placeholder straight away; the texture swaps in once uploaded, into
      // the same program (same channel, map already present), so no recompile.
      material.map = channel === 1 ? WHITE_ON_UV1 : PLACEHOLDER.white
      load(albedo.key, false, (loaded) => {
        if (!loaded) {
          // Nothing to show: grey stands out less than white, which layers on top would tint.
          material.map = channel === 1 ? material.map : PLACEHOLDER.grey
          return
        }
        if (holds.map?.source === loaded.source) {
          return
        }
        const instance = shareTexture(loaded)
        holds.map?.dispose()
        holds.map = instance
        instance.repeat.set(albedo.scale[0], albedo.scale[1])
        instance.offset.set(albedo.offset[0], albedo.offset[1])
        instance.channel = channel
        material.map = instance
      })
    }
    for (const slot of b.slots.values()) {
      const uniform = b.uniforms[`rt_${glslName(slot.prop)}`]
      load(data.textures[slot.prop].key, slot.normal, (loaded) => {
        if (loaded) {
          uniform.value = loaded
        }
      })
    }

    const surface = surfaceFunction(b)
    b.uniforms.rustValues = { value: new Float32Array(b.values) }
    const defines: Record<string, string> = {}
    if (b.terrainDelta) {
      defines.RUST_TERRAIN_DELTA = ''
    }
    if (b.usesUv2) {
      defines.RUST_UV2 = ''
    }
    if (kind === 'decal') {
      defines.RUST_DECAL = ''
    }
    if (kind === 'transparent' && (data.shader.includes('Refraction') || data.keywords.includes('_ALPHAPREMULTIPLY_ON'))) {
      defines.RUST_GLASS = ''
    }
    if (CABLE_SHADER.test(data.shader)) {
      defines.RUST_CABLE = (f._PixelScale || 0.0005).toFixed(6)
    }
    const isTiled = TILED_SHADER.test(data.shader)
    if (isTiled) {
      const { _BaseScale: scale = [1, 1, 1], _BaseOffset: offset = [0, 0, 0] } = data.colors
      defines.RUST_TILED = SIDE_STEP.toFixed(1)
      b.uniforms.rustTileScale = { value: new THREE.Vector3(scale[0], scale[1], scale[2]) }
      b.uniforms.rustTileOffset = { value: new THREE.Vector3(offset[0], offset[1], offset[2]) }
    }
    const wind = windOf(data)
    if (wind) {
      defines.RUST_WIND = String(wind.kind)
      b.uniforms.rustWindBend = { value: wind.bend }
      b.uniforms.rustWindShake = { value: wind.shake }
    }
    material.defines = defines
    const signature = [surface, b.terrainNormal, b.backFace, b.specular, b.translucency, b.terrainDelta, kind === 'decal', wind?.kind ?? 0, defines.RUST_CABLE, defines.RUST_GLASS, isTiled].join('|')
    let programId = PROGRAM_IDS.get(signature)
    if (programId === undefined) {
      programId = PROGRAM_IDS.size
      PROGRAM_IDS.set(signature, programId)
    }
    material.customProgramCacheKey = () => `rust:${programId}`
    // Drawing by program saves switching back and forth (see map-scene.ts).
    material.userData.program = programId + 1
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.shared, b.uniforms)
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_DECLS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_WIND}`).replace('#include <fog_vertex>', `#include <fog_vertex>\n${VERTEX_BODY}`)
      shader.fragmentShader = shader.fragmentShader
        // After every *_pars_fragment chunk, so three.js's own uniforms (map, lights) are declared.
        .replace('void main() {', `${FRAGMENT_LIB}\n${surface}\nvoid main() {`)
        .replace('#include <map_fragment>', surfaceCall(b.terrainNormal, b.backFace))
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( 1.0 - rustSurf.smoothness, 0.0, 1.0 );')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rustSurf.metallic;')
        .replace('#include <normal_fragment_maps>', 'normal = rustNormalView;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = rustSurf.emission;')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${b.specular ? SPECULAR_SETUP : ''}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${b.translucency ? TRANSLUCENCY : ''}`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${OCCLUSION}`)
        .replace('#include <opaque_fragment>', `${GLASS}\n#include <opaque_fragment>`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${BAKE}`)
    }
    // Settles after the ones above put the textures in place.
    const loaded = Promise.allSettled(loads).then(() => undefined)
    const castsShadow = kind !== 'decal' && (kind !== 'transparent' || (!/glass|refraction/i.test(`${data.name} ${data.shader}`) && (data.colors._Color?.[3] ?? 1) > 0.9))
    return { material, kind, castsShadow, vertexColors: wind !== null || surface.includes('vRustColor'), tiled: isTiled, loaded }
  }

  dispose() {
    for (const entry of this.cache.values()) {
      entry?.material.dispose()
    }
    for (const holds of this.holds.values()) {
      holds.released = true
      holds.map?.dispose()
    }
    this.cache.clear()
    this.holds.clear()
    this.users.clear()
  }
}
