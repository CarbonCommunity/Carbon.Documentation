import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import type { EffectSound } from './effect'
import { type ClipData, crc32 } from './unity/clip'

/** One way a door moves, and what is heard at which time (s). */
export interface DoorMove {
  clip: ClipData
  sounds: { time: number; sounds: EffectSound[] }[]
}

/** How something opens and closes. */
export interface DoorData {
  /** The path of the object its clips move things below. */
  below: string
  open: DoorMove
  close: DoorMove
}

const EVENTS = ['openStart', 'openEnd', 'closeStart', 'closeEnd'] as const
export type DoorEvent = (typeof EVENTS)[number]
/** Which effect prefab a door has for each of its moments. */
export type DoorEffects = Partial<Record<DoorEvent, string>>

const CLASS_TRANSFORM = 4
const CLASS_MONOBEHAVIOUR = 114
const NO_GUID = /^0*$/

/** The GUIDs of the effects a door plays, from the script that the moments in its clips go to. */
export async function readDoorEffects(db: AssetSource, file: AssetFile, root: AssetObject): Promise<DoorEffects> {
  const out: DoorEffects = {}
  const visit = async (info: AssetObject): Promise<void> => {
    if (info.classID !== CLASS_TRANSFORM) return
    const transform = await file.read(info)
    const owner = transform.m_GameObject && file.getObject(transform.m_GameObject.m_PathID)
    for (const { component } of (owner && (await file.read(owner)).m_Component) ?? []) {
      const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      if (part?.classID !== CLASS_MONOBEHAVIOUR || (await db.scriptName(file, part)) !== 'DoorAnimEvents') continue
      const data = await file.read(part)
      for (const name of EVENTS) {
        const guid = data[name]?.guid
        if (guid && !NO_GUID.test(guid)) out[name] ??= guid
      }
    }
    for (const child of transform.m_Children ?? []) {
      const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (next) await visit(next)
    }
  }
  await visit(root)
  return out
}

/** Metres a second one without a clip slides. */
const SLIDE_SPEED = 1.5

/** The way a door moves that the game slides by itself, without a clip: up as a wheel is turned. */
export async function readSlidingDoor(db: AssetSource, file: AssetFile, root: AssetObject): Promise<ClipData | null> {
  const transform = await file.read(root)
  const owner = file.getObject(transform.m_GameObject.m_PathID)
  for (const { component } of (owner && (await file.read(owner)).m_Component) ?? []) {
    const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
    if (part?.classID !== CLASS_MONOBEHAVIOUR || (await db.scriptName(file, part)) !== 'SlidingProgressDoor') continue
    const { openPosition: open, closedPosition: shut, doorObject } = await file.read(part)
    const slides = doorObject?.m_FileID === 0 && file.getObject(doorObject.m_PathID)
    if (!slides || !open || !shut) return null
    // Right below the root, where both positions are measured from.
    const { m_Name: name } = await file.read(slides)
    const duration = Math.hypot(open.x - shut.x, open.y - shut.y, open.z - shut.z) / SLIDE_SPEED
    return { duration, samples: 2, tracks: [{ path: crc32(name), kind: 'position', values: new Float32Array([shut.x, shut.y, shut.z, open.x, open.y, open.z]) }] }
  }
  return null
}

/** Whether a clip leaves things where opening does, so it has to play the other way to close them. */
export function endsOpen(clip: ClipData, open: ClipData) {
  let shut = 0
  let wide = 0
  for (const { path, kind, values } of clip.tracks) {
    const other = open.tracks.find((x) => x.path === path && x.kind === kind)?.values
    if (!other) continue
    const size = kind === 'rotation' ? 4 : 3
    const apart = (from: number) => {
      const last = values.subarray(values.length - size)
      const difference = (sign: number) => last.reduce((sum, x, i) => sum + Math.abs(x - sign * other[from + i]), 0)
      // A rotation and its opposite are the same.
      return kind === 'rotation' ? Math.min(difference(1), difference(-1)) : difference(1)
    }
    shut += apart(0)
    wide += apart(other.length - size)
  }
  return wide < shut
}

/** For what only has a clip for opening. */
export const backwards = (clip: ClipData): ClipData => ({
  ...clip,
  tracks: clip.tracks.map((track) => {
    const size = track.kind === 'rotation' ? 4 : 3
    const values = new Float32Array(track.values.length)
    for (let i = 0; i < clip.samples; i++) values.set(track.values.subarray(i * size, i * size + size), (clip.samples - 1 - i) * size)
    return { ...track, values }
  }),
})

/** Which of an animator's clips open and close. Every artist had other names for them, and those that go the other way aren't used by any door. */
export function pickDoorClips<T extends { name: string }>(clips: T[]) {
  const find = (word: RegExp) => clips.find((x) => word.test(x.name) && !/reverse/i.test(x.name)) ?? null
  return { open: find(/open/i), close: find(/clos/i) }
}
