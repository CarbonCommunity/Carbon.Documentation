import { parseCprf } from './cprf'

export interface OpenedFile {
  name: string
  bytes: Uint8Array<ArrayBuffer>
}

/**
 * The Control Panel leaves a recording in the browser's storage and opens this page. Taken out on the first read.
 * Large recordings don't fit in localStorage and come through IndexedDB.
 */
export async function takeHandover(): Promise<OpenedFile | null> {
  const small = takeFromLocalStorage()
  const large = await takeFromDatabase().catch(() => null)
  return large ?? small
}

function takeFromLocalStorage(): OpenedFile | null {
  try {
    const data = localStorage.getItem('currentProfile')
    const name = localStorage.getItem('currentProfileName')
    localStorage.removeItem('currentProfile')
    localStorage.removeItem('currentProfileName')
    return data ? { name: name || 'From the Control Panel', bytes: Uint8Array.from(atob(data), (char) => char.charCodeAt(0)) } : null
  } catch {
    return null
  }
}

function takeFromDatabase() {
  return new Promise<OpenedFile | null>((resolve, reject) => {
    const opening = indexedDB.open('carbon-profiles')
    // Runs when this page is the first to open it. The Control Panel expects the store to be there.
    opening.onupgradeneeded = () => opening.result.createObjectStore('pending')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const database = opening.result
      const finish = (file: OpenedFile | null) => {
        database.close()
        resolve(file)
      }
      if (!database.objectStoreNames.contains('pending')) return finish(null)

      const change = database.transaction('pending', 'readwrite')
      const store = change.objectStore('pending')
      const reading = store.get('latest')
      reading.onsuccess = () => store.delete('latest')
      change.onabort = () => {
        database.close()
        reject(change.error)
      }
      change.oncomplete = () => {
        const found = reading.result as { name?: string; bytes?: ArrayBuffer | Uint8Array } | undefined
        finish(found?.bytes ? { name: found.name || 'From the Control Panel', bytes: new Uint8Array(found.bytes) } : null)
      }
    }
  })
}

export async function openFile(file: File) {
  return { name: file.name, recording: await parseCprf(new Uint8Array(await file.arrayBuffer())) }
}
