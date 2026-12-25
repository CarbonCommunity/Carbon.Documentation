import type * as THREE from 'three'

/** How many pictures are next to each other, and how many kinds of things there can be. */
export const ACROSS = 16
export const KINDS = 48
/** Pictures are taken from this many heights, so far apart, beginning at the first (radians). */
export const HEIGHTS = 3
export const LOWEST = 0.14
export const APART = 0.52
/** Icebergs come after the rocks of all biomes. */
export const ICE_KIND = 6

/** Pictures of the things that stand around in large numbers, and which of them there are for each biome. */
export interface Cards {
  uniforms: Record<string, THREE.IUniform>
}

/** Goes into a shader that draws cards: which picture, and where on it. */
export const CARDS = /* glsl */ `
uniform vec4 looks[${KINDS}]; uniform vec2 lists[12];
varying vec2 low; varying vec2 high; varying float between;
vec2 pictureAt(float which, float row, vec2 at) { return (vec2(mod(which, ${ACROSS}.0), floor(which / ${ACROSS}.0) * ${HEIGHTS}.0 + row) + at) / vec2(${ACROSS}.0, ${Math.ceil(KINDS / ACROSS) * HEIGHTS}.0); }
void pick(float which, float up, vec2 at) {
  float row = clamp((up - ${LOWEST}) / ${APART}, 0.0, ${HEIGHTS - 1}.0);
  low = pictureAt(which, floor(row), at);
  high = pictureAt(which, min(floor(row) + 1.0, ${HEIGHTS - 1}.0), at);
  between = smoothstep(0.3, 0.7, fract(row));
}`
