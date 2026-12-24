import * as THREE from 'three'
import { MovingShadows } from './moving-shadows'

/**
 * Shadows in two sizes side by side in one texture: on the left the surroundings of the viewer, on the right
 * SHADOW_RATIO times as much around the same middle. As both look the same way, a place in one is a matter of
 * scale away from the place in the other, so materials need neither a second texture nor another matrix.
 */
export const SHADOW_RATIO = 4

/** Takes a place in the wide one to where it is in the texture, and its bias. Below BLEND it's all fine shadows. */
const TILES = /* glsl */ `
const float SHADOW_RATIO = ${SHADOW_RATIO.toFixed(1)};
/** How far from the middle a place is, 1 at the edge of the fine shadows. */
float shadowFar(vec2 at) {
  vec2 d = abs(at - 0.5) * 2.0 * SHADOW_RATIO;
  return max(d.x, d.y);
}
vec2 fineShadow(vec2 at) {
  return vec2(((at.x - 0.5) * SHADOW_RATIO + 0.5) * 0.5, (at.y - 0.5) * SHADOW_RATIO + 0.5);
}
vec2 wideShadow(vec2 at) {
  return vec2(at.x * 0.5 + 0.5, at.y);
}
`

/** For shaders that read the shadows by themselves: `sunlight(map, place)`. */
export const SHADOW_TILES_GLSL = /* glsl */ `${TILES}
float sunlight(sampler2DShadow map, vec3 at) {
  if (at.z < 0.0 || at.z > 1.0) return 1.0;
  return texture(map, vec3(shadowFar(at.xy) < 0.98 ? fineShadow(at.xy) : wideShadow(at.xy), at.z));
}
`

const SIGNATURE = 'float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {'

/** Other pictures on the site have shadows of one size, and three.js has one source for all shaders: the texture's shape tells them apart. */
function patchShaders() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  if (chunk.includes('SHADOW_RATIO')) return
  const at = chunk.indexOf(SIGNATURE)
  if (at < 0) throw new Error('three.js reads shadows in another way now')
  const tiled = /* glsl */ `${TILES}
    float shadowTile( sampler2DShadow shadowMap, vec2 center, vec2 texel, float edge, float z, float phi ) {
      float sum = 0.0;
      for ( int i = 0; i < 5; i ++ ) {
        vec2 at = center + vogelDiskSample( i, 5, phi ) * texel;
        // Not into the one next to it.
        at.x = edge > 0.0 ? max( at.x, 0.5 + texel.x ) : min( at.x, 0.5 - texel.x );
        sum += texture( shadowMap, vec3( at, z ) );
      }
      return sum * 0.2;
    }
    float tiledShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      vec3 at = shadowCoord.xyz / shadowCoord.w;
      if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z < 0.0 || at.z > 1.0 ) return 1.0;
      vec2 texel = shadowRadius / vec2( shadowMapSize.x * 2.0, shadowMapSize.y );
      float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
      float wide = smoothstep( 0.86, 0.97, shadowFar( at.xy ) );
      float shadow = 0.0;
      if ( wide < 1.0 ) shadow += ( 1.0 - wide ) * shadowTile( shadowMap, fineShadow( at.xy ), texel, 0.0, at.z + shadowBias, phi );
      // A pixel of the wide one is larger, and so is how much of a slope is in it.
      if ( wide > 0.0 ) shadow += wide * shadowTile( shadowMap, wideShadow( at.xy ), texel, 1.0, at.z + shadowBias * SHADOW_RATIO, phi );
      return mix( 1.0, shadow, shadowIntensity );
    }
    `
  THREE.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, at)}${tiled}${SIGNATURE}
      if ( shadowIntensity <= 0.0 ) return 1.0;
      ivec2 size = textureSize( shadowMap, 0 );
      if ( size.x == size.y * 2 ) return tiledShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
${chunk.slice(at + SIGNATURE.length)}`
}

/** Has the renderer draw both sizes whenever the light's shadows are drawn. The camera is set up for the wide one. Gives what puts the shadows of moving things on top. */
export function useShadowTiles(renderer: THREE.WebGLRenderer, light: THREE.DirectionalLight) {
  patchShaders()
  const { shadow } = light
  const inner = shadow as unknown as { _frameExtents: THREE.Vector2; _viewports: THREE.Vector4[] }
  inner._frameExtents.set(2, 1)
  const [viewport] = inner._viewports
  const map = renderer.shadowMap as THREE.WebGLShadowMap & { render: (lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) => void }
  const render = map.render.bind(map)
  const { camera } = shadow
  // The renderer only says so while it draws them the first time, which is after the camera is set up here.
  ;(camera as unknown as { _reversedDepth: boolean })._reversedDepth = renderer.capabilities.reversedDepthBuffer
  // One of its own: three.js only tells a shader about a camera's size when it's another camera than before.
  const fine = camera.clone()
  ;(fine as unknown as { _reversedDepth: boolean })._reversedDepth = renderer.capabilities.reversedDepthBuffer
  const moving = new MovingShadows(renderer)

  const drawMoving = (lights: THREE.Light[], view: THREE.Camera) => {
    const { clear } = renderer
    const { updateMatrices } = shadow
    renderer.clear = () => {}
    // Both cameras are still where the world's shadows were drawn from.
    shadow.updateMatrices = () => {}
    try {
      moving.draw(shadow, [fine, camera], (object, tile) => {
        viewport.set(tile, 0, 1, 1)
        shadow.camera = tile ? camera : fine
        shadow.needsUpdate = true
        render(lights, object as THREE.Scene, view)
      })
    } finally {
      renderer.clear = clear
      shadow.updateMatrices = updateMatrices
      shadow.camera = camera
      shadow.needsUpdate = false
    }
  }

  map.render = (lights, scene, view) => {
    if (!map.enabled || !lights.includes(light)) return render(lights, scene, view)
    if (!shadow.needsUpdate) {
      render(lights, scene, view)
      return drawMoving(lights, view)
    }
    moving.hide()
    viewport.set(0, 0, 1, 1)
    fine.right = fine.top = camera.right / SHADOW_RATIO
    fine.left = fine.bottom = -fine.right
    fine.updateProjectionMatrix()
    shadow.camera = fine
    try {
      render(lights, scene, view)
    } finally {
      shadow.camera = camera
    }
    // The wide one last, as its matrix is the one materials get. It would wipe what was just drawn.
    const { clear } = renderer
    renderer.clear = () => {}
    viewport.set(1, 0, 1, 1)
    shadow.needsUpdate = true
    try {
      render(lights, scene, view)
    } finally {
      renderer.clear = clear
      moving.show()
    }
    drawMoving(lights, view)
  }
  return moving
}
