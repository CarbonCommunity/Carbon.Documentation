import { dropMap, keptVersions, type Version } from '../format/kept-maps'
import type { WorldFile } from '../format/world-file'
import { GRID_NAMES, type Grids, mapsOf } from './grids'
import { keepAll, kept } from './storage'

/** Where maps were kept before they had versions. What somebody still has there is opened once more, and kept the new way from then on. */
const HEAD = 'draft'
const gridKey = (name: string) => `draft-${name}`

interface Old {
  isChanged?: boolean
  handle?: unknown
  name: string
  time: number
  size: number
  objects: number
  file: Omit<WorldFile, 'maps'>
  rest: WorldFile['maps']
}

export async function openOldDraft(): Promise<(Pick<Old, 'name' | 'handle' | 'isChanged'> & { file: WorldFile }) | null> {
  const head = await kept<Old>(HEAD).catch(() => null)
  if (!head) return null
  const list = await Promise.all(GRID_NAMES.map((x) => kept<Grids['height']>(gridKey(x))))
  if (list.some((x) => !x)) return null
  const grids = Object.fromEntries(GRID_NAMES.map((x, i) => [x, list[i]])) as Grids
  const { file, rest, name, handle, isChanged } = head
  return { name, handle, isChanged, file: { ...file, maps: mapsOf(grids, rest) } }
}

export const dropOldDraft = () => keepAll([], [HEAD, 'draft-id', ...GRID_NAMES.map(gridKey)]).catch(() => {})

/** The map that was open last. */
export const lastKept = async (): Promise<Version | null> => (await keptVersions().catch(() => [])).find((x) => x.isLast) ?? null

export type DraftInfo = Pick<Version, 'name' | 'time' | 'size' | 'objects'> & Partial<Pick<Version, 'isChanged'>>

export const draftInfo = async (): Promise<DraftInfo | null> => (await lastKept()) ?? (await kept<Old>(HEAD).catch(() => null))

/** Lets go of the map that was open last, and of its earlier versions. */
export async function dropDraft() {
  const version = await lastKept()
  if (version) await dropMap(version.map).catch(() => {})
  await dropOldDraft()
}
