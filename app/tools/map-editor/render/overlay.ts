import * as THREE from 'three'
import { GroundLines, LINES_DECLARATIONS, LINES_FRAGMENT } from '../../control-panel/map3d/render/ground-lines'
import type { TerrainOverlay } from '../../control-panel/map3d/render/terrain-renderer'
import type { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import { BIOMES, GROUNDS, rgbOf } from '../model/layers'
import type { SpawnRule } from '../../rust-files/spawn-rules'
import { type Brush, FADE_HEIGHT, FADE_SLOPE, type Limits } from '../terrain/brush'

export type GroundView = 'none' | 'topology' | 'biome' | 'ground' | 'spawns' | 'holes'

const MODES: Record<GroundView, number> = { none: 0, topology: 1, biome: 2, ground: 3, spawns: 4, holes: 5 }
const colorsOf = (list: { color: string }[]) => list.map((x) => new THREE.Color(...rgbOf(x.color)).convertSRGBToLinear())

/** The most rules that count at once. */
const RULES = 32

/** What the editor draws on the ground: the brush, the layer being painted, a grid and height lines. */
export class GroundOverlay implements TerrainOverlay {
  readonly lines = new GroundLines()
  readonly uniforms = {
    ...this.lines.uniforms,
    editorMode: { value: 0 },
    editorStrength: { value: 0.55 },
    editorBits: { value: new THREE.Vector4() },
    editorTint: { value: new THREE.Color() },
    editorTopology: { value: null as THREE.Texture | null },
    editorBiomeColors: { value: colorsOf(BIOMES) },
    editorGroundColors: { value: colorsOf(GROUNDS) },
    editorSpawns: { value: new Uint32Array(RULES * 4) },
    editorSpawnCount: { value: 0 },
    editorBrush: { value: new THREE.Vector4(0, 0, 0, 0) },
    editorBrushTint: { value: new THREE.Color(1, 1, 1) },
    editorBrushShape: { value: 0 },
    editorBrushTurn: { value: new THREE.Vector2(1, 0) },
    editorBrushFill: { value: 0 },
    editorLimits: { value: new THREE.Vector4() },
    editorFade: { value: new THREE.Vector2() },
  }

  readonly declarations = /* glsl */ `
uniform int editorMode;
uniform float editorStrength;
uniform vec4 editorBits;
uniform vec3 editorTint;
uniform sampler2D editorTopology;
uniform vec3 editorBiomeColors[5];
uniform vec3 editorGroundColors[8];
uniform uvec4 editorSpawns[${RULES}]; // topologies: any, all, not. Then ground, biome, cutoff and how many in a byte each
uniform int editorSpawnCount;
uniform vec4 editorBrush; // x, z, radius, hardness
uniform vec3 editorBrushTint;
uniform int editorBrushShape;
uniform vec2 editorBrushTurn;
uniform float editorBrushFill;
uniform vec4 editorLimits; // lowest, highest, least and most steep
uniform vec2 editorFade; // metres, degrees. None without limits
float editorBand(float value, float low, float high, float fade) {
  float t = clamp(1.0 - max(low - value, value - high) / max(fade, 1e-3), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
${LINES_DECLARATIONS}`

  readonly fragment = /* glsl */ `
  {
    vec2 uv = terrainUvF(vTerrainXZ);
    vec3 tint = vec3(0.0);
    float amount = 0.0;
    if (editorMode == 1) {
      ivec4 bits = ivec4(texture2D(editorTopology, uv) * 255.0 + 0.5) & ivec4(editorBits + 0.5);
      if (bits != ivec4(0)) { tint = editorTint; amount = 1.0; }
    } else if (editorMode == 2) {
      vec4 b = texture2D(tBiome, uv);
      tint = editorBiomeColors[0] * b.r + editorBiomeColors[1] * b.g + editorBiomeColors[2] * b.b + editorBiomeColors[3] * b.a + editorBiomeColors[4] * max(0.0, 1.0 - dot(b, vec4(1.0)));
      amount = 1.0;
    } else if (editorMode == 3) {
      vec4 a = texture2D(tSplat0, uv), b = texture2D(tSplat1, uv);
      tint = editorGroundColors[0] * a.r + editorGroundColors[1] * a.g + editorGroundColors[2] * a.b + editorGroundColors[3] * a.a
        + editorGroundColors[4] * b.r + editorGroundColors[5] * b.g + editorGroundColors[6] * b.b + editorGroundColors[7] * b.a;
      amount = 1.0;
    } else if (editorMode == 4) {
      uvec4 t = uvec4(texture2D(editorTopology, uv) * 255.0 + 0.5);
      uint bits = t.r | (t.g << 8) | (t.b << 16) | (t.a << 24);
      vec4 a = texture2D(tSplat0, uv), b = texture2D(tSplat1, uv), climate = texture2D(tBiome, uv);
      float jungle = 1.0 - dot(climate, vec4(1.0));
      float most = max(max(max(climate.r, climate.g), max(climate.b, climate.a)), jungle);
      uint biome = climate.r == most ? 1u : climate.g == most ? 2u : climate.b == most ? 4u : climate.a == most ? 8u : 16u;
      for (int i = 0; i < editorSpawnCount; i++) {
        uvec4 rule = editorSpawns[i];
        if ((rule.x != 0xffffffffu && (bits & rule.x) == 0u) || (bits & rule.y) != rule.y || (bits & rule.z) != 0u || ((rule.w >> 8) & biome) == 0u) continue;
        vec4 one = vec4(uvec4(rule.w, rule.w >> 1, rule.w >> 2, rule.w >> 3) & 1u);
        vec4 two = vec4(uvec4(rule.w >> 4, rule.w >> 5, rule.w >> 6, rule.w >> 7) & 1u);
        float fits = (rule.w & 255u) == 255u ? 1.0 : min(1.0, dot(a, one) + dot(b, two));
        if (fits >= float((rule.w >> 16) & 255u) / 255.0) amount = max(amount, fits * float(rule.w >> 24) / 255.0);
      }
      tint = editorTint;
    }
#ifdef USE_HOLES
    else if (editorMode == 5 && texture2D(tAlpha, uv).r < 0.5) {
      diffuseColor.rgb = editorTint;
      totalEmissiveRadiance += editorTint * 0.35;
    }
#endif
    diffuseColor.rgb = mix(diffuseColor.rgb, tint, amount * editorStrength);
    totalEmissiveRadiance += tint * amount * editorStrength * 0.18;${LINES_FRAGMENT}
    if (editorFade.x > 0.0) {
      // Where the brush can't work is dark, with stripes, so it isn't taken for a shadow.
      float steep = degrees(acos(clamp(normalize(texture2D(tTerrainNormal, terrainNormalUv).xyz * 2.0 - 1.0).y, 0.0, 1.0)));
      float open = editorBand(vTerrainHeight, editorLimits.x, editorLimits.y, editorFade.x) * editorBand(steep, editorLimits.z, editorLimits.w, editorFade.y);
      float stripe = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 11.0) - 0.5) < 0.17 ? 0.72 : 0.5;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))) * 0.35, (1.0 - open) * stripe);
    }
    if (editorBrush.z > 0.0) {
      vec2 d = vTerrainXZ - editorBrush.xy;
      d = vec2(d.x * editorBrushTurn.x + d.y * editorBrushTurn.y, d.y * editorBrushTurn.x - d.x * editorBrushTurn.y);
      float distance = editorBrushShape == 1 ? max(abs(d.x), abs(d.y)) : length(d);
      float width = max(fwidth(distance), 1e-5);
      float ring = 1.0 - smoothstep(1.0, 2.2, abs(distance - editorBrush.z) / width);
      float inner = (1.0 - smoothstep(0.5, 1.5, abs(distance - editorBrush.z * editorBrush.w) / width)) * 0.45;
      // Dark next to the ring, so it shows on snow and sand too.
      float shade = 1.0 - smoothstep(2.2, 4.5, abs(distance - editorBrush.z) / width);
      float part = distance / editorBrush.z;
      float fill = part < 1.0 ? editorBrushFill * (1.0 - smoothstep(editorBrush.w, 1.0, part) * 0.7) : 0.0;
      diffuseColor.rgb *= 1.0 - max(shade * 0.75, max(ring, inner));
      totalEmissiveRadiance += editorBrushTint * max(max(ring, inner), fill) * 0.9;
    }
  }
#include <emissivemap_fragment>`

  /** Holes get stripes while they are painted. What is below shows between them. */
  readonly coversHoles = 'editorMode == 5 && fract((gl_FragCoord.x + gl_FragCoord.y) / 12.0) < editorStrength * 0.6'

  setField(field: TerrainField) {
    this.uniforms.editorTopology.value = field.topologyTexture
  }

  /** Where these come up by themselves: the stronger, the more of them and the better a place suits them. */
  showSpawns(rules: SpawnRule[], strength: number, color: string) {
    const list = this.uniforms.editorSpawns.value
    const most = Math.max(...rules.map((x) => x.density))
    rules.slice(0, RULES).forEach(({ filter: { any, all, not, splat, biome }, cutoff, density }, i) => list.set([any, all, not, (splat & 255) | ((biome & 255) << 8) | (Math.round(cutoff * 255) << 16) | (Math.round(Math.max(0.12, Math.sqrt(density / most)) * 255) << 24)], i * 4))
    this.uniforms.editorSpawnCount.value = Math.min(RULES, rules.length)
    this.show('spawns', strength, 0, color)
  }

  show(view: GroundView, strength: number, bits = 0, color = '#ffffff') {
    const u = this.uniforms
    u.editorMode.value = MODES[view]
    u.editorStrength.value = strength
    u.editorBits.value.set(bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255)
    u.editorTint.value.setRGB(...rgbOf(color)).convertSRGBToLinear()
  }

  /** Darkens where the brush leaves the ground alone. */
  showLimits(limits: Limits | null) {
    const u = this.uniforms
    if (!limits) return void u.editorFade.value.set(0, 0)
    u.editorLimits.value.set(limits.minHeight, limits.maxHeight, limits.minSlope <= 0 ? -1 : limits.minSlope, limits.maxSlope >= 90 ? 91 : limits.maxSlope)
    u.editorFade.value.set(Math.max(0.05, limits.fade * FADE_HEIGHT), Math.max(0.3, limits.fade * FADE_SLOPE))
  }

  /** `turn` in degrees. The ring fills up while the brush works. */
  brush(at: [x: number, z: number] | null, brush?: Pick<Brush, 'radius' | 'hardness' | 'isSquare'>, color = '#ffffff', turn = 0, isWorking = false) {
    const u = this.uniforms
    if (!at || !brush) return void (u.editorBrush.value.z = 0)
    u.editorBrush.value.set(at[0], at[1], brush.radius, brush.hardness)
    u.editorBrushShape.value = brush.isSquare ? 1 : 0
    u.editorBrushTurn.value.set(Math.cos(turn * THREE.MathUtils.DEG2RAD), Math.sin(turn * THREE.MathUtils.DEG2RAD))
    u.editorBrushFill.value = isWorking ? 0.13 : 0.06
    u.editorBrushTint.value.setRGB(...rgbOf(color)).convertSRGBToLinear()
  }
}
