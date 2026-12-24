import type { HeightPicture } from '../terrain/height-files'
import type { HeightRange } from '../terrain/height-map'
import type { HeightTask } from '../terrain/height-worker'

/** Large pictures take a few seconds, so it all happens next to the page. */
function run<T>(task: HeightTask) {
  const worker = new Worker(new URL('../terrain/height-worker.ts', import.meta.url), { type: 'module', name: 'heights' })
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<{ result?: T; problem?: string }>) => (data.problem === undefined ? resolve(data.result as T) : reject(new Error(data.problem)))
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage(task)
  }).finally(() => worker.terminate())
}

export const readHeights = (file: File) => run<HeightPicture>({ kind: 'read', file })
export const fitHeights = (picture: HeightPicture, res: number, range: HeightRange) => run<Int16Array>({ kind: 'fit', picture, res, range })
export const writeHeights = (data: Int16Array, res: number, isRaw: boolean) => run<Blob>({ kind: 'write', data, res, isRaw })
