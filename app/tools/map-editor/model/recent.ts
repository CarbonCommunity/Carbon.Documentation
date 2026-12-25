import { shallowRef } from 'vue'
import type { LandPicture } from '../terrain/land-picture'
import { tinyPicture } from '../ui/tiny-land'
import { keep, keepAll, kept } from './storage'

/** Map files opened or saved before, so the start screen can open them again. Apart from the open map, which draft.ts keeps. */
const NAME = 'carbon-map-editor-recent'
const STORE = 'maps'
/** What the open map looked like last. */
const LAST = 'last'
const MOST = 6

export interface MapHandle {
  name: string
  getFile(): Promise<File>
  isSameEntry?(other: unknown): Promise<boolean>
  queryPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

export interface RecentMap {
  key: string
  name: string
  size: number
  objects: number
  time: number
  picture: Blob | null
  handle: MapHandle
}

let opening: Promise<IDBDatabase> | null = null
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      opening = null
      reject(request.error)
    }
  })
  return opening
}

async function ask<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Newest first. Nothing in browsers that can't keep files. */
export async function recentMaps(): Promise<RecentMap[]> {
  try {
    const all = await ask<unknown[]>('readonly', (store) => store.getAll())
    return all.filter((x): x is RecentMap => !!(x as RecentMap).handle).sort((a, b) => b.time - a.time)
  } catch {
    return []
  }
}

export const forgetMap = (key: string) => Promise.all([ask('readwrite', (store) => store.delete(key)), keepAll([], [landKey(key)])]).catch(() => {})

/** The land of a map, for the island on the start screen. Too large to read with the list of maps. */
export interface KeptLand {
  picture: LandPicture
  size: number
}
const landKey = (key: string) => `land-${key}`
export const landOf = (key: string) => kept<KeptLand>(landKey(key)).catch(() => null)

/** Remembers a file, or that it was used again. */
export async function rememberMap(handle: MapHandle, map: { name: string; size: number; objects: number }, land: LandPicture | null) {
  try {
    const all = await recentMaps()
    let same: RecentMap | undefined
    for (const x of all) if (!same && (await x.handle.isSameEntry?.(handle))) same = x
    const picture = (land && (await tinyPicture(land, map.size))) ?? same?.picture ?? null
    const key = same?.key ?? crypto.randomUUID()
    await ask('readwrite', (store) => store.put({ ...map, key, time: Date.now(), picture, handle } satisfies RecentMap, key))
    if (land) await keep(landKey(key), { picture: land, size: map.size } satisfies KeptLand)
    for (const x of all.filter((x) => x !== same).slice(MOST - 1)) await forgetMap(x.key)
  } catch {
    // Only a convenience: without storage, or for a file that can't be kept, there is one less to pick from.
  }
}

/** The picture of the map that is open, or was when the page closed. */
export const lastPicture = shallowRef<Blob | null>(null)

export async function loadLastPicture() {
  lastPicture.value ??= (await ask<Blob | undefined>('readonly', (store) => store.get(LAST)).catch(() => undefined)) ?? null
}

export async function keepLastPicture(land: LandPicture, size: number) {
  const picture = await tinyPicture(land, size)
  if (!picture) return
  lastPicture.value = picture
  await ask('readwrite', (store) => store.put(picture, LAST)).catch(() => {})
}

/** The land of the map that is open, or was when the page closed. */
export const lastLand = shallowRef<KeptLand | null>(null)

export async function loadLastLand() {
  lastLand.value ??= await landOf(LAST)
}

export async function keepLastLand(picture: LandPicture, size: number) {
  lastLand.value = { picture, size }
  await keep(landKey(LAST), lastLand.value).catch(() => {})
}
