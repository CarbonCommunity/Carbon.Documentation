import * as THREE from 'three'
import type { VolumeData } from '../../../rust-files/unity/scene-extract'

/**
 * Rust's environment volumes: boxes, spheres and capsules in its prefabs that hold back the light of the sky
 * (ambient and reflections) on what is inside them, so caves, tunnels and rooms are dark. Some also keep the sun out.
 *
 * Every lit material looks up which volumes reach its spot of the map in a grid, all of it in one texture:
 * the grid's cells, then the lists of volumes they point to, then the volumes, darkest last.
 */
export const VolumeType = {
  Underground: 1 << 0,
  Building: 1 << 1,
  PlayerConstruction: 1 << 4,
  TrainTunnels: 1 << 5,
  Submarine: 1 << 7,
  BuildingDark: 1 << 8,
  BuildingVeryDark: 1 << 9,
  NoSunlight: 1 << 10,
  /** Fades in from its faces and works on surfaces. The others go by where the camera is. */
  Spatial: 1 << 11,
  /** Not one of the game's: no water in it. The game has scripts of their own for that. */
  Dry: 1 << 30,
} as const

/** What is left of the sky's light in each type. The lowest that fits a volume counts. */
const AMBIENT: [type: number, left: number][] = [
  [VolumeType.Underground, 0.03],
  [VolumeType.Building, 0.5],
  [VolumeType.PlayerConstruction, 1],
  [VolumeType.Submarine, 0.4],
  [VolumeType.BuildingDark, 0.35],
  [VolumeType.BuildingVeryDark, 0.15],
]
/**
 * And of its reflections. In the game a probe around the camera reflects the room it is in, so in the dark there is
 * nothing to reflect but the lamps. Here only the sky is, which must not shine through the walls.
 */
const REFLECTION: [type: number, left: number][] = [
  [VolumeType.Underground, 0.02],
  [VolumeType.TrainTunnels, 0.02],
  [VolumeType.Building, 0.6],
  [VolumeType.Submarine, 0.25],
  [VolumeType.BuildingDark, 0.35],
  [VolumeType.BuildingVeryDark, 0.12],
]
const left = (table: [number, number][], type: number) => table.reduce((least, [bit, value]) => (type & bit ? Math.min(least, value) : least), 1)
export const ambientLeft = (type: number) => left(AMBIENT, type)
const reflectionLeft = (type: number) => left(REFLECTION, type)
export const isSunless = (type: number) => (type & (VolumeType.NoSunlight | VolumeType.TrainTunnels)) !== 0

/** Volumes farther from the camera than this are left out (m), as in the game. */
const REACH = 500
/** How far the camera moves before they are gathered again (m). */
const SLACK = 24
const CELLS = 64
const CELL = 16
const WIDTH = 1024
/** The volumes' rows, and after them those of the lamps (local-lights.ts). */
const ROWS = 24
export const LIGHT_ROWS = 48
const HEIGHT = ROWS + LIGHT_ROWS
/** Where the lists and the volumes start, in texels. */
const LISTS = CELLS * CELLS
const VOLUMES = 8 * WIDTH
const TEXELS = 6
const MOST = Math.floor((WIDTH * ROWS - VOLUMES) / TEXELS)
const MOST_LISTED = (VOLUMES - LISTS) * 4

const data = new Float32Array(WIDTH * HEIGHT * 4)
const texture = new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.FloatType)
texture.name = 'Environment volumes'
// Uniforms are cloned per material: this way all of them keep the one texture.
texture.clone = () => texture
export { data as tableData, texture as tableTexture, WIDTH as TABLE_WIDTH }
export const LIGHT_START = ROWS * WIDTH

/** xy: the grid's corner (Unity x and z), z: whether there is anything in it, w: how low the sun is (0 to 1). */
const GRID = { x: 0, y: 0, z: 0, w: 0 }
/** The walker's flashlight: x how bright, y and z the cosines its beam starts to fade at and ends at. */
export const FLASHLIGHT = { x: 0, y: Math.cos(0.2), z: Math.cos(0.62), w: 0 }

