import type { BundleFile } from './protocol'

/**
 * What was read out of the game, kept in the browser's database for the next time: a big monument has thousands of
 * small objects all over the files, which takes seconds to gather. Textures aren't in here, as the game's files have them
 * ready to use.
 *
 * Everything is kept under a version, made of the game's files and the code that reads them, so an update of either starts afresh.
 */

const NAME = 'carbon-prepared'
const VALUES = 'values'
const VERSIONS = 'versions'
/** The game, and its staging branch. */
const MOST_VERSIONS = 2
/** With this much of the disk in use by the page, the copies of maps included, nothing more is kept. */
const MOST_BYTES = 4 * 1024 ** 3
/** Written together, after this long (ms). */
const WRITE_WAIT = 700
const WRITE_MOST = 200

/** Different for every version of the game. */
export async function fingerprintOf(files: BundleFile[]) {
  const list = files.map(({ path, file }) => `${path}|${file.size}|${file.lastModified}`).sort()
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list.join('\n')))
  return [...new Uint8Array(hash, 0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const everythingOf = (version: string) => IDBKeyRange.bound(`${version}/`, `${version}/\uffff`)

export class PreparedStore {
  private waiting = new Map<string, unknown>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private isFull = false

  private constructor(
    private readonly db: IDBDatabase,
    private readonly version: string
  ) {}

  /** Null where nothing can be kept, as in some private windows. */
  static async open(files: BundleFile[], code: string): Promise<PreparedStore | null> {
    try {
      const request = indexedDB.open(NAME, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(VALUES)
        request.result.createObjectStore(VERSIONS)
      }
      const [db, print] = await Promise.all([done(request), fingerprintOf(files)])
      const store = new PreparedStore(db, `${print}-${code}`)
      void store.tidy().catch(() => {})
      return store
    } catch {
      return null
    }
  }

  /** Undefined when it isn't there. */
  async get(key: string): Promise<unknown> {
    if (this.waiting.has(key)) return this.waiting.get(key)
    try {
      return await done(this.db.transaction(VALUES).objectStore(VALUES).get(`${this.version}/${key}`))
    } catch {
      return undefined
    }
  }

  /** The value must not change after this. */
  put(key: string, value: unknown) {
    if (this.isFull) return
    this.waiting.set(key, value)
    this.timer ??= setTimeout(() => void this.write(), WRITE_WAIT)
  }

  private async write() {
    const all = [...this.waiting].slice(0, WRITE_MOST)
    try {
      const { usage = 0 } = await navigator.storage.estimate()
      this.isFull = usage > MOST_BYTES
      if (!this.isFull) {
        // Losing the last ones to a power cut costs nothing but reading them again.
        const writing = this.db.transaction(VALUES, 'readwrite', { durability: 'relaxed' })
        for (const [key, value] of all) writing.objectStore(VALUES).put(value, `${this.version}/${key}`)
        await new Promise<void>((resolve, reject) => {
          writing.oncomplete = () => resolve()
          writing.onerror = writing.onabort = () => reject(writing.error)
        })
      }
    } catch {
      // No room on the disk, most likely.
      this.isFull = true
    }
    for (const [key, value] of all) if (this.waiting.get(key) === value) this.waiting.delete(key)
    if (this.isFull) this.waiting.clear()
    this.timer = this.waiting.size ? setTimeout(() => void this.write(), 0) : undefined
  }

  /** Lets go of the versions that weren't used for the longest time. */
  private async tidy() {
    const versions = this.db.transaction(VERSIONS, 'readwrite').objectStore(VERSIONS)
    versions.put(Date.now(), this.version)
    const [names, times] = await Promise.all([done(versions.getAllKeys()), done(versions.getAll())])
    const old = names.map((name, i) => ({ name: String(name), time: times[i] as number })).sort((a, b) => b.time - a.time).slice(MOST_VERSIONS)
    if (!old.length) return
    const writing = this.db.transaction([VALUES, VERSIONS], 'readwrite')
    for (const { name } of old) {
      writing.objectStore(VALUES).delete(everythingOf(name))
      writing.objectStore(VERSIONS).delete(name)
    }
  }
}
