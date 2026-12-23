import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import { type Mat4, mat4FromTRS, mat4Identity, mat4Multiply } from './unity/scene-extract'
import { quaternionOf } from './unity/clip'
import type { PPtr } from './unity/serialized-file'

/** A number that can be different for every particle and over time: anything between its two ends, each one number or SAMPLES of them. */
export interface Range {
  min: number | Float32Array
  max: number | Float32Array
}

/** The same for a color: red to alpha, SAMPLES times. */
export interface ColorRange {
  min: Float32Array
  max: Float32Array
  /** Any color of `max`, by chance, instead of the one of its time. */
  isRandom: boolean
}

export type Axes = [x: Range, y: Range, z: Range]

export const SAMPLES = 65

export interface EffectShape {
  type: number
  /** Column-major, below the system's own place. */
  matrix: number[]
  radius: number
  /** 0 for only the outside, 1 for all of it. */
  thickness: number
  /** Radians. */
  angle: number
  arc: number
  /** 0 is anywhere, 1 and 2 go round, 3 is evenly spread. */
  arcMode: number
  arcSpeed: Range
  length: number
  donutRadius: number
  mesh: AssetKey | null
  randomDirection: number
  sphericalDirection: number
  randomPosition: number
}

export interface EffectBurst {
  time: number
  count: Range
  /** 0 goes on forever. */
  cycles: number
  interval: number
  probability: number
}

/** What emits when something happens to a particle: 0 when it starts, 1 when it hits something, 2 when it ends. */
export interface SubEmitter {
  system: number
  event: number
  probability: number
  /** Bits of what it takes over: color, size, rotation, lifetime. */
  inherits: number
}

export interface EffectSystem {
  name: string
  /** Column-major 4x4, relative to the root of the effect. */
  matrix: number[]
  /** How much bigger particles get, and the way they go. */
  scale: number
  duration: number
  isLooping: boolean
  isPrewarmed: boolean
  delay: Range
  speed: number
  maxParticles: number
  lifetime: Range
  startSpeed: Range
  startSize: Axes
  hasSize3: boolean
  startRotation: Axes
  hasRotation3: boolean
  /** The part of them that turns the other way. */
  flipRotation: number
  startColor: ColorRange
  gravity: Range
  shape: EffectShape | null
  rate: Range
  bursts: EffectBurst[]
  velocity: { linear: Axes; isWorld: boolean; orbital: Axes; offset: Axes; radial: Range; modifier: Range } | null
  force: { axes: Axes; isWorld: boolean } | null
  limit: { axes: Axes | null; magnitude: Range; dampen: number; drag: Range; isDragBySize: boolean; isDragBySpeed: boolean } | null
  noise: { strength: Axes; frequency: number; scroll: Range; octaves: number; octaveScale: number; octaveMultiplier: number; position: Range } | null
  color: ColorRange | null
  colorBySpeed: { color: ColorRange; range: [number, number] } | null
  size: Axes | null
  sizeBySpeed: { axes: Axes; range: [number, number] } | null
  /** Radians a second. */
  spin: Axes | null
  frames: { columns: number; rows: number; /** One row by chance (-1), or this one, or null for all of them. */ row: number | null; frame: Range; start: Range; cycles: number; fps: number } | null
  collision: { dampen: Range; bounce: Range; lifetimeLoss: Range } | null
  /** How much of the speed of the particle it came from it keeps. */
  inherited: Range
  subs: SubEmitter[]
  /** Something else makes this one emit. */
  isSub: boolean
  /** Null when its particles aren't drawn. */
  look: EffectLook | null
}

export interface EffectLook {
  /** 0 faces the viewer, 1 stretches along its way, 2 lies flat, 3 stands upright, 4 is a mesh. */
  mode: number
  /** 0 is the viewer, 1 the world, 2 the system itself, 3 the viewer's place, 4 its way. */
  alignment: number
  material: AssetKey
  mesh: AssetKey | null
  lengthScale: number
  speedScale: number
  pivot: [number, number, number]
  order: number
  /** Its colors are stored for the screen and have to be turned into light first. */
  isColorConverted: boolean
}

