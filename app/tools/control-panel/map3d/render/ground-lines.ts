import type { TerrainOverlay } from './terrain-renderer'

/** Metres between two height lines. Every fifth is thicker. */
const CONTOUR = 5

export const LINES_DECLARATIONS = /* glsl */ `
uniform float linesGrid;
uniform float linesContours;
uniform float linesSize;

float groundLine(float value, float width) {
  float d = abs(fract(value - 0.5) - 0.5) / max(fwidth(value), 1e-6);
  return 1.0 - smoothstep(width - 0.5, width + 0.5, d);
}

// None at the sea's height: the water shows that already, and beaches are so level there that it would zigzag.
float heightLine(float value, float width) {
  return groundLine(value, width) * step(0.5, abs(value));
}`

/** Goes into the shader's main, once the color of the ground is known. */
export const LINES_FRAGMENT = /* glsl */ `
    if (linesContours > 0.0) {
      // A bit above the height itself: level ground right at it would be all line.
      float at = vTerrainHeight - 0.013;
      float line = max(heightLine(at / linesContours, 0.6) * 0.5, heightLine(at / (linesContours * 5.0), 1.0) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), line);
    }
    if (linesGrid > 0.0) {
      vec2 cell = (vTerrainXZ + vec2(linesSize, -linesSize) * 0.5) / linesGrid;
      float line = max(groundLine(cell.x, 0.7), groundLine(cell.y, 0.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), line * 0.6);
      totalEmissiveRadiance += line * 0.08;
    }`

/** Draws the squares of the map and height lines on the ground. */
export class GroundLines implements TerrainOverlay {
  readonly uniforms = {
    linesGrid: { value: 0 },
    linesContours: { value: 0 },
    linesSize: { value: 1 },
  }

  readonly declarations = LINES_DECLARATIONS
  readonly fragment = `
  {${LINES_FRAGMENT}
  }
#include <emissivemap_fragment>`

  /** `square` is how large the map's squares are in metres, 0 for none. */
  draw(size: number, square: number, hasContours: boolean) {
    this.uniforms.linesSize.value = size
    this.uniforms.linesGrid.value = square
    this.uniforms.linesContours.value = hasContours ? CONTOUR : 0
  }
}
