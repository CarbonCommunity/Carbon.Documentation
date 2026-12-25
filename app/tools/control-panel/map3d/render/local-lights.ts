import * as THREE from 'three'
import type { LightData } from '../../../rust-files/unity/scene-extract'
import { LIGHT_ROWS, LIGHT_START, TABLE_WIDTH as WIDTH, tableData as data, tableTexture as texture } from './environment-volumes'

/**
 * The lamps of the game's prefabs: point and spot lights with their own colour, strength, range and cone.
 *
 * Every lit material finds the lamps that reach its spot in a grid of cells around the camera, kept in the same
 * texture as the environment volumes: the grid's cells, then the lists of lamps they point to, then the lamps.
 */
const CELL = 12
const ACROSS = 40
const UP = 14
const CELLS = ACROSS * ACROSS * UP
/** Where the lists and the lamps start, in texels. */
const LISTS = LIGHT_START + CELLS
const TEXELS = 3
const MOST = 2048
const LAMPS = LIGHT_START + LIGHT_ROWS * WIDTH - MOST * TEXELS
const MOST_LISTED = (LAMPS - LISTS) * 4
/** Lamps fade out towards the edge of the grid (m from the camera). */
const FAR = (ACROSS / 2 - 1) * CELL
const FADE = 50
/** How far the camera moves before they are gathered again (m). */
const SLACK = 6

/**
 * The game's lamps shine by its own units: a surface takes at most this much of a lamp's strength, next to a sun that
 * gives it 2.6. They are set against one of 6.6 here, of which three.js takes 1/pi.
 */
const STRENGTH = 0.55 * (6.6 / 2.6)

/** The grid's corner (Unity space) and whether there is anything in it. */
const GRID = { x: 0, y: 0, z: 0, w: 0 }

export const LAMP_UNIFORMS = { lampGrid: { value: GRID } }

export const LAMP_PARS = /* glsl */ `
uniform vec4 lampGrid;
`

/** Goes inside VOLUME_LIGHT, where `envAt` is the fragment in three.js's world. */
export const LAMP_LIGHT = /* glsl */ `
	#if defined( RE_Direct )
	if ( lampGrid.w > 0.5 ) {
		vec3 lampAt = vec3( envAt.xy, - envAt.z );
		ivec3 lampCell = ivec3( floor( ( lampAt - lampGrid.xyz ) / ${CELL.toFixed(1)} ) );
		if ( all( greaterThanEqual( lampCell, ivec3( 0 ) ) ) && all( lessThan( lampCell, ivec3( ${ACROSS}, ${UP}, ${ACROSS} ) ) ) ) {
			vec4 lampHead = envVolumeTexel( ${LIGHT_START} + ( lampCell.y * ${ACROSS} + lampCell.z ) * ${ACROSS} + lampCell.x );
			int lampFirst = int( lampHead.x );
			int lampLast = lampFirst + int( lampHead.y );
			for ( int i = lampFirst; i < lampLast; i ++ ) {
				int at = ${LAMPS} + int( envVolumeTexel( ${LISTS} + i / 4 )[ i % 4 ] ) * ${TEXELS};
				vec4 lampPlace = envVolumeTexel( at );
				vec3 lampTo = lampPlace.xyz - lampAt;
				float lampPart = dot( lampTo, lampTo ) / ( lampPlace.w * lampPlace.w );
				if ( lampPart >= 1.0 ) continue;
				vec4 lampColor = envVolumeTexel( at + 1 );
				vec4 lampWay = envVolumeTexel( at + 2 );
				vec3 lampDirection = normalize( lampTo );
				float lampShare = 1.0 - lampPart * lampPart;
				lampShare *= lampShare / ( 1.0 + 25.0 * lampPart );
				if ( lampColor.w > -1.5 ) {
					float lampCone = dot( - lampDirection, lampWay.xyz );
					if ( lampCone <= lampColor.w ) continue;
					if ( lampWay.w < 0.0 ) {
						// The cookie is a flat picture in front of it, so it goes by the angle's tangent.
						float lampOff = ( 1.0 / ( lampCone * lampCone ) - 1.0 ) / ( 1.0 / ( lampColor.w * lampColor.w ) - 1.0 );
						lampShare *= max( 1.0 - lampOff, 0.0 ) / ( 1.0 - lampWay.w * lampOff );
					} else {
						lampShare *= smoothstep( lampColor.w, lampWay.w, lampCone );
					}
				}
				lampShare *= 1.0 - smoothstep( ${(FAR - FADE).toFixed(1)}, ${FAR.toFixed(1)}, distance( lampPlace.xz, vec2( cameraPosition.x, - cameraPosition.z ) ) );
				IncidentLight lampLight;
				lampLight.direction = normalize( mat3( viewMatrix ) * vec3( lampDirection.xy, - lampDirection.z ) );
				if ( dot( geometryNormal, lampLight.direction ) <= 0.0 ) continue;
				lampLight.color = lampColor.rgb * lampShare;
				lampLight.visible = true;
				RE_Direct( lampLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
			}
		}
	}
	#endif
`

interface Lamp {
  data: LightData
  x: number
  y: number
  z: number
  /** Where a spot shines. */
  way: THREE.Vector3
  owner?: object
}

