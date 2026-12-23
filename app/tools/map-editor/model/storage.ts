/** Keeps things in the browser between visits. Maps are far too large for localStorage. */
const NAME = 'carbon-map-editor'
const STORE = 'kept'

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

/** All or nothing: a map kept by half would be worse than none. */
export async function keepAll(entries: [key: string, value: unknown][], remove: string[] = []) {
  const db = await open()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    for (const [key, value] of entries) store.put(value, key)
    for (const key of remove) store.delete(key)
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

export const keep = (key: string, value: unknown) => keepAll([[key, value]])

export async function kept<T>(key: string): Promise<T | null> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(key)
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error)
  })
}
