import type { TerrainPictures } from '../../control-panel/map3d/render/terrain-field'
import type { SplatType } from '../../control-panel/map3d/world/map-data'
import type { MapLists, VersionNote } from '../format/map-copy'
import type { FileHandle } from '../format/file-handle'
import type { FileReply, FileRequest } from '../format/worker'
import type { FileObjects, WorldFile } from '../format/world-file'
import { blockRect, copyCells } from './cells'
import type { MapDocument } from './document'
import { GRID_NAMES } from './grids'
import { packLogic } from './logic'
import type { MapObject } from './objects'
import { followed } from './rustedit-data'

/** How long the page may be busy at a stretch with handing things over (ms). A frame at 144 Hz has 7. */
const SLICE = 2
/** Not a timer: those come once a second or less while the window is behind others, and a map has hundreds of blocks. */
const { port1, port2 } = new MessageChannel()
const rest = () => new Promise<void>((resolve) => {
  port1.addEventListener('message', () => resolve(), { once: true })
  port1.start()
  port2.postMessage(null)
})

/** There is no room in the browser for the map. */
export class NoRoom extends Error {}

type Answer<T extends FileReply['type']> = Extract<FileReply, { type: T }>

/** The worker that has a copy of the open map. It is told what changes, and saves the map and keeps it in the browser on its own. */
export class MapKeeper {
  /** One after the other, as the answers come in the order of the questions. */
  private last: Promise<unknown> = Promise.resolve()
  private isGone = false

  constructor(private readonly worker: Worker) {}

  private send(request: FileRequest, transfer: Transferable[] = []) {
    if (!this.isGone) this.worker.postMessage(request, transfer)
  }

  private ask<T extends FileReply['type']>(request: FileRequest, onProgress?: (part: number) => void, onSent?: () => void): Promise<Answer<T>> {
    const answer = this.last.then(() => new Promise<Answer<T>>((resolve, reject) => {
      const { worker } = this
      worker.onmessage = ({ data }: MessageEvent<FileReply>) => {
        if (data.type === 'progress') onProgress?.(data.part)
        else if (data.type === 'error') reject(data.isFull ? new NoRoom(data.message) : new Error(data.message))
        else resolve(data as Answer<T>)
      }
      worker.onerror = (event) => reject(new Error(event.message || 'There wasn’t enough memory for this map.'))
      this.send(request)
      onSent?.()
    }))
    this.last = answer.catch(() => {})
    return answer
  }

  /** For a map that didn't come out of a worker. */
  take = (world: WorldFile) => this.ask<'taken'>({ type: 'take', world })
  pictures = async (splats: SplatType[] | null): Promise<TerrainPictures> => (await this.ask<'pictures'>({ type: 'pictures', splats })).pictures
  macro = async (splats: SplatType[]) => (await this.ask<'macro'>({ type: 'macro', splats })).macro
  keep = async (note: VersionNote) => (await this.ask<'kept'>({ type: 'keep', note })).version
  save = (to: FileHandle | null, onProgress: (part: number) => void) => this.ask<'saved'>({ type: 'save', to }, onProgress)

  private syncing: Promise<void> = Promise.resolve()

  /** Hands over what changed, a little at a time. One after the other, or something older could come last. */
  sync(document: MapDocument) {
    return (this.syncing = this.syncing.then(() => this.hand(document)))
  }

  /**
   * The map file as it is at one moment, for someone who joins. `onTaken` runs at that moment, so what changes from
   * there on isn't in it.
   */
  async snapshot(document: MapDocument, onTaken: () => void) {
    // Most of it goes over a little at a time. Only what changed meanwhile goes at once.
    await this.sync(document)
    let file!: Promise<Answer<'saved'>>
    this.syncing = this.syncing.then(async () => {
      await new Promise<void>((resolve) => document.whenFree(() => {
        const { unsaved, grids } = document
        const changed = GRID_NAMES.flatMap((grid) => [...unsaved.blocks[grid]].map((index) => ({ grid, index, data: copyCells(grids[grid], blockRect(grids[grid], index)) })))
        for (const grid of GRID_NAMES) unsaved.blocks[grid].clear()
        unsaved.lists = false
        const lists = flatten(document, async () => {})
        onTaken()
        void lists.then((lists) => {
          this.send({ type: 'lists', lists })
          for (const { grid, index, data } of changed) this.send({ type: 'block', grid, index, data }, [data.buffer as ArrayBuffer])
          resolve()
        })
      }))
      // Nothing newer may be handed over before this is asked for.
      await new Promise<void>((resolve) => (file = this.ask<'saved'>({ type: 'save', to: null }, undefined, resolve)))
    })
    await this.syncing
    // In the browser itself it isn't yet.
    document.unsaved.lists = true
    return (await file).file!
  }

  private async hand(document: MapDocument) {
    const { unsaved, grids } = document
    let from = performance.now()
    const breathe = async () => {
      if (performance.now() - from < SLICE) return
      await rest()
      from = performance.now()
    }
    if (unsaved.lists) {
      unsaved.lists = false
      const lists = await flatten(document, breathe)
      const { objects, keys, groups, scaled } = lists
      this.send({ type: 'lists', lists }, [objects.ids, objects.places, objects.category, keys, groups, scaled].map((x) => x.buffer as ArrayBuffer))
      await breathe()
    }
    for (const grid of GRID_NAMES) {
      const blocks = unsaved.blocks[grid]
      for (const index of [...blocks]) {
        // Before it is copied: what changes while this waits is handed over again.
        blocks.delete(index)
        const data = copyCells(grids[grid], blockRect(grids[grid], index))
        this.send({ type: 'block', grid, index, data }, [data.buffer as ArrayBuffer])
        await breathe()
      }
    }
  }

  dispose() {
    this.isGone = true
    this.worker.terminate()
  }
}

/** The objects are never changed in place, so this gives them as they were when it began. */
async function flatten(document: MapDocument, breathe: () => Promise<void>): Promise<MapLists> {
  const list: MapObject[] = [...document.objects.values()]
  const paths = [...document.paths.values()].map(({ key: _, ...path }) => path)
  const logic = packLogic(document.logic.values())
  const old = [...document.old.values()].sort((a, b) => a.key - b.key).map((x) => followed(x, list))
  const { isTouched } = document
  const count = list.length
  const objects: FileObjects = { count, ids: new Uint32Array(count), places: new Float32Array(count * 9), category: new Uint16Array(count), categories: [] }
  const keys = new Uint32Array(count)
  const groups = new Uint32Array(count)
  const scaled = new Uint8Array(count)
  const { ids, places, category, categories } = objects
  const known = new Map<string, number>()
  for (let i = 0; i < count; i++) {
    const object = list[i]
    const { position, rotation, scale } = object
    let index = known.get(object.category)
    if (index === undefined) known.set(object.category, (index = categories.push(object.category) - 1))
    ids[i] = object.prefab
    category[i] = index
    keys[i] = object.key
    groups[i] = object.group ?? 0
    scaled[i] = object.isScaled ? 1 : 0
    const at = i * 9
    for (let k = 0; k < 3; k++) {
      places[at + k] = position[k]
      places[at + 3 + k] = rotation[k]
      places[at + 6 + k] = scale[k]
    }
    if ((i & 1023) === 1023) await breathe()
  }
  return { objects, keys, groups, scaled, paths, logic, old, isTouched }
}
