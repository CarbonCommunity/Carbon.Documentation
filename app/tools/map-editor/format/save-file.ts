import { type FileHandle, timeOf, writeHandle } from './file-handle'
import type { PackCrew } from './pack-crew'
import { type WorldFile, writeWorld } from './world-file'

/** Written this many bytes at a time: a disk likes a few large parts better than many small ones. */
const PART = 8 * 1024 * 1024
const TYPE = { type: 'application/octet-stream' }

/** Writes a map into its file, or makes a file of it to download. The old file stays as it is until the new one is all there. */
export async function writeTo(to: FileHandle | null, world: WorldFile, crew: PackCrew, onProgress: (size: number) => void): Promise<{ size: number; file?: Blob; time?: number }> {
  let parts: Uint8Array[] = []
  let waiting = 0
  let size = 0
  const stream = to && (await writeHandle(to))
  const flush = async () => {
    const part = new Blob(parts as BlobPart[], TYPE)
    parts = []
    waiting = 0
    await stream!.write(part)
  }
  try {
    await writeWorld(world, crew, async (more, from) => {
      for (const x of more) {
        parts.push(x)
        waiting += x.length
        size += x.length
      }
      if (stream && waiting > PART) await flush()
      onProgress(from)
    })
    if (!stream) return { size, file: new Blob(parts as BlobPart[], TYPE) }
    await flush()
    await stream.close()
  } catch (ex) {
    await stream?.abort().catch(() => {})
    throw ex
  }
  return { size, time: await timeOf(to!) }
}