export interface EffectSound {
  /** One of these, by chance. */
  clips: { key: AssetKey; weight: number }[]
  delay: [min: number, max: number]
  volume: number
  volumeVariation: number
  pitch: number
  pitchVariation: number
}

export interface EffectData {
  systems: EffectSystem[]
  sounds: EffectSound[]
}

const CLASS_GAMEOBJECT = 1
const CLASS_TRANSFORM = 4
const CLASS_MONOBEHAVIOUR = 114
const CLASS_PARTICLESYSTEM = 198
const CLASS_PARTICLERENDERER = 199
const RENDER_NOTHING = 5
const MOST_PARTICLES = 2000
const DEGREE = Math.PI / 180

/** Everything below a prefab's root that emits particles or makes a sound by itself. Null when nothing does. */
export async function readEffect(db: AssetSource, file: AssetFile, root: AssetObject): Promise<EffectData | null> {
  const found: { id: bigint; name: string; matrix: Mat4; own: { x: number; y: number; z: number }; data: any; renderer: any }[] = []
  const sounds: EffectSound[] = []

  const keyOf = async (pptr: PPtr | null | undefined) => {
    const resolved = await db.resolve(file, pptr)
    return resolved ? assetKey(resolved.file, resolved.info.pathID) : null
  }

  const visit = async (info: AssetObject, parent: Mat4, isRoot: boolean): Promise<void> => {
    if (info.classID !== CLASS_TRANSFORM) {
      return // UI
    }
    const transform = await file.read(info)
    const owner = transform.m_GameObject && file.getObject(transform.m_GameObject.m_PathID)
    if (!owner || owner.classID !== CLASS_GAMEOBJECT) {
      return
    }
    const object = await file.read(owner)
    // Prefabs are stored turned off.
    if (!isRoot && !object.m_IsActive) {
      return
    }
    const matrix = isRoot ? mat4Identity() : mat4Multiply(parent, mat4FromTRS(transform.m_LocalPosition, transform.m_LocalRotation, transform.m_LocalScale))
    let system: { id: bigint; data: any } | null = null
    let renderer: any = null
    for (const { component } of object.m_Component ?? []) {
      const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      if (part?.classID === CLASS_PARTICLESYSTEM) {
        system = { id: part.pathID, data: await file.read(part) }
      } else if (part?.classID === CLASS_PARTICLERENDERER) {
        renderer = await file.read(part)
      } else if (part?.classID === CLASS_MONOBEHAVIOUR && (await db.scriptName(file, part)).endsWith('SoundPlayer')) {
        const player = await file.read(part)
        // Some effects have theirs turned off, like the end of a metal door's opening.
        const sound = Number(player.m_Enabled) ? await readSound(db, file, player) : null
        if (sound) {
          sounds.push(sound)
        }
      }
    }
    if (system) {
      found.push({ ...system, name: object.m_Name, matrix, own: isRoot ? { x: 1, y: 1, z: 1 } : transform.m_LocalScale, renderer })
    }
    for (const child of transform.m_Children ?? []) {
      const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (next) {
        await visit(next, matrix, false)
      }
    }
  }
  await visit(root, mat4Identity(), true)

  const numbers = new Map(found.map((x, i) => [x.id, i]))
  const systems = await Promise.all(
    found.map(async ({ data, matrix, own, name, renderer }): Promise<EffectSystem> => {
      const { InitialModule: main, ShapeModule: shape, EmissionModule: emission } = data
      const scale = data.scalingMode === 0 ? Math.cbrt(Math.abs(determinant(matrix))) : data.scalingMode === 1 ? Math.cbrt(Math.abs(own.x * own.y * own.z)) : 1
      const on = <T>(module: any, read: (x: any) => T): T | null => (module && Number(module.enabled) ? read(module) : null)
      const { UVModule: uv, SubModule: sub } = data
      const drawn = renderer && Number(renderer.m_Enabled) && number(renderer.m_RenderMode) !== RENDER_NOTHING
      const material = drawn ? await keyOf(renderer.m_Materials?.[0]) : null
      return {
        name,
        matrix: Array.from(matrix),
        scale: scale || 1,
        duration: Math.max(0.05, number(data.lengthInSec)),
        isLooping: !!Number(data.looping),
        isPrewarmed: !!Number(data.prewarm),
        delay: range(data.startDelay),
        speed: number(data.simulationSpeed, 1),
        maxParticles: Math.min(MOST_PARTICLES, number(main.maxNumParticles, 1000)),
        lifetime: range(main.startLifetime),
        startSpeed: range(main.startSpeed),
        startSize: [range(main.startSize), range(main.startSizeY), range(main.startSizeZ)],
        hasSize3: !!Number(main.size3D),
        startRotation: [range(main.startRotationX), range(main.startRotationY), range(main.startRotation)],
        hasRotation3: !!Number(main.rotation3D),
        flipRotation: number(main.randomizeRotationDirection),
        startColor: colors(main.startColor),
        gravity: range(main.gravityModifier),
        shape: await on(shape, async (x) => ({
          type: number(x.type),
          matrix: Array.from(mat4FromTRS(x.m_Position ?? ZERO, turn(x.m_Rotation ?? ZERO), x.m_Scale ?? ONE)),
          radius: number(x.radius?.value ?? x.radius, 1),
          thickness: number(x.radiusThickness, 1),
          angle: number(x.angle) * DEGREE,
          arc: number(x.arc?.value ?? x.arc, 360) * DEGREE,
          arcMode: number(x.arc?.mode),
          arcSpeed: range(x.arc?.speed),
          length: number(x.length),
          donutRadius: number(x.donutRadius),
          mesh: await keyOf(x.m_Mesh),
          randomDirection: number(x.randomDirectionAmount),
          sphericalDirection: number(x.sphericalDirectionAmount),
          randomPosition: number(x.randomPositionAmount),
        })),
        rate: on(emission, (x) => range(x.rateOverTime)) ?? { min: 0, max: 0 },
        bursts:
          on(emission, (x) =>
            (x.m_Bursts ?? []).slice(0, number(x.m_BurstCount)).map((b: any) => ({
              time: number(b.time),
              count: range(b.countCurve),
              cycles: number(b.cycleCount, 1),
              interval: Math.max(0.01, number(b.repeatInterval)),
              probability: number(b.probability, 1),
            }))
          ) ?? [],
        velocity: on(data.VelocityModule, (x) => ({
          linear: axes(x),
          isWorld: !!Number(x.inWorldSpace),
          orbital: [range(x.orbitalX), range(x.orbitalY), range(x.orbitalZ)],
          offset: [range(x.orbitalOffsetX), range(x.orbitalOffsetY), range(x.orbitalOffsetZ)],
          radial: range(x.radial),
          modifier: x.speedModifier ? range(x.speedModifier) : { min: 1, max: 1 },
        })),
        force: on(data.ForceModule, (x) => ({ axes: axes(x), isWorld: !!Number(x.inWorldSpace) })),
        limit: on(data.ClampVelocityModule, (x) => ({
          axes: Number(x.separateAxis) ? axes(x) : null,
          magnitude: range(x.magnitude),
          dampen: number(x.dampen),
          drag: range(x.drag),
          isDragBySize: !!Number(x.multiplyDragByParticleSize),
          isDragBySpeed: !!Number(x.multiplyDragByParticleVelocity),
        })),
        noise: on(data.NoiseModule, (x) => {
          const strength = range(x.strength)
          return {
            strength: Number(x.separateAxes) ? [strength, range(x.strengthY), range(x.strengthZ)] : [strength, strength, strength],
            frequency: number(x.frequency, 0.5),
            scroll: range(x.scrollSpeed),
            octaves: Math.min(4, number(x.octaves, 1)),
            octaveScale: number(x.octaveScale, 2),
            octaveMultiplier: number(x.octaveMultiplier, 0.5),
            position: x.positionAmount ? range(x.positionAmount) : { min: 1, max: 1 },
          }
        }),
        color: on(data.ColorModule, (x) => colors(x.gradient)),
        colorBySpeed: on(data.ColorBySpeedModule, (x) => ({ color: colors(x.gradient), range: [number(x.range?.x), number(x.range?.y, 1)] })),
        size: on(data.SizeModule, sizes),
        sizeBySpeed: on(data.SizeBySpeedModule, (x) => ({ axes: sizes(x), range: [number(x.range?.x), number(x.range?.y, 1)] })),
        spin: on(data.RotationModule, (x) => (Number(x.separateAxes) ? [range(x.x), range(x.y), range(x.curve)] : [NONE, NONE, range(x.curve)])),
        frames:
          uv && Number(uv.enabled) && number(uv.mode) === 0
            ? {
                columns: Math.max(1, number(uv.tilesX, 1)),
                rows: Math.max(1, number(uv.tilesY, 1)),
                row: number(uv.animationType) === 0 ? null : number(uv.rowMode) === 1 ? -1 : number(uv.rowIndex),
                frame: range(uv.frameOverTime),
                start: range(uv.startFrame),
                cycles: number(uv.cycles, 1),
                fps: number(uv.timeMode) === 2 ? number(uv.fps, 30) : 0,
              }
            : null,
        collision: on(data.CollisionModule, (x) => ({ dampen: range(x.m_Dampen), bounce: range(x.m_Bounce), lifetimeLoss: range(x.m_EnergyLossOnCollision) })),
        subs:
          on(sub, (x) =>
            (x.subEmitters ?? []).flatMap((s: any) => {
              const system = s.emitter?.m_FileID === 0 ? numbers.get(s.emitter.m_PathID) : undefined
              return system === undefined ? [] : [{ system, event: number(s.type), probability: number(s.emitProbability, 1), inherits: number(s.properties) }]
            })
          ) ?? [],
        inherited: on(data.InheritVelocityModule, (x) => range(x.m_Curve)) ?? NONE,
        isSub: false,
        look: material
          ? {
              mode: number(renderer.m_RenderMode),
              alignment: number(renderer.m_RenderAlignment),
              material,
              mesh: number(renderer.m_RenderMode) === 4 ? await keyOf(renderer.m_Mesh) : null,
              lengthScale: number(renderer.m_LengthScale, 1),
              speedScale: number(renderer.m_VelocityScale),
              pivot: [number(renderer.m_Pivot?.x), number(renderer.m_Pivot?.y), number(renderer.m_Pivot?.z)],
              order: number(renderer.m_SortingOrder),
              isColorConverted: !!Number(renderer.m_ApplyActiveColorSpace),
            }
          : null,
      }
    })
  )
  for (const system of systems) {
    for (const x of system.subs) {
      systems[x.system].isSub = true
    }
  }
  return systems.length || sounds.length ? { systems, sounds } : null
}

