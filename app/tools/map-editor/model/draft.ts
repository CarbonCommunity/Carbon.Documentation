import type { WorldFile } from '../format/world-file'
import type { MapDocument } from './document'
import { GRID_NAMES, mapsOf, type Grids } from './grids'
import { keepAll, kept } from './storage'

/** The map as it was last, in case the page closes before it is saved. */
const HEAD = 'draft'
const gridKey = (name: string) => `draft-${name}`

interface Head {
  name: string
  time: number
  file: Omit<WorldFile, 'maps'>
  rest: WorldFile['maps']
  size: number
  objects: number
}

export async function keepDraft(document: MapDocument) {
  const { unsaved, grids } = document
  const names = [...unsaved.grids]
  unsaved.grids.clear()
  unsaved.lists = false
  const { maps, ...file } = document.toFile()
  const rest = maps.filter((x) => x.name !== 'terrain' && !GRID_NAMES.includes(x.name as never))
  const head: Head = { name: document.name.value, time: Date.now(), file, rest, size: document.size, objects: file.objects.count }
  try {
    await keepAll([[HEAD, head], ...names.map((x) => [gridKey(x), grids[x]] as [string, unknown])])
  } catch (ex) {
    names.forEach((x) => unsaved.grids.add(x))
    unsaved.lists = true
    throw ex
  }
}

export type DraftInfo = Pick<Head, 'name' | 'time' | 'size' | 'objects'>

export const draftInfo = (): Promise<DraftInfo | null> => kept<Head>(HEAD).catch(() => null)

export async function openDraft(): Promise<{ file: WorldFile; name: string } | null> {
  const head = await kept<Head>(HEAD)
  if (!head) return null
  const list = await Promise.all(GRID_NAMES.map((x) => kept<Grids['height']>(gridKey(x))))
  if (list.some((x) => !x)) return null
  const grids = Object.fromEntries(GRID_NAMES.map((x, i) => [x, list[i]])) as Grids
  return { file: { ...head.file, maps: mapsOf(grids, head.rest) }, name: head.name }
}

export const dropDraft = () => keepAll([], [HEAD, ...GRID_NAMES.map(gridKey)]).catch(() => {})
