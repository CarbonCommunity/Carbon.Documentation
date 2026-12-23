import * as THREE from 'three'
import { CLOUD_SHADOW_PARS, CLOUD_SHADOW_UNIFORMS } from './clouds'
import { VOLUME_PARS, VOLUME_UNIFORMS, volumeLight } from './environment-volumes'
import { LAMP_LIGHT, LAMP_PARS, LAMP_UNIFORMS } from './local-lights'

/**
 * Scene-wide fog that every three.js material (and every ShaderMaterial that pulls in the fog
 * chunks) uses: exponential distance fog, plus exponential height fog that pools in valleys and
 * thins with altitude, plus sun in-scattering so haze glows warm towards the sun.
 *
 * three.js only uploads the uniforms a material carries, so the extra ones are added to every
 * ShaderLib entry (and UniformsLib.fog, which custom ShaderMaterials clone). Their values are plain
 * {x, y, z, w} objects: UniformsUtils.clone() copies three.js vectors but keeps plain objects by
 * reference, so every material shares one value and it is updated once per frame.
 *
 * All extra uniforms default to "no effect" when zero, so a material that somehow misses them still
 * gets plain distance fog.
 */
export const FOG_VALUES = {
  /** x: height fog base (world y), y: falloff per metre, z: density at the base, w: 1 - max opacity. */
  height: { x: 0, y: 0.01, z: 0, w: 0 },
  /** xyz: towards the sun (three.js world space), w: in-scattering strength. */
  sun: { x: 0, y: 1, z: 0, w: 0 },
  /** Colour of the haze lit by the sun. */
  sunColor: { x: 1, y: 1, z: 1 },
}

const EXTRA_UNIFORMS = {
  fogHeightParams: { value: FOG_VALUES.height },
  fogSunParams: { value: FOG_VALUES.sun },
  fogSunColor: { value: FOG_VALUES.sunColor },
}

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogView;
#endif
`

const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogView = mvPosition.xyz;
#endif
`

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogView;
	uniform vec4 fogHeightParams;
	uniform vec4 fogSunParams;
	uniform vec3 fogSunColor;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif
`

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	{
		// Camera → fragment in world space (the view matrix's rotation is orthonormal).
		vec3 fogRay = transpose( mat3( viewMatrix ) ) * vFogView;
		float fogDist = length( fogRay );
		vec3 fogDir = fogRay / max( fogDist, 1e-4 );
		#ifdef FOG_EXP2
			float fogOptical = fogDensity * fogDist;
		#else
			float fogOptical = smoothstep( fogNear, fogFar, vFogDepth ) * 4.0;
		#endif
		// Exponential height fog, integrated analytically along the ray.
		float fogFall = max( fogHeightParams.y, 1e-5 );
		float fogCamH = max( cameraPosition.y - fogHeightParams.x, -300.0 );
		float fogK = clamp( fogFall * fogRay.y, -60.0, 60.0 );
		float fogSlope = abs( fogK ) > 1e-4 ? ( 1.0 - exp( - fogK ) ) / fogK : 1.0;
		fogOptical += fogHeightParams.z * exp( - fogFall * fogCamH ) * fogDist * fogSlope;
		float fogFactor = min( 1.0 - exp( - fogOptical ), 1.0 - fogHeightParams.w );
		// Haze towards the sun picks up its colour.
		float fogSunAmount = pow( max( dot( fogDir, fogSunParams.xyz ), 0.0 ), 6.0 ) * fogSunParams.w;
		vec3 fogTint = mix( fogColor, fogSunColor, clamp( fogSunAmount, 0.0, 1.0 ) );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
	}
#endif
`

let installed = false

/** Swaps three.js's fog chunks for the atmosphere's; safe to call more than once. */
export function installAtmosphere() {
  if (installed) {
    return
  }
  installed = true
  const chunks = THREE.ShaderChunk as Record<string, string>
  chunks.fog_pars_vertex = FOG_PARS_VERTEX
  chunks.fog_vertex = FOG_VERTEX
  chunks.fog_pars_fragment = FOG_PARS_FRAGMENT
  chunks.fog_fragment = FOG_FRAGMENT
  // Shadows fade out towards the edge of the box they are drawn in, instead of ending in a line.
  chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replace(
    'if ( frustumTest ) {',
    `if ( frustumTest ) {
				vec2 fromMiddle = abs( shadowCoord.xy - 0.5 ) * 2.0;
				shadowIntensity *= 1.0 - smoothstep( 0.82, 1.0, max( fromMiddle.x, fromMiddle.y ) );`
  )
  // The sky's light in caves, tunnels and rooms. Only lit materials have these chunks.
  chunks.lights_pars_begin += VOLUME_PARS + LAMP_PARS + CLOUD_SHADOW_PARS
  chunks.lights_fragment_end += volumeLight(LAMP_LIGHT)
  Object.assign(THREE.UniformsLib.fog, EXTRA_UNIFORMS)
  for (const shader of Object.values(THREE.ShaderLib) as { uniforms: Record<string, THREE.IUniform> }[]) {
    if (shader.uniforms && 'fogColor' in shader.uniforms) {
      Object.assign(shader.uniforms, EXTRA_UNIFORMS, VOLUME_UNIFORMS, LAMP_UNIFORMS, CLOUD_SHADOW_UNIFORMS)
    }
  }
}

installAtmosphere()