async function readSound(db: AssetSource, file: AssetFile, player: any): Promise<EffectSound | null> {
  const definition = Number(player.playImmediately) ? await db.resolve(file, player.soundDefinition) : null
  if (!definition) {
    return null
  }
  const sound = await readDefinition(db, definition)
  return sound && { ...sound, delay: [number(player.minStartDelay), number(player.maxStartDelay)] }
}

export async function readDefinition(db: AssetSource, definition: { file: AssetFile; info: AssetObject }): Promise<EffectSound | null> {
  const data = await definition.file.read(definition.info)
  // Some only have clips by how far away they are. The nearest ones come first.
  const wanted: { audioClip: PPtr; weight?: number }[] = data.weightedAudioClips?.length ? data.weightedAudioClips : (data.distanceAudioClips?.[0]?.audioClips ?? [])
  const clips: EffectSound['clips'] = []
  for (const { audioClip, weight } of wanted) {
    const clip = await db.resolve(definition.file, audioClip)
    if (clip) {
      clips.push({ key: assetKey(clip.file, clip.info.pathID), weight: number(weight, 1) })
    }
  }
  return clips.length
    ? {
        clips,
        delay: [0, 0],
        volume: number(data.volume, 1),
        volumeVariation: number(data.volumeVariation),
        pitch: number(data.pitch, 1),
        pitchVariation: number(data.pitchVariation),
      }
    : null
}

