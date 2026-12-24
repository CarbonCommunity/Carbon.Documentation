const NAME = 'carbon-thumbnails'
const STORE = 'pictures'
/** Goes up when pictures are drawn differently, so the old ones are made again. */
const LOOK = 1
/** Pictures are written together, this many milliseconds after the first of them. */
const DELAY = 400

/** Pictures that were made before, for as long as the game's files stay the same. Without room for them they are just made again. */
export class KeptPictures {
  private readonly db: Promise<IDBDatabase | null>
  private readonly fresh = new Map<string, Blob | null>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(game: Promise<string>) {
    this.db = open(game).catch(() => null)
  }

  /** Null for what is known to have nothing to show, undefined for what wasn't made yet. */
  async get(key: string): Promise<Blob | null | undefined> {
    const db = await this.db
    if (!db) return undefined
    return new Promise((resolve) => {
      try {
        const request = db.transaction(STORE).objectStore(STORE).get(key)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(undefined)
      } catch {
        resolve(undefined)
      }
    })
  }

  set(key: string, picture: Blob | null) {
    this.fresh.set(key, picture)
    this.timer ??= setTimeout(() => void this.write(), DELAY)
  }

  private async write() {
    clearTimeout(this.timer)
    this.timer = undefined
    const entries = [...this.fresh]
    this.fresh.clear()
    const db = await this.db
    if (!db || !entries.length) return
    try {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
      for (const [key, picture] of entries) store.put(picture, key)
    } catch {
      // They are made again next time.
    }
  }

  /** Writes what is left and closes. */
  dispose() {
    void this.write().then(async () => (await this.db)?.close())
  }
}

/** Empties it first when the pictures in it are of another version of the game. */
async function open(game: Promise<string>): Promise<IDBDatabase> {
  const version = `${LOOK}|${await game}`
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    const request = store.get('version')
    request.onsuccess = () => {
      if (request.result === version) return
      store.clear()
      store.put(version, 'version')
    }
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
  return db
}
