import { CONTENT_PACK, KIND_FOLDERS } from './ferrite/pack'
import type { BundleFile, ContentFolder } from './protocol'

/**
 * Picking the Rust client's "Bundles" folder, or a Ferrite client's "data/content". Chromium browsers get the File System Access API (the
 * folder handle is remembered, so the next visit only needs a click to re-grant read access); other
 * browsers, and folders Chromium refuses such as those in Program Files, use an <input webkitdirectory> picker each visit. Nothing is uploaded anywhere:
 * the files are read locally, on demand, by the asset worker.
 */

const DB_NAME = 'carbon-map-viewer'
const STORE = 'handles'
type HandleKey = 'bundles' | 'skins'

export interface PickedFolder {
  name: string
  files: BundleFile[]
  /** Only for a Ferrite client. */
  store?: ContentFolder
  icons: IconFolder | null
}

/**
 * Where the pictures of the game's items are. Rust has each as a file of its own, by the item's short name, so they can be
 * seen without opening the bundles. Ferrite's are in its pack.
 */
export type IconFolder = FileSystemDirectoryHandle | Map<string, File> | 'pack'

/** Called while a folder is walked: bundle files found so far, and the picked folder's name. */
export type ScanProgress = (found: number, folderName: string) => void

export const supportsDirectoryPicker = typeof window !== 'undefined' && 'showDirectoryPicker' in window

/** Only the files the workers read; Bundles also holds thousands of item icons and metadata files. */
function isWanted(path: string) {
  const lower = path.toLowerCase()
  return lower.endsWith('.bundle') || lower.endsWith('assetscenemanifest.json')
}

/** Paths relative to the Bundles folder, even when a parent (e.g. the Rust install folder) was picked. */
function normalize(path: string) {
  const parts = path.replace(/\\/g, '/').split('/')
  const index = parts.findIndex((p) => p.toLowerCase() === 'bundles')
  return (index >= 0 ? parts.slice(index + 1) : parts).join('/')
}

export function validate(folder: PickedFolder): string | null {
  if (folder.store) {
    return null
  }
  const paths = new Set(folder.files.map((f) => f.path.toLowerCase()))
  if (!paths.has('shared/content.bundle') || ![...paths].some((p) => p.endsWith('assetscenemanifest.json'))) {
    return `“${folder.name}” doesn’t have Rust’s files. Pick the folder Rust is installed in, or the one named Bundles inside it.`
  }
  return null
}

async function collect(handle: any, prefix: string, out: BundleFile[], onFile: () => void) {
  for await (const entry of handle.values()) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.kind === 'directory') {
      // Rust's Bundles folder is shallow; skip the deep icon/metadata trees early.
      if (prefix.split('/').length < 4) {
        await collect(entry, path, out, onFile)
      }
    } else if (isWanted(entry.name)) {
      out.push({ path: normalize(path), file: await entry.getFile() })
      onFile()
    }
  }
}

/** The folder a Ferrite client keeps its content in, when that is what was picked or it is inside. */
async function ferriteContent(picked: FileSystemDirectoryHandle): Promise<{ pack: File; content: FileSystemDirectoryHandle } | null> {
  for (const path of [[], ['content'], ['data', 'content']]) {
    try {
      let content = picked
      for (const name of path) {
        content = await content.getDirectoryHandle(name)
      }
      const pack = await content.getFileHandle(CONTENT_PACK)
      await content.getDirectoryHandle('store')
      return { pack: await pack.getFile(), content }
    } catch {
      /* not this one */
    }
  }
  return null
}

const STORE_FOLDERS = new Set(['blobs', ...Object.values(KIND_FOLDERS)])

/** The same out of a list of files, by their path in the picked folder. */
function ferriteFiles(list: BundleFile[]): Pick<PickedFolder, 'files' | 'store'> | null {
  const pack = list.find((x) => x.path.split('/').pop()!.toLowerCase() === CONTENT_PACK)
  if (!pack) {
    return null
  }
  const prefix = pack.path.slice(0, -CONTENT_PACK.length)
  const store: BundleFile[] = []
  for (const { path, file } of list) {
    if (path.startsWith(`${prefix}store/`) && STORE_FOLDERS.has(path.slice(prefix.length).split('/')[1])) {
      store.push({ path: path.slice(prefix.length), file })
    }
  }
  return store.length ? { files: [{ path: CONTENT_PACK, file: pack.file }], store } : null
}

