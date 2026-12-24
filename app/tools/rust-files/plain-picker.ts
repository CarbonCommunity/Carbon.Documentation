/**
 * Chrome's own picker refuses everything in Program Files, and the <input> that does open it can't be remembered.
 * Someone who needed the <input> once gets it right away from then on, so nobody picks the same thing twice.
 */
const keyOf = (what: 'folder' | 'map') => `carbon-plain-picker-${what}`

export function needsPlainPicker(what: 'folder' | 'map') {
  try {
    return localStorage.getItem(keyOf(what)) === '1'
  } catch {
    return false
  }
}

export function setPlainPicker(what: 'folder' | 'map', isNeeded: boolean) {
  try {
    if (isNeeded) localStorage.setItem(keyOf(what), '1')
    else localStorage.removeItem(keyOf(what))
  } catch {
    // Without storage it is asked again on the next visit.
  }
}
