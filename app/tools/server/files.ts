import type { Reader, ServerConnection } from './types'

/** Files of the server. Only its owner gets answers. Paths are relative to the server's folder, with slashes, and '' is that folder itself. Those of Carbon's folders outside of it are whole paths on the machine. */

/** In the order of the server's FileKinds. `closed` ones hold the keys of the panel, `link` ones lead somewhere else. */
export const FILE_KINDS = ['folder', 'text', 'binary', 'link', 'closed'] as const
export type FileKind = (typeof FILE_KINDS)[number]

export interface FileEntry {
  name: string
  path: string
  /** `text` goes by the name. Whether it really is shows when it opens. */
  kind: FileKind
  /** Bytes. */
  size: number
  /** Unix milliseconds. */
  modified: number
}

/** Carbon's folders, in the order of the server's CarbonFolders. */
export const FILE_PLACES = ['carbon', 'settings', 'plugins', 'configs', 'data', 'modifiers', 'modules', 'extensions', 'lang', 'logs', 'profiles', 'harmony'] as const
export type FilePlaceKind = (typeof FILE_PLACES)[number]

/** Where one of them is. Switches like -carbon.scriptdir can put it anywhere. */
export interface FilePlace {
  kind: FilePlaceKind
  path: string
  /** Not inside of the server's folder or another place, so it has to be shown on its own. */
  isStart: boolean
}

export interface FileFacts {
  size: number
  modified: number
}

export interface FileText extends FileFacts {
  text: string
  /** Changes with the content. Empty for the end of a large file. */
  version: string
  encoding: string
  /** Only the end of it, because it is too large. */
  isCut: boolean
  canSave: boolean
}

/** The server's limit for a file that opens whole. */
export const MAX_FILE_SIZE = 5 * 1024 * 1024
/** How long its text may be in UTF-8. A file in another encoding can be smaller than that. */
const MAX_TEXT = 7.5 * 1024 * 1024
/** Through the relay and a slow line. */
const TIMEOUT = 120_000

/** Someone else, or the server, changed the file since it was loaded. */
export class ChangedOnServer extends Error {}

const read = (r: Reader) => {
  const problem = r.string()
  if (problem) throw new Error(problem)
}
const facts = (r: Reader): FileFacts => ({ size: Number(r.int64()), modified: Number(r.int64()) })
const encoder = new TextEncoder()

/** `places` only comes with the server's own folder, and is null from servers that don't say. */
export const listFiles = (server: ServerConnection, folder: string) =>
  server.call(
    'FileList',
    (r) => {
      read(r)
      const isCut = r.bool()
      const entries = Array.from({ length: r.int32() }, (): FileEntry => {
        const name = r.string()
        return { name, path: folder ? `${folder}/${name}` : name, kind: FILE_KINDS[r.int32()] ?? 'closed', ...facts(r) }
      })
      const places = r.remaining ? Array.from({ length: r.int32() }, () => ({ kind: FILE_PLACES[r.int32()], path: r.string(), isStart: r.bool() })) : null
      // A newer server can have places this page doesn't know.
      return { entries, isCut, places: places?.filter((x): x is FilePlace => !!x.kind) ?? null }
    },
    (w) => w.string(folder)
  )

export const fileState = (server: ServerConnection, path: string) =>
  server.call('FileState', (r) => (read(r), facts(r)), (w) => w.string(path))

export const readFile = (server: ServerConnection, path: string) =>
  server.call(
    'FileRead',
    (r): FileText => {
      read(r)
      return { ...facts(r), version: r.string(), encoding: r.string(), isCut: r.bool(), canSave: r.bool(), text: r.string() }
    },
    (w) => w.string(path),
    TIMEOUT
  )

/** Without a version it replaces whatever is there now. */
export function saveFile(server: ServerConnection, path: string, text: string, version: string | null) {
  const size = encoder.encode(text).length
  if (size > MAX_TEXT) return Promise.reject(new Error(`This is too large to save here. At most ${MAX_FILE_SIZE / 1024 / 1024} MB work.`))
  return server.call(
    'FileSave',
    (r) => {
      const problem = r.string()
      if (r.bool()) throw new ChangedOnServer(problem)
      if (problem) throw new Error(problem)
      return { version: r.string(), ...facts(r) }
    },
    (w) => {
      w.string(path)
      w.string(version ?? '')
      w.bool(version === null)
      // So the server notices when not all of it arrives.
      w.int32(size)
      w.string(text)
    },
    TIMEOUT
  )
}

/** An empty text file or a folder. Gives its path. */
export const createFile = (server: ServerConnection, folder: string, name: string, isFolder: boolean) =>
  server.call('FileCreate', (r) => (read(r), r.string()), (w) => (w.string(folder), w.string(name), w.bool(isFolder)))

/** Another folder, another name or both. Never replaces anything. Gives the new path. */
export const moveFile = (server: ServerConnection, path: string, folder: string, name: string) =>
  server.call('FileMove', (r) => (read(r), r.string()), (w) => (w.string(path), w.string(folder), w.string(name)))

/** For good. A folder goes with everything in it. */
export const deleteFile = (server: ServerConnection, path: string) =>
  server.call('FileDelete', read, (w) => w.string(path), TIMEOUT)
