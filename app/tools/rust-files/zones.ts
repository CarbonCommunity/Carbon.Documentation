import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import { colliderBox, field, mat4FromTRS, mat4Multiply } from './unity/scene-extract'

export type ZoneKind = 'radiation' | 'cold' | 'heat' | 'comfort' | 'damage' | 'safe' | 'building' | 'wall' | 'light' | 'water' | 'ladder' | 'ground' | 'other'

/** A place in a prefab that does something but can't be seen. */
export interface Zone {
  kind: ZoneKind
  /** One unit large under `matrix`, but for a mesh. A capsule is a ball at 0 pulled up to 0.5. */
  shape: 'box' | 'ball' | 'capsule' | 'mesh'
  /** Column-major 4x4, relative to the prefab. */
  matrix: number[]
  mesh?: AssetKey
  /** The tier of radiation, or the bits of what a volume of light is. */
  level?: number
}

interface Options {
  /** All of a monument, but only what does something: its walls can be seen. */
  isWhole?: boolean
  /** Transforms to leave out, with what is below them. */
  skip?: ReadonlySet<bigint>
}

const CLASS_TRANSFORM = 4
const CLASS_MONOBEHAVIOUR = 114
const COLLIDERS = new Set([64, 65, 135, 136])
const CLASS_MESHCOLLIDER = 64
const CLASS_SPHERECOLLIDER = 135
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 }
const MOST = 200
const MOST_WHOLE = 60000
const LAYER_TRIGGER = 18

const LAYER_PREVENT_BUILDING = 29
/** The first of these that a script or, for the last few, the prefab's name fits says what a zone is for. */
const KINDS: [RegExp, ZoneKind][] = [
  [/TriggerRadiation/, 'radiation'],
  [/TriggerComfort/, 'comfort'],
  [/TriggerSafeZone/, 'safe'],
  [/TriggerLadder/, 'ladder'],
  [/TriggerHurt|TriggerMovement|fire_trigger/, 'damage'],
  [/Water/, 'water'],
  [/EnvironmentVolume/, 'light'],
  [/TerrainCollisionTrigger/, 'ground'],
  [/cold/, 'cold'],
  [/TriggerTemperature/, 'heat'],
  [/safezone/, 'safe'],
]

/** Everything of a prefab that players walk into without seeing it: triggers, invisible walls, and volumes. */
export async function readZones(db: AssetSource, file: AssetFile, root: AssetObject, path: string, { isWhole = false, skip }: Options = {}): Promise<Zone[]> {
  const zones: Zone[] = []
  // A monument's own name says nothing about what is in it.
  const name = isWhole ? '' : path.slice(path.lastIndexOf('/') + 1)
  let count = 0

  async function visit(info: AssetObject, above: ReturnType<typeof mat4Multiply> | null) {
    if (++count > (isWhole ? MOST_WHOLE : MOST) || skip?.has(info.pathID)) {
      return
    }
    const transform = await file.read(info)
    const owner = file.getObject(transform.m_GameObject.m_PathID)
    const object = owner && (await file.read(owner))
    if (!object || (above && !object.m_IsActive)) {
      return
    }
    const own = mat4FromTRS(above ? transform.m_LocalPosition : { x: 0, y: 0, z: 0 }, above ? transform.m_LocalRotation : NO_TURN, above ? transform.m_LocalScale : { x: 1, y: 1, z: 1 })
    const matrix = above ? mat4Multiply(above, own) : own
    const scripts: string[] = []
    const found: Omit<Zone, 'kind'>[] = []
    let volume: Omit<Zone, 'kind'> | null = null
    let level: number | undefined
    const mayDoSomething = !isWhole || object.m_Layer === LAYER_PREVENT_BUILDING || object.m_Layer === LAYER_TRIGGER
    for (const { component } of object.m_Component ?? []) {
      const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : null
      if (part?.classID === CLASS_MONOBEHAVIOUR) {
        const script = await db.scriptName(file, part).catch(() => '')
        scripts.push(script)
        if (!/Volume|Trigger$/.test(script)) {
          continue
        }
        const data = await file.read(part)
        level ??= script.endsWith('TriggerRadiation') ? Number(data.radiationTier ?? 1) : script.endsWith('EnvironmentVolume') ? Number(data.Type ?? 0) : undefined
        if (data.Size && data.Center) {
          const shape = (['box', 'ball', 'capsule'] as const)[Number(field(data, 'SpatialVolumeShape') ?? 0)] ?? 'box'
          volume ??= { shape, matrix: Array.from(mat4Multiply(matrix, mat4FromTRS(data.Center, NO_TURN, data.Size))) }
        }
      } else if (part && mayDoSomething && COLLIDERS.has(part.classID)) {
        const data = await file.read(part)
        if (!Number(data.m_Enabled ?? 1)) {
          continue
        }
        if (part.classID === CLASS_MESHCOLLIDER) {
          const mesh = await db.resolve(file, data.m_Mesh)
          if (mesh) {
            found.push({ shape: 'mesh', matrix: Array.from(matrix), mesh: assetKey(mesh.file, mesh.info.pathID) })
          }
          continue
        }
        const box = colliderBox(matrix, part.classID, data)
        if (box) {
          found.push({ shape: part.classID === CLASS_SPHERECOLLIDER ? 'ball' : 'box', matrix: box })
        }
      }
    }
    // Some have a collider in the same place as their volume.
    if (volume && !found.length) {
      found.push(volume)
    }
    const all = `${scripts.join(' ')} ${name}`
    const kind = object.m_Layer === LAYER_PREVENT_BUILDING ? 'building' : (KINDS.find(([test]) => test.test(all))?.[1] ?? (scripts.some((x) => /Trigger/.test(x)) || object.m_Layer === LAYER_TRIGGER ? 'other' : 'wall'))
    if (!isWhole || !['wall', 'other'].includes(kind)) {
      zones.push(...found.map((x) => ({ ...x, kind, ...(level === undefined ? {} : { level }) })))
    }
    for (const child of transform.m_Children ?? []) {
      const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (next?.classID === CLASS_TRANSFORM) {
        await visit(next, matrix)
      }
    }
  }

  await visit(root, null)
  return zones
}
