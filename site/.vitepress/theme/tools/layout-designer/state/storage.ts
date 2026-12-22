import { ref, shallowRef, watch, type Ref } from 'vue'

export type SaveState = 'saved' | 'saving' | 'failed'

/** Whether the work on screen is in the browser's storage. */
export const saveState = ref<SaveState>('saved')
export const saveError = shallowRef('')

/** Null when there is nothing under the key. Throws when what is there can't be read. */
export function readJson<T>(key: string, store: Storage = localStorage): T | null {
  const raw = store.getItem(key)
  return raw === null ? null : (JSON.parse(raw) as T)
}

export function writeJson(key: string, value: unknown, store: Storage = localStorage): void {
  store.setItem(key, JSON.stringify(value))
}

export function describeStorageError(error: unknown): string {
  return error instanceof DOMException && error.name === 'QuotaExceededError' ? 'Your browser’s storage for this site is full.' : 'Your browser doesn’t let this site store anything.'
}

/** A setting that remembers itself. One that can't be stored lasts until the page closes. */
export function stored<T>(key: string, fallback: T): Ref<T> {
  let start = fallback
  try {
    start = readJson<T>(key) ?? fallback
  } catch {
    start = fallback
  }
  const value = ref(start) as Ref<T>
  watch(
    value,
    (next) => {
      try {
        writeJson(key, next)
      } catch {
        // Only a preference. The save state speaks up for the layouts themselves.
      }
    },
    { deep: true }
  )
  return value
}
