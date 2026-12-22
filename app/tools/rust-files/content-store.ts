import type { ContentStore } from './ferrite/pack'
import type { BundleFile, ContentFolder } from './protocol'
import { BlobSource } from './unity/source'

/** Finds a Ferrite client's files by path, wherever they were picked from. */
export function storeOf(folder: ContentFolder | undefined): ContentStore {
  if (!folder) {
    return async () => null
  }
  if (Array.isArray(folder)) {
    const files = new Map(folder.map((x: BundleFile) => [x.path, x.file]))
    return async (path) => {
      const file = files.get(path)
      return file ? new BlobSource(path, file) : null
    }
  }
  const folders = new Map<string, Promise<FileSystemDirectoryHandle>>([['', Promise.resolve(folder)]])
  const folderAt = (path: string): Promise<FileSystemDirectoryHandle> => {
    let pending = folders.get(path)
    if (!pending) {
      const cut = path.lastIndexOf('/')
      pending = folderAt(path.slice(0, Math.max(0, cut))).then((x) => x.getDirectoryHandle(path.slice(cut + 1)))
      folders.set(path, pending)
    }
    return pending
  }
  return async (path) => {
    const cut = path.lastIndexOf('/')
    try {
      const handle = await (await folderAt(path.slice(0, cut))).getFileHandle(path.slice(cut + 1))
      return new BlobSource(path, await handle.getFile())
    } catch (ex) {
      if (ex instanceof DOMException && ex.name === 'NotFoundError') {
        return null
      }
      throw ex
    }
  }
}