const iconsIn = (bundles: FileSystemDirectoryHandle): Promise<IconFolder | null> => bundles.getDirectoryHandle('items').catch(() => null)

async function folderFromHandle(handle: any, onScan?: ScanProgress): Promise<PickedFolder> {
  const files: BundleFile[] = []
  onScan?.(0, handle.name)
  // Picking the Rust install folder works too: only its Bundles subfolder is walked.
  let root = handle
  if (handle.name.toLowerCase() !== 'bundles') {
    root = await handle.getDirectoryHandle('Bundles').catch(() => null)
    const ferrite = root ? null : await ferriteContent(handle)
    if (ferrite) {
      return { name: handle.name, files: [{ path: CONTENT_PACK, file: ferrite.pack }], store: ferrite.content, icons: 'pack' }
    }
  }
  await collect(root ?? handle, '', files, () => onScan?.(files.length, handle.name))
  return { name: handle.name, files, icons: await iconsIn(root ?? handle) }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function storeHandle(handle: any | null, key: HandleKey = 'bundles') {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      if (handle) {
        tx.objectStore(STORE).put(handle, key)
      } else {
        tx.objectStore(STORE).delete(key)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* persistence is a convenience only */
  }
}

export async function loadHandle(key: HandleKey = 'bundles'): Promise<any | null> {
  try {
    const db = await openDb()
    const handle = await new Promise<any>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      request.onsuccess = () => resolve(request.result ?? null)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return handle
  } catch {
    return null
  }
}

/** Opens the system folder picker (File System Access API). Throws AbortError if cancelled. */
export async function pickWithDirectoryPicker(onScan?: ScanProgress): Promise<PickedFolder> {
  const handle = await (window as any).showDirectoryPicker({ id: 'rust-bundles', mode: 'read' })
  const folder = await folderFromHandle(handle, onScan)
  if (!validate(folder)) {
    await storeHandle(handle)
  }
  return folder
}

/** Files from an <input type="file" webkitdirectory> change event. */
export function folderFromFileList(list: FileList): PickedFolder {
  const files: BundleFile[] = []
  const all: BundleFile[] = []
  const icons = new Map<string, File>()
  let name = ''
  for (const file of Array.from(list)) {
    const relative = (file as any).webkitRelativePath || file.name
    name ||= relative.split('/')[0]
    all.push({ path: relative, file })
    if (isWanted(relative)) {
      files.push({ path: normalize(relative), file })
    }
    const icon = /^items\/([^/]+\.png)$/i.exec(normalize(relative))?.[1]
    if (icon) icons.set(icon, file)
  }
  const ferrite = files.length ? null : ferriteFiles(all)
  return ferrite ? { name, ...ferrite, icons: 'pack' } : { name, files, icons: icons.size ? icons : null }
}

export interface RememberedFolder {
  name: string
  /** True when the browser still allows reading without asking. */
  granted: boolean
  /** Re-requests read access (needs a user gesture unless already granted) and lists the files. */
  open(onScan?: ScanProgress): Promise<PickedFolder | null>
  /** Only once it is granted. Doesn't list the files. */
  icons(): Promise<IconFolder | null>
}

/** The folder picked on a previous visit, if the browser kept its handle. */
export async function rememberedFolder(): Promise<RememberedFolder | null> {
  if (!supportsDirectoryPicker) {
    return null
  }
  const handle = await loadHandle()
  if (!handle) {
    return null
  }
  const state = await handle.queryPermission?.({ mode: 'read' })
  return {
    name: handle.name,
    granted: state === 'granted',
    async open(onScan?: ScanProgress) {
      const permission = state === 'granted' ? 'granted' : await handle.requestPermission?.({ mode: 'read' })
      if (permission !== 'granted') {
        return null
      }
      try {
        return await folderFromHandle(handle, onScan)
      } catch {
        await storeHandle(null)
        return null
      }
    },
    async icons() {
      const bundles = handle.name.toLowerCase() === 'bundles' ? handle : await handle.getDirectoryHandle('Bundles').catch(() => null)
      if (bundles) return iconsIn(bundles)
      return (await ferriteContent(handle)) ? 'pack' : null
    },
  }
}

export function forgetFolder() {
  return storeHandle(null)
}
