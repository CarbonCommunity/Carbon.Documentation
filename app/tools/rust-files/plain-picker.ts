/**
 * Chrome's own picker refuses everything in Program Files, and the <input> that does open it can't be remembered.
 * Whichever of the two worked last is the one that opens, so nobody picks the same thing twice.
 */
const keyOf = (what: 'folder' | 'map') => `carbon-plain-picker-${what}`

/** Whether the <input> is the one that works. Null when neither was used yet. */
export function needsPlainPicker(what: 'folder' | 'map') {
  try {
    const saved = localStorage.getItem(keyOf(what))
    return saved === null ? null : saved === '1'
  } catch {
    return null
  }
}

/** Where Steam puts Rust in Program Files unless told otherwise. */
export const isWindows = () => /Windows/.test(navigator.userAgent)

export function setPlainPicker(what: 'folder' | 'map', isNeeded: boolean) {
  try {
    localStorage.setItem(keyOf(what), isNeeded ? '1' : '0')
  } catch {
    // Without storage it is asked again on the next visit.
  }
}
