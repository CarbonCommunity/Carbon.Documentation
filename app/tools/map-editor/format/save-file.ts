import type { PackCrew } from './pack-crew'
import { type WorldFile, writeWorld } from './world-file'

/** A file someone picked, as browsers give it. */
export interface FileHandle {
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}

/** Written this many bytes at a time: a disk likes a few large parts better than many small ones. */
const PART = 8 * 1024 * 1024
const TYPE = { type: 'application/octet-stream' }

/** Writes a map into its file, or makes a file of it to download. The old file stays as it is until the new one is all there. */
export async function writeTo(to: FileHandle | null, world: WorldFile, crew: PackCrew, onProgress: (size: number) => void): Promise<{ size: number; file?: Blob; time?: number }> {
  let parts: Uint8Array[] = []
  let waiting = 0
  let size = 0
  const stream = await to?.createWritable()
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
  return { size, time: (await to!.getFile()).lastModified }
}