/** With the sun low hardly any of the sky gets into a room. */
export function setLowSun(low: number) {
  GRID.w = low
}

export const VOLUME_UNIFORMS = {
  envVolumes: { value: texture },
  envVolumeGrid: { value: GRID },
  flashlight: { value: FLASHLIGHT },
}

export const VOLUME_PARS = /* glsl */ `
uniform highp sampler2D envVolumes;
uniform vec4 envVolumeGrid;
uniform vec4 flashlight;
vec4 envVolumeTexel( int i ) {
	return texelFetch( envVolumes, ivec2( i % ${WIDTH}, i / ${WIDTH} ), 0 );
}
// What is left at a point (Unity space) of the sky's light, of its reflections and of the sun.
vec3 envVolumeLight( vec3 p ) {
	vec3 light = vec3( 1.0 );
	if ( envVolumeGrid.z < 0.5 ) return light;
	ivec2 cell = ivec2( floor( ( p.xz - envVolumeGrid.xy ) / ${CELL.toFixed(1)} ) );
	if ( cell.x < 0 || cell.y < 0 || cell.x >= ${CELLS} || cell.y >= ${CELLS} ) return light;
	vec4 head = envVolumeTexel( cell.y * ${CELLS} + cell.x );
	if ( head.y < 0.5 || p.y < head.z || p.y > head.w ) return light;
	int first = int( head.x );
	int last = first + int( head.y );
	for ( int i = first; i < last; i ++ ) {
		int at = ${VOLUMES} + int( envVolumeTexel( ${LISTS} + i / 4 )[ i % 4 ] ) * ${TEXELS};
		vec4 q = vec4( p, 1.0 );
		vec3 u = vec3( dot( envVolumeTexel( at ), q ), dot( envVolumeTexel( at + 1 ), q ), dot( envVolumeTexel( at + 2 ), q ) );
		vec4 kind = envVolumeTexel( at + 3 );
		if ( kind.x < 0.5 ) {
			vec3 a = abs( u );
			if ( max( a.x, max( a.y, a.z ) ) > 0.5 ) continue;
		} else {
			vec3 c = u;
			if ( kind.x > 1.5 ) {
				c.y -= clamp( c.y, 0.0, 0.5 );
				u.y *= 0.5;
			}
			if ( dot( c, c ) > 0.25 ) continue;
		}
		// The falloffs are parts of half its size, inwards from each face.
		vec3 up = smoothstep( 0.0, 1.0, ( 0.5 - u ) / ( envVolumeTexel( at + 4 ).xyz * 0.5 + 1e-4 ) );
		vec3 down = smoothstep( 0.0, 1.0, ( 0.5 + u ) / ( envVolumeTexel( at + 5 ).xyz * 0.5 + 1e-4 ) );
		light = mix( light, kind.yzw, up.x * up.y * up.z * down.x * down.y * down.z );
	}
	return light;
}
`

