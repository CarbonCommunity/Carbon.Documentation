import type { BundleFile } from './AssetProtocol'

/**
 * Picking the Rust client's "Bundles" folder. Chromium browsers get the File System Access API (the
 * folder handle is remembered, so the next visit only needs a click to re-grant read access); other
 * browsers fall back to an <input webkitdirectory> picker each visit. Nothing is uploaded anywhere:
 * the files are read locally, on demand, by the asset worker.
 */

const DB_NAME = 'carbon-map-viewer'
const STORE = 'handles'
const HANDLE_KEY = 'bundles'

export interface PickedFolder {
  name: string
  files: BundleFile[]
}

/** Called while a folder is walked: bundle files found so far, and the picked folder's name. */
export type ScanProgress = (found: number, folderName: string) => void

export const supportsDirectoryPicker = typeof window !== 'undefined' && 'showDirectoryPicker' in window

/** Only the files the viewer reads; Bundles also holds thousands of item icons and metadata files. */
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
  const paths = new Set(folder.files.map((f) => f.path.toLowerCase()))
  if (!paths.has('shared/content.bundle') || ![...paths].some((p) => p.endsWith('assetscenemanifest.json'))) {
    return `"${folder.name}" doesn't look like Rust's Bundles folder (expected shared/content.bundle and AssetSceneManifest.json). Pick <Rust install>/Bundles.`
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

async function folderFromHandle(handle: any, onScan?: ScanProgress): Promise<PickedFolder> {
  const files: BundleFile[] = []
  onScan?.(0, handle.name)
  // Picking the Rust install folder works too: only its Bundles subfolder is walked.
  let root = handle
  if (handle.name.toLowerCase() !== 'bundles') {
    root = (await handle.getDirectoryHandle('Bundles').catch(() => null)) ?? handle
  }
  await collect(root, '', files, () => onScan?.(files.length, handle.name))
  return { name: handle.name, files }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function storeHandle(handle: any | null) {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      if (handle) {
        tx.objectStore(STORE).put(handle, HANDLE_KEY)
      } else {
        tx.objectStore(STORE).delete(HANDLE_KEY)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* persistence is a convenience only */
  }
}

async function loadHandle(): Promise<any | null> {
  try {
    const db = await openDb()
    const handle = await new Promise<any>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(HANDLE_KEY)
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
  let name = ''
  for (const file of Array.from(list)) {
    const relative = (file as any).webkitRelativePath || file.name
    name ||= relative.split('/')[0]
    if (isWanted(relative)) {
      files.push({ path: normalize(relative), file })
    }
  }
  return { name, files }
}

export interface RememberedFolder {
  name: string
  /** True when the browser still allows reading without asking. */
  granted: boolean
  /** Re-requests read access (needs a user gesture unless already granted) and lists the files. */
  open(onScan?: ScanProgress): Promise<PickedFolder | null>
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
  }
}

export function forgetFolder() {
  return storeHandle(null)
}
