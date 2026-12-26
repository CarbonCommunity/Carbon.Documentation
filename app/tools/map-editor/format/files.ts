import type { PrefabStamp } from '../../rust-files/world-rules'
import type { PlacedMonument } from '../generate/world'
import type { LandPicture } from '../terrain/land-picture'
import type { LandOptions } from '../terrain/landscape'
import { MapKeeper } from '../model/keeper'
import type { FileReply, FileRequest, FillWorld, MakingProgress } from './worker'
import type { WorldFile } from './world-file'

/** A map, and the worker that keeps a copy of it. */
export interface OpenedMap extends WorldFile {
  keeper: MapKeeper
  /** Somebody's own monuments among its objects, when it was just made with them. */
  placed?: PlacedMonument[]
}

/** Reading and making maps, all of it beside the page so that keeps moving. */
function run(request: FileRequest, onProgress?: (progress: MakingProgress) => void, stampOf?: (path: string) => Promise<PrefabStamp | null>, signal?: AbortSignal) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'map-file' })
  return new Promise<OpenedMap>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FileReply>) => {
      if (data.type === 'progress') onProgress?.(data)
      else if (data.type === 'stamp') void stampOf!(data.path).catch(() => null).then((stamp) => worker.postMessage({ type: 'stamp', stamp } satisfies FileRequest))
      else if (data.type === 'error') reject(new Error(data.message))
      else if (data.type === 'world') resolve({ ...data.world, keeper: new MapKeeper(worker), placed: data.placed })
    }
    worker.onerror = (event) => reject(new Error(event.message || 'There wasn’t enough memory for this map.'))
    signal?.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')))
    worker.postMessage(request)
  }).catch((ex) => {
    worker.terminate()
    throw ex
  })
}

export const readFile = (file: Blob, onProgress?: (progress: MakingProgress) => void) => run({ type: 'read', file }, onProgress)
export const reopenVersion = (version: number, onProgress?: (progress: MakingProgress) => void) => run({ type: 'reopen', version }, onProgress)

/** What filled land needs besides its land: the game's rules, and what its monuments do to the land. */
export interface WorldSource extends FillWorld {
  stampOf: (path: string) => Promise<PrefabStamp | null>
}
export const createFile = (options: LandOptions, onProgress: (progress: MakingProgress) => void, world?: WorldSource, signal?: AbortSignal) =>
  run({ type: 'create', options, world: world && { parts: world.parts, rules: world.rules, customs: world.customs } }, onProgress, world?.stampOf, signal)

/** For a map that comes from somewhere else than the ones above. */
export async function withKeeper(world: WorldFile): Promise<OpenedMap> {
  const keeper = new MapKeeper(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'map-file' }))
  await keeper.take(world)
  return { ...world, keeper }
}

/** Draws land over and over while its settings change. What is asked last comes last, and what it overtook never does. */
export class LandPainter {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'land-picture' })
  private isBusy = false
  private readonly waiting = new Map<string, { options: LandOptions; cells: number }>()

  constructor(private readonly onPicture: (picture: LandPicture, id: string) => void) {}

  ask(id: string, options: LandOptions, cells: number) {
    this.waiting.delete(id)
    this.waiting.set(id, { options: { ...options }, cells })
    if (!this.isBusy) this.next()
  }

  private next() {
    const first = this.waiting.entries().next().value
    this.isBusy = !!first
    if (!first) return
    const [id, wanted] = first
    this.waiting.delete(id)
    this.worker.onmessage = ({ data }: MessageEvent<FileReply>) => {
      if (data.type === 'picture') this.onPicture(data.picture, id)
      this.next()
    }
    this.worker.postMessage({ type: 'picture', ...wanted } satisfies FileRequest)
  }

  dispose() {
    this.waiting.clear()
    this.worker.terminate()
  }
}
