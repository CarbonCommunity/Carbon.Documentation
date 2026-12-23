import * as THREE from 'three'
import type { TerrainOverlay } from '../../control-panel/map3d/render/terrain-renderer'
import type { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import { BIOMES, GROUNDS, rgbOf } from '../model/layers'
import type { Brush } from '../terrain/brush'

export type GroundView = 'none' | 'topology' | 'biome' | 'ground'

const MODES: Record<GroundView, number> = { none: 0, topology: 1, biome: 2, ground: 3 }
const colorsOf = (list: { color: string }[]) => list.map((x) => new THREE.Color(...rgbOf(x.color)).convertSRGBToLinear())

/** What the editor draws on the ground: the brush, the layer being painted, a grid and height lines. */
export class GroundOverlay implements TerrainOverlay {
  readonly uniforms = {
    editorMode: { value: 0 },
    editorStrength: { value: 0.55 },
    editorBits: { value: new THREE.Vector4() },
    editorTint: { value: new THREE.Color() },
    editorTopology: { value: null as THREE.Texture | null },
    editorBiomeColors: { value: colorsOf(BIOMES) },
    editorGroundColors: { value: colorsOf(GROUNDS) },
    editorBrush: { value: new THREE.Vector4(0, 0, 0, 0) },
    editorBrushTint: { value: new THREE.Color(1, 1, 1) },
    editorBrushShape: { value: 0 },
    editorGrid: { value: 0 },
    editorContours: { value: 0 },
    editorSize: { value: 1 },
  }

  readonly declarations = /* glsl */ `
uniform int editorMode;
uniform float editorStrength;
uniform vec4 editorBits;
uniform vec3 editorTint;
uniform sampler2D editorTopology;
uniform vec3 editorBiomeColors[5];
uniform vec3 editorGroundColors[8];
uniform vec4 editorBrush; // x, z, radius, hardness
uniform vec3 editorBrushTint;
uniform int editorBrushShape;
uniform float editorGrid;
uniform float editorContours;
uniform float editorSize;

float editorLine(float value, float width) {
  float d = abs(fract(value - 0.5) - 0.5) / max(fwidth(value), 1e-6);
  return 1.0 - smoothstep(width - 0.5, width + 0.5, d);
}`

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
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, tint, amount * editorStrength);
    totalEmissiveRadiance += tint * amount * editorStrength * 0.18;
    if (editorContours > 0.0) {
      float line = max(editorLine(vTerrainHeight / editorContours, 0.6) * 0.5, editorLine(vTerrainHeight / (editorContours * 5.0), 1.0) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), line);
    }
    if (editorGrid > 0.0) {
      vec2 cell = (vTerrainXZ + vec2(editorSize, -editorSize) * 0.5) / editorGrid;
      float line = max(editorLine(cell.x, 0.7), editorLine(cell.y, 0.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), line * 0.6);
      totalEmissiveRadiance += line * 0.08;
    }
    if (editorBrush.z > 0.0) {
      vec2 d = vTerrainXZ - editorBrush.xy;
      float distance = editorBrushShape == 1 ? max(abs(d.x), abs(d.y)) : length(d);
      float width = max(fwidth(distance), 1e-5);
      float ring = 1.0 - smoothstep(1.0, 2.2, abs(distance - editorBrush.z) / width);
      float inner = (1.0 - smoothstep(0.5, 1.5, abs(distance - editorBrush.z * editorBrush.w) / width)) * 0.45;
      float fill = distance < editorBrush.z ? 0.07 : 0.0;
      totalEmissiveRadiance += editorBrushTint * max(max(ring, inner), fill) * 0.9;
    }
  }
#include <emissivemap_fragment>`

  setField(field: TerrainField) {
    this.uniforms.editorTopology.value = field.topologyTexture
    this.uniforms.editorSize.value = field.size[0]
  }

  show(view: GroundView, strength: number, bits = 0, color = '#ffffff') {
    const u = this.uniforms
    u.editorMode.value = MODES[view]
    u.editorStrength.value = strength
    u.editorBits.value.set(bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255)
    u.editorTint.value.setRGB(...rgbOf(color)).convertSRGBToLinear()
  }

  brush(at: [x: number, z: number] | null, brush: Brush, color = '#ffffff') {
    const u = this.uniforms
    if (!at) return void (u.editorBrush.value.z = 0)
    u.editorBrush.value.set(at[0], at[1], brush.radius, brush.hardness)
    u.editorBrushShape.value = brush.isSquare ? 1 : 0
    u.editorBrushTint.value.setRGB(...rgbOf(color)).convertSRGBToLinear()
  }
}
