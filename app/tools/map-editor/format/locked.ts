import { partsOf, SECOND } from '../model/rustedit-data'
import { isCoded } from './old-names'
import type { FileMap } from './world-file'

/** The most a password takes: RustEdit keeps 20 letters of it, of up to four bytes each. */
const LONGEST = 80
/** What RustEdit and RustScape call it. */
export const PASSWORD = /password$/i
const CIPHER = /^[A-Za-z0-9+/=]+$/

const startOf = (data: Uint8Array) => new TextDecoder().decode(data.subarray(0, 64)).trim()

function isLocked(map: FileMap) {
  if (PASSWORD.test(map.name)) return true
  // RustEdit 2 has a list in plain JSON here, or a cipher when the map has a key.
  if (map.name === SECOND) return CIPHER.test(startOf(partsOf(map).get('entities') ?? new Uint8Array()))
  // The number of objects changed, so its name can't be read. All else that RustEdit keeps is XML, which has its name from what is in it.
  return isCoded(map) && map.data.length > 0 && map.data.length <= LONGEST && !startOf(map.data).startsWith('<')
}

export const hasLock = (maps: FileMap[]) => maps.some(isLocked)

/** Whoever made the map doesn't want it opened in an editor. For maps whose names were opened already. */
export function refuseLocked(maps: FileMap[]) {
  if (hasLock(maps)) throw new Error('This map is protected with a password by whoever made it, so it can’t be opened here. A server can still use it.')
}
