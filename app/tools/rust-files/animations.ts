import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import { type ClipData, crc32 } from './unity/clip'
import type { RenderItem, RigNode } from './unity/scene-extract'
import type { PPtr } from './unity/serialized-file'

/** A clip something can play. */
export interface AnimationInfo {
  name: string
  key: AssetKey
  /** The path of the object it moves things below, from the root of the prefab. */
  below: string
}

/** How far three quarters of the bones are at most turned from how they rest. Radians: real clips stay below 1, wrong bones are above 2. */
const MOST_TURNED = Math.PI / 2
const CLASS_TRANSFORM = 4
const CLASS_ANIMATOR = 95
const CLASS_ANIMATION = 111
const CLASS_OVERRIDE = 221
const CLASS_STATE = 1102
const CLASS_BLENDTREE = 206

/** The clips of every Animator and Animation below a prefab's root. Without names: those are in the clips. */
export async function readAnimators(db: AssetSource, file: AssetFile, root: AssetObject): Promise<Omit<AnimationInfo, 'name'>[]> {
  const out = new Map<string, Omit<AnimationInfo, 'name'>>()
  const visit = async (info: AssetObject, below: string, isRoot: boolean): Promise<void> => {
    if (info.classID !== CLASS_TRANSFORM) {
      return
    }
    const transform = await file.read(info)
    const owner = transform.m_GameObject && file.getObject(transform.m_GameObject.m_PathID)
    if (!owner) {
      return
    }
    const object = await file.read(owner)
    if (!isRoot && !object.m_IsActive) {
      return
    }
    const path = isRoot ? '' : below ? `${below}/${object.m_Name}` : object.m_Name
    for (const { component } of object.m_Component ?? []) {
      const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      let keys: AssetKey[] = []
      if (part?.classID === CLASS_ANIMATOR) {
        keys = await clipsOfController(db, file, (await file.read(part)).m_Controller)
      } else if (part?.classID === CLASS_ANIMATION) {
        const data = await file.read(part)
        keys = await keysOf(db, file, [data.m_Animation, ...(data.m_Animations ?? [])])
      }
      for (const key of keys) {
        out.set(`${key}|${path}`, { key, below: path })
      }
    }
    for (const child of transform.m_Children ?? []) {
      const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (next) {
        await visit(next, path, false)
      }
    }
  }
  await visit(root, '', true)
  return [...out.values()]
}

async function keysOf(db: AssetSource, file: AssetFile, pointers: (PPtr | null | undefined)[]) {
  const out = new Set<AssetKey>()
  for (const x of pointers) {
    const clip = await db.resolve(file, x)
    if (clip) {
      out.add(assetKey(clip.file, clip.info.pathID))
    }
  }
  return [...out]
}

async function clipsOfController(db: AssetSource, from: AssetFile, pointer: PPtr | null | undefined): Promise<AssetKey[]> {
  const found = await db.resolve(from, pointer)
  if (!found) {
    return []
  }
  const { file, info } = found
  const data = await file.read(info)
  if (info.classID === CLASS_OVERRIDE) {
    // It plays another one with some of the clips swapped.
    const swapped = new Map<AssetKey, AssetKey>()
    for (const { m_OriginalClip, m_OverrideClip } of data.m_Clips ?? []) {
      const [original] = await keysOf(db, file, [m_OriginalClip])
      const [override] = await keysOf(db, file, [m_OverrideClip])
      if (original && override) {
        swapped.set(original, override)
      }
    }
    const own = await clipsOfController(db, file, data.m_Controller)
    return [...new Set([...own.map((x) => swapped.get(x) ?? x), ...swapped.values()])]
  }
  // A game's build lists the clips. The way the editor saves it they are in its states.
  if (data.m_AnimationClips) {
    return keysOf(db, file, data.m_AnimationClips)
  }
  const motions: PPtr[] = []
  for (const state of file.objectsOfClass(CLASS_STATE)) {
    motions.push((await file.read(state)).m_Motion)
  }
  for (const tree of file.objectsOfClass(CLASS_BLENDTREE)) {
    motions.push(...((await file.read(tree)).m_Childs ?? []).map((x: any) => x.m_Motion))
  }
  return keysOf(
    db,
    file,
    // Blend trees are in the same file, and were looked through already.
    motions.filter((x) => x?.m_FileID !== 0)
  )
}

/** The object of a rig that a clip's paths start from, and how many of its tracks find something below that. */
export interface ClipFit {
  root: number
  tracks: number
}

/** Hashes of the way from every object above to each object of a rig, so clips can be tried on it. */
export function pathsOfRig(nodes: RigNode[]): Map<number, number>[] {
  const out = nodes.map(() => new Map<number, number>())
  nodes.forEach(({ path }, i) => {
    for (let above = i; above >= 0; above = nodes[above].parent) {
      const stem = nodes[above].path
      out[above].set(crc32(above === i ? '' : stem ? path.slice(stem.length + 1) : path), i)
    }
  })
  return out
}

/**
 * Whether the bones a clip finds also point the way it thinks they do. Rust had players whose bones had the same
 * names and other axes: their clips would tie today's players in knots.
 */
export function pointsAlike(nodes: RigNode[], clip: ClipData): boolean {
  const paths = pathsOfRig(nodes)
  const { root } = fitClip(paths, clip)
  const angles: number[] = []
  for (const { path, kind, values } of clip.tracks) {
    const node = paths[root]?.get(path)
    if (kind === 'rotation' && node !== undefined) {
      const { rotation } = nodes[node]
      angles.push(2 * Math.acos(Math.min(1, Math.abs(rotation.reduce((sum, x, i) => sum + x * values[i], 0)))))
    }
  }
  angles.sort((a, b) => a - b)
  return !(angles[Math.floor(angles.length * 0.75)] > MOST_TURNED)
}

/** Whether a clip moves something that is drawn, and not only empty objects. */
export function movesAny(nodes: RigNode[], items: Pick<RenderItem, 'node' | 'boneNodes'>[], clip: ClipData): boolean {
  const paths = pathsOfRig(nodes)
  const { root } = fitClip(paths, clip)
  const moved = new Set(clip.tracks.map((x) => paths[root]?.get(x.path)))
  const isMoved = (node: number) => {
    for (let at = node; at >= 0; at = nodes[at].parent) {
      if (moved.has(at)) {
        return true
      }
    }
    return false
  }
  return items.some((x) => (x.boneNodes ?? (x.node === undefined ? [] : [x.node])).some(isMoved))
}

/** Where on a rig a clip fits best. The animator's own place wins when it is as good as any. */
export function fitClip(paths: Map<number, number>[], clip: ClipData, preferred = 0): ClipFit {
  const wanted = clip.tracks.map((x) => x.path)
  const count = (root: number) => wanted.reduce((sum, x) => sum + (x !== 0 && paths[root]?.has(x) ? 1 : 0), 0)
  const best = { root: preferred, tracks: count(preferred) }
  for (let root = 0; root < paths.length; root++) {
    if (paths[root].size > best.tracks / 3) {
      const tracks = count(root)
      if (tracks > best.tracks) {
        Object.assign(best, { root, tracks })
      }
    }
  }
  return best
}