/** Goes where a lit material has added up its light. */
export const volumeLight = (lamps: string) => /* glsl */ `
{
	vec3 envAt = cameraPosition - transpose( mat3( viewMatrix ) ) * vViewPosition;
	vec3 envLight = envVolumeLight( vec3( envAt.xy, - envAt.z ) );
	// The sky comes in through windows and doors, not through the roof: from the side, blue, and little of it.
	float envRoof = 1.0 - envLight.x;
	float envUp = max( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).y, 0.0 );
	vec3 envRoom = mix( vec3( 1.0 ), mix( vec3( 0.8 ), vec3( 0.32, 0.4, 0.54 ), envVolumeGrid.w ), smoothstep( 0.0, 0.5, envRoof ) );
	#if defined( RE_IndirectDiffuse )
		reflectedLight.indirectDiffuse *= envRoom * ( 1.0 - 0.5 * envUp * smoothstep( 0.0, 0.5, envRoof ) );
		reflectedLight.indirectDiffuse *= envLight.x;
	#endif
	#if defined( RE_IndirectSpecular )
		reflectedLight.indirectSpecular *= envLight.y * envRoom;
	#endif
	float envSun = envLight.z * cloudLight( envAt );
	reflectedLight.directDiffuse *= envSun;
	reflectedLight.directSpecular *= envSun;
${lamps}	#if defined( RE_Direct )
		if ( flashlight.x > 0.0 ) {
			float lampDistance = length( vViewPosition );
			IncidentLight lamp;
			lamp.direction = vViewPosition / max( lampDistance, 1e-3 );
			float beam = smoothstep( flashlight.z, flashlight.y, lamp.direction.z );
			lamp.color = vec3( 1.0, 0.95, 0.86 ) * flashlight.x * beam * beam / ( 1.0 + lampDistance * lampDistance * 0.03 ) * smoothstep( 70.0, 30.0, lampDistance );
			lamp.visible = true;
			RE_Direct( lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	#endif
}
`

export interface WorldVolume {
  type: number
  /** World to the unit shape, by rows. */
  rows: Float32Array
  min: THREE.Vector3
  max: THREE.Vector3
  data: VolumeData
  ambient: number
  reflection: number
  isSunless: boolean
  owner?: object
}

const matrix = new THREE.Matrix4()
const local = new THREE.Matrix4()
const corner = new THREE.Vector3()

export function placeVolume(volume: VolumeData, placement: ArrayLike<number>): WorldVolume | null {
  matrix.fromArray(placement as number[]).multiply(local.fromArray(volume.matrix))
  const min = new THREE.Vector3(Infinity, Infinity, Infinity)
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
  const top = volume.shape === 2 ? 1 : 0.5
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? 0.5 : -0.5, i & 2 ? top : -0.5, i & 4 ? 0.5 : -0.5).applyMatrix4(matrix)
    min.min(corner)
    max.max(corner)
  }
  if (Math.abs(matrix.determinant()) < 1e-9) {
    return null
  }
  const e = matrix.invert().elements
  const rows = Float32Array.of(e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14])
  return { type: volume.type, rows, min, max, data: volume, ambient: ambientLeft(volume.type), reflection: reflectionLeft(volume.type), isSunless: isSunless(volume.type) }
}

/** Whether a point (Unity space) is in a volume. */
function isInside(volume: WorldVolume, x: number, y: number, z: number) {
  const { min, max, rows, data } = volume
  if (x < min.x || y < min.y || z < min.z || x > max.x || y > max.y || z > max.z) {
    return false
  }
  const ux = rows[0] * x + rows[1] * y + rows[2] * z + rows[3]
  let uy = rows[4] * x + rows[5] * y + rows[6] * z + rows[7]
  const uz = rows[8] * x + rows[9] * y + rows[10] * z + rows[11]
  if (data.shape === 0) {
    return Math.max(Math.abs(ux), Math.abs(uy), Math.abs(uz)) <= 0.5
  }
  if (data.shape === 2) {
    uy -= Math.min(0.5, Math.max(0, uy))
  }
  return ux * ux + uy * uy + uz * uz <= 0.25
}

export class EnvironmentVolumes {
  private volumes: WorldVolume[] = []
  private near: WorldVolume[] = []
  /** Those around the camera that keep water out. Another list whenever they are gathered again. */
  dry: WorldVolume[] = []
  private readonly at = new THREE.Vector3(Infinity, 0, 0)
  private isDirty = true
  private isOn = true

  /** Without them everything is lit as if it stood outside. */
  setOn(isOn: boolean) {
    this.isDirty ||= isOn !== this.isOn
    this.isOn = isOn
  }

  /** The owner is what to remove it by. */
  add(volume: WorldVolume, owner?: object) {
    volume.owner = owner
    this.volumes.push(volume)
    this.isDirty = true
  }