const ZERO = { x: 0, y: 0, z: 0 }
const ONE = { x: 1, y: 1, z: 1 }
const NONE: Range = { min: 0, max: 0 }

function number(value: unknown, otherwise = 0) {
  const out = Number(value ?? otherwise)
  return Number.isFinite(out) ? out : otherwise
}

const axes = (x: any): Axes => [range(x.x), range(x.y), range(x.z)]

function sizes(x: any): Axes {
  const all = range(x.curve)
  return Number(x.separateAxes) ? [all, range(x.y), range(x.z)] : [all, all, all]
}

/** Unity's four ways to say what a number is. */
function range(value: any): Range {
  if (!value) {
    return NONE
  }
  const most = number(value.scalar)
  switch (number(value.minMaxState)) {
    case 1: {
      const curve = sampled(value.maxCurve, most)
      return { min: curve, max: curve }
    }
    case 2:
      return { min: sampled(value.minCurve, most), max: sampled(value.maxCurve, most) }
    case 3:
      return { min: number(value.minScalar), max: most }
    default:
      return { min: most, max: most }
  }
}

function sampled(curve: any, scale: number): Float32Array {
  const keys: { time: number; value: number; inSlope: number; outSlope: number }[] = (curve?.m_Curve ?? []).map((k: any) => ({
    time: number(k.time),
    value: number(k.value),
    // Steep ones are steps.
    inSlope: Number(k.inSlope),
    outSlope: Number(k.outSlope),
  }))
  const out = new Float32Array(SAMPLES)
  let next = 0
  for (let i = 0; i < SAMPLES; i++) {
    const time = i / (SAMPLES - 1)
    while (next < keys.length && keys[next].time <= time) {
      next++
    }
    const a = keys[next - 1]
    const b = keys[next]
    let value = (a ?? b)?.value ?? 1
    if (a && b) {
      const length = b.time - a.time
      const t = (time - a.time) / length
      if (Number.isFinite(a.outSlope) && Number.isFinite(b.inSlope)) {
        const t2 = t * t
        const t3 = t2 * t
        value = (2 * t3 - 3 * t2 + 1) * a.value + (t3 - 2 * t2 + t) * a.outSlope * length + (3 * t2 - 2 * t3) * b.value + (t3 - t2) * b.inSlope * length
      }
    }
    out[i] = value * scale
  }
  return out
}

