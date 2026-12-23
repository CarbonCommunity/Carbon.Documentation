import type { LandPicture } from '../terrain/land-picture'
import type { LandOptions } from '../terrain/landscape'
import type { FileReply, FileRequest } from './worker'
import type { WorldFile } from './world-file'

/** Reading, writing and making maps, all of it beside the page so that keeps moving. */
function run(request: FileRequest, onProgress?: (part: number) => void) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'map-file' })
  return new Promise<FileReply>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FileReply>) => {
      if (data.type === 'progress') onProgress?.(data.part)
      else if (data.type === 'error') reject(new Error(data.message))
      else resolve(data)
    }
    worker.onerror = (event) => reject(new Error(event.message || 'There wasn’t enough memory for this map.'))
    worker.postMessage(request)
  }).finally(() => worker.terminate())
}

const worldOf = async (reply: Promise<FileReply>) => ((await reply) as { world: WorldFile }).world

export const readFile = (file: Blob) => worldOf(run({ type: 'read', file }))
export const createFile = (options: LandOptions, onProgress: (part: number) => void) => worldOf(run({ type: 'create', options }, onProgress))
export const writeFile = async (world: WorldFile) => ((await run({ type: 'write', world })) as { file: Blob }).file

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