  removeOf(owners: Set<object>) {
    const kept = this.volumes.filter((x) => !x.owner || !owners.has(x.owner))
    this.isDirty ||= kept.length < this.volumes.length
    this.volumes = kept
  }

  clear() {
    this.volumes = []
    this.near = []
    this.dry = []
    this.isDirty = true
  }

  /** The types of all volumes that hold a point (Unity space). */
  typeAt(x: number, y: number, z: number) {
    let type = 0
    for (const volume of this.near) {
      if (isInside(volume, x, y, z)) {
        type |= volume.type
      }
    }
    return type
  }

  /** Call every frame with the camera (Unity space): puts the volumes around it where the materials find them. */
  update(camera: THREE.Vector3) {
    if (!this.isDirty && this.at.distanceTo(camera) < SLACK) {
      return
    }
    this.isDirty = false
    this.at.copy(camera)
    const reach = REACH - SLACK
    this.near = this.volumes.filter((v) => {
      const dx = Math.max(v.min.x - camera.x, 0, camera.x - v.max.x)
      const dy = Math.max(v.min.y - camera.y, 0, camera.y - v.max.y)
      const dz = Math.max(v.min.z - camera.z, 0, camera.z - v.max.z)
      return dx * dx + dy * dy + dz * dz < reach * reach
    })
    this.dry = this.near.filter((v) => v.type & VolumeType.Dry)
    const distance = (v: WorldVolume) => Math.hypot((v.min.x + v.max.x) / 2 - camera.x, (v.min.y + v.max.y) / 2 - camera.y, (v.min.z + v.max.z) / 2 - camera.z)
    let drawn = this.near.filter((v) => v.type & VolumeType.Spatial)
    if (drawn.length > MOST) {
      drawn = drawn.sort((a, b) => distance(a) - distance(b)).slice(0, MOST)
    }
    // Where they overlap the darkest wins: it comes last.
    drawn.sort((a, b) => Number(a.isSunless) - Number(b.isSunless) || b.ambient * b.reflection - a.ambient * a.reflection)

    GRID.x = (Math.floor(camera.x / CELL) - CELLS / 2) * CELL
    GRID.y = (Math.floor(camera.z / CELL) - CELLS / 2) * CELL
    GRID.z = this.isOn && drawn.length > 0 ? 1 : 0
    const lists: (number[] | undefined)[] = new Array(CELLS * CELLS)
    const cellOf = (value: number, from: number) => Math.min(CELLS - 1, Math.max(0, Math.floor((value - from) / CELL)))
    drawn.forEach((v, index) => {
      const o = (VOLUMES + index * TEXELS) * 4
      data.set(v.rows, o)
      const { falloffPositive: p, falloffNegative: n, shape } = v.data
      data.set([shape, v.ambient, v.reflection, v.isSunless ? 0 : 1, p[0], p[1], p[2], 0, n[0], n[1], n[2], 0], o + 12)
      if (v.max.x < GRID.x || v.max.z < GRID.y || v.min.x > GRID.x + CELLS * CELL || v.min.z > GRID.y + CELLS * CELL) {
        return
      }
      for (let cz = cellOf(v.min.z, GRID.y); cz <= cellOf(v.max.z, GRID.y); cz++) {
        for (let cx = cellOf(v.min.x, GRID.x); cx <= cellOf(v.max.x, GRID.x); cx++) {
          ;(lists[cz * CELLS + cx] ??= []).push(index)
        }
      }
    })
    let listed = 0
    for (let cell = 0; cell < lists.length; cell++) {
      let list = lists[cell] ?? []
      if (listed + list.length > MOST_LISTED) {
        list = []
      }
      let low = Infinity
      let high = -Infinity
      list.forEach((index, i) => {
        data[LISTS * 4 + listed + i] = index
        low = Math.min(low, drawn[index].min.y)
        high = Math.max(high, drawn[index].max.y)
      })
      data.set(list.length > 0 ? [listed, list.length, low, high] : [0, 0, 0, 0], cell * 4)
      listed += list.length
    }
    texture.needsUpdate = true
  }
}