const matrix = new THREE.Matrix4()
const local = new THREE.Matrix4()

/** A curve's value at a time, going straight from point to point. */
function valueAt(curve: [number, number][], time: number) {
  let before = curve[0]
  for (const point of curve) {
    if (point[0] >= time) {
      const span = point[0] - before[0]
      return span > 0 ? before[1] + ((point[1] - before[1]) * (time - before[0])) / span : point[1]
    }
    before = point
  }
  return before[1]
}

export class LocalLights {
  private lamps: Lamp[] = []
  private readonly at = new THREE.Vector3(Infinity, 0, 0)
  private isDirty = true
  private hour = 12

  get count() {
    return this.lamps.length
  }

  /** The owner is what to remove it by. */
  add(light: LightData, placement: ArrayLike<number>, owner?: object) {
    matrix.fromArray(placement as number[]).multiply(local.fromArray(light.matrix))
    const e = matrix.elements
    this.lamps.push({ data: light, x: e[12], y: e[13], z: e[14], way: new THREE.Vector3(e[8], e[9], e[10]).normalize(), owner })
    this.isDirty = true
  }

  removeOf(owners: Set<object>) {
    const kept = this.lamps.filter((x) => !x.owner || !owners.has(x.owner))
    this.isDirty ||= kept.length < this.lamps.length
    this.lamps = kept
  }

  clear() {
    this.lamps = []
    this.isDirty = true
    GRID.w = 0
  }

  /** Many lamps are only on at night, and come on slowly. */
  setHour(hour: number) {
    if (Math.abs(hour - this.hour) > 0.02) {
      this.hour = hour
      this.isDirty = true
    }
  }

  /** Call every frame with the camera (Unity space). */
  update(camera: THREE.Vector3) {
    if (!this.isDirty && this.at.distanceTo(camera) < SLACK) {
      return
    }
    this.isDirty = false
    this.at.copy(camera)
    const near: { lamp: Lamp; power: number; distance: number }[] = []
    for (const lamp of this.lamps) {
      const { data: light } = lamp
      const distance = Math.hypot(lamp.x - camera.x, lamp.z - camera.z)
      if (distance > FAR + SLACK || Math.abs(lamp.y - camera.y) > (UP / 2) * CELL + light.range) {
        continue
      }
      const power = STRENGTH * (light.hours ? Math.max(0, valueAt(light.hours, this.hour)) : 1)
      if (power > 1e-3) {
        near.push({ lamp, power, distance: Math.hypot(distance, lamp.y - camera.y) })
      }
    }
    near.sort((a, b) => a.distance - b.distance)
    near.length = Math.min(near.length, MOST)

    const cornerOf = (value: number, cells: number) => (Math.floor(value / CELL) - cells / 2) * CELL
    GRID.x = cornerOf(camera.x, ACROSS)
    GRID.y = cornerOf(camera.y, UP)
    GRID.z = cornerOf(camera.z, ACROSS)
    GRID.w = near.length > 0 ? 1 : 0
    const lists: (number[] | undefined)[] = new Array(CELLS)
    const first = (value: number, corner: number) => Math.max(0, Math.floor((value - corner) / CELL))
    const last = (value: number, corner: number, cells: number) => Math.min(cells - 1, Math.floor((value - corner) / CELL))
    near.forEach(({ lamp, power }, index) => {
      const { x, y, z, way, data: light } = lamp
      const { range, color, cone, falloff } = light
      data.set([x, y, z, range, color[0] * power, color[1] * power, color[2] * power, cone ? cone[1] : -2, way.x, way.y, way.z, falloff ? -falloff : cone ? cone[0] : 1], (LAMPS + index * TEXELS) * 4)
      for (let cy = first(y - range, GRID.y); cy <= last(y + range, GRID.y, UP); cy++) {
        for (let cz = first(z - range, GRID.z); cz <= last(z + range, GRID.z, ACROSS); cz++) {
          for (let cx = first(x - range, GRID.x); cx <= last(x + range, GRID.x, ACROSS); cx++) {
            // Corners of its box are often out of reach.
            const dx = Math.max(GRID.x + cx * CELL - x, 0, x - GRID.x - (cx + 1) * CELL)
            const dy = Math.max(GRID.y + cy * CELL - y, 0, y - GRID.y - (cy + 1) * CELL)
            const dz = Math.max(GRID.z + cz * CELL - z, 0, z - GRID.z - (cz + 1) * CELL)
            if (dx * dx + dy * dy + dz * dz < range * range) {
              ;(lists[(cy * ACROSS + cz) * ACROSS + cx] ??= []).push(index)
            }
          }
        }
      }
    })
    let listed = 0
    for (let cell = 0; cell < CELLS; cell++) {
      const list = lists[cell]
      const o = (LIGHT_START + cell) * 4
      if (!list || listed + list.length > MOST_LISTED) {
        data[o] = data[o + 1] = 0
        continue
      }
      data[o] = listed
      data[o + 1] = list.length
      for (const index of list) {
        data[LISTS * 4 + listed++] = index
      }
    }
    texture.needsUpdate = true
  }
}
