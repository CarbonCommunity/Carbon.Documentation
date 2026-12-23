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
