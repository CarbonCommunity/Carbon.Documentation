import type { WorldFile } from '../format/world-file'
import type { MapDocument } from './document'
import { GRID_NAMES, mapsOf, type Grids } from './grids'
import { keepAll, kept } from './storage'

/** The map as it was last, in case the page closes before it is saved. */
const HEAD = 'draft'
/** Which map the grids are from. */
const OWNER = 'draft-id'
const gridKey = (name: string) => `draft-${name}`

interface Head {
  id?: string
  revision?: number
  /** False when the file on disk is the same. */
  isChanged?: boolean
  /** The file it is saved to. */
  handle?: unknown
  name: string
  time: number
  file: Omit<WorldFile, 'maps'>
  rest: WorldFile['maps']
  size: number
  objects: number
}

export async function keepDraft(document: MapDocument, handle: unknown) {
  const { unsaved, grids } = document
  // Another tab kept its own map since, so none of the grids there are from this one.
  if ((await kept(OWNER)) !== document.id) for (const x of GRID_NAMES) unsaved.grids.add(x)
  const names = [...unsaved.grids]
  unsaved.grids.clear()
  unsaved.lists = false
  const { maps, ...file } = document.toFile()
  const rest = maps.filter((x) => x.name !== 'terrain' && !GRID_NAMES.includes(x.name as never))
  const head: Head = { id: document.id, revision: document.revision.value, isChanged: document.isChanged.value, handle, name: document.name.value, time: Date.now(), file, rest, size: document.size, objects: file.objects.count }
  try {
    await keepAll([[HEAD, head], [OWNER, document.id], ...names.map((x) => [gridKey(x), grids[x]] as [string, unknown])])
  } catch (ex) {
    names.forEach((x) => unsaved.grids.add(x))
    unsaved.lists = true
    throw ex
  }
}

export interface Draft extends Pick<Head, 'id' | 'revision' | 'isChanged' | 'handle' | 'name'> {
  file: WorldFile
}

export type DraftInfo = Pick<Head, 'name' | 'time' | 'size' | 'objects' | 'isChanged'>

export const draftInfo = (): Promise<DraftInfo | null> => kept<Head>(HEAD).catch(() => null)

export async function openDraft(): Promise<Draft | null> {
  const head = await kept<Head>(HEAD)
  if (!head) return null
  const list = await Promise.all(GRID_NAMES.map((x) => kept<Grids['height']>(gridKey(x))))
  if (list.some((x) => !x)) return null
  const grids = Object.fromEntries(GRID_NAMES.map((x, i) => [x, list[i]])) as Grids
  const { id, revision, isChanged, handle, name } = head
  return { id, revision, isChanged, handle, name, file: { ...head.file, maps: mapsOf(grids, head.rest) } }
}

export const dropDraft = () => keepAll([], [HEAD, OWNER, ...GRID_NAMES.map(gridKey)]).catch(() => {})
