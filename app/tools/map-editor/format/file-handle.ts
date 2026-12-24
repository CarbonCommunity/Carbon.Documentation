/** A file someone picked, as browsers give it. */
interface PickedFile {
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}

/** A file that was opened with the Windows app, by a double click for example. Pages get no handle for those, so the app reads and writes them. */
export interface AppFile {
  isInApp: true
  id: string
  name: string
}

/** Where a map is saved to. Workers and the browser's storage take both. */
export type FileHandle = PickedFile | AppFile

const addressOf = ({ id }: AppFile) => `/files/${id}`
const timeIn = (response: Response) => Number(response.headers.get('X-Time'))

async function ask(file: AppFile, options?: RequestInit) {
  const response = await fetch(addressOf(file), options)
  if (response.ok) return response
  throw new Error((await response.text()) || `${file.name} isn’t there anymore.`)
}

export async function readHandle(handle: FileHandle): Promise<File> {
  if (!('isInApp' in handle)) return handle.getFile()
  const response = await ask(handle)
  return new File([await response.blob()], handle.name, { lastModified: timeIn(response) })
}

/** When the file was written last. */
export async function timeOf(handle: FileHandle) {
  return 'isInApp' in handle ? timeIn(await ask(handle, { method: 'HEAD' })) : (await handle.getFile()).lastModified
}

/** After a reload browsers ask once more. */
export async function mayWrite(handle: FileHandle) {
  return 'isInApp' in handle || !handle.requestPermission || (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
}

/** The file stays as it is until the stream is closed. */
export async function writeHandle(handle: FileHandle) {
  if (!('isInApp' in handle)) return handle.createWritable()
  const parts: Blob[] = []
  return {
    write: async (data: Blob) => void parts.push(data),
    close: async () => void (await ask(handle, { method: 'PUT', body: new Blob(parts) })),
    abort: async () => void (parts.length = 0),
  }
}
