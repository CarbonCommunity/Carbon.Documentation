export const PROFILER_PAGE = '/tools/profiler-panel/'

const [DATA_KEY, NAME_KEY] = ['currentProfile', 'currentProfileName']

/** Leaves a recording where the Profiler page looks for one when it opens. */
export async function handOver(name: string, file: Uint8Array) {
  try {
    let text = ''
    // One call per piece: a whole recording is more arguments than a call can take.
    for (let i = 0; i < file.length; i += 8192) text += String.fromCharCode(...file.subarray(i, i + 8192))
    localStorage.setItem(DATA_KEY, btoa(text))
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // Browsers keep about 5 MB there. Larger ones go into a database.
    localStorage.removeItem(DATA_KEY)
    localStorage.removeItem(NAME_KEY)
    await store({ name, bytes: file })
    return
  }
  // An older one there would be opened instead.
  await store(null).catch(() => {})
}

function store(value: { name: string; bytes: Uint8Array } | null) {
  return new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open('carbon-profiles')
    opening.onupgradeneeded = () => opening.result.createObjectStore('pending')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const database = opening.result
      const change = database.transaction('pending', 'readwrite')
      if (value) change.objectStore('pending').put(value, 'latest')
      else change.objectStore('pending').delete('latest')
      change.oncomplete = () => {
        database.close()
        resolve()
      }
      change.onabort = () => {
        database.close()
        reject(change.error)
      }
    }
  })
}