function colors(value: any): ColorRange {
  const flat = (c: any) => {
    const out = new Float32Array(SAMPLES * 4)
    for (let i = 0; i < SAMPLES; i++) {
      out.set([number(c?.r, 1), number(c?.g, 1), number(c?.b, 1), number(c?.a, 1)], i * 4)
    }
    return out
  }
  const mode = number(value?.minMaxState)
  const max = mode === 0 || mode === 2 ? flat(value?.maxColor) : gradient(value.maxGradient)
  return { min: mode === 2 ? flat(value.minColor) : mode === 3 ? gradient(value.minGradient) : max, max, isRandom: mode === 4 }
}

function gradient(value: any): Float32Array {
  const isStepped = number(value?.m_Mode) === 1
  const out = new Float32Array(SAMPLES * 4)
  const fill = (count: number, timeName: string, channels: string[], offset: number) => {
    const keys = Array.from({ length: Math.max(1, count) }, (_, i) => ({ time: number(value?.[`${timeName}${i}`]) / 65535, color: value?.[`key${i}`] }))
    for (let i = 0; i < SAMPLES; i++) {
      const time = i / (SAMPLES - 1)
      const next = keys.findIndex((k) => k.time >= time)
      const b = keys[next < 0 ? keys.length - 1 : next]
      const a = next > 0 ? keys[next - 1] : b
      const t = isStepped ? 1 : b.time > a.time ? (time - a.time) / (b.time - a.time) : 0
      channels.forEach((c, n) => {
        const from = number(a.color?.[c], 1)
        out[i * 4 + offset + n] = from + (number(b.color?.[c], 1) - from) * t
      })
    }
  }
  fill(number(value?.m_NumColorKeys, 2), 'ctime', ['r', 'g', 'b'], 0)
  fill(number(value?.m_NumAlphaKeys, 2), 'atime', ['a'], 3)
  return out
}

function determinant(m: Mat4) {
  return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5])
}

function turn(angles: { x: number; y: number; z: number }) {
  const [x, y, z, w] = quaternionOf(angles.x, angles.y, angles.z)
  return { x, y, z, w }
}
