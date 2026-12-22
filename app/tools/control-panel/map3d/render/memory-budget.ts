/**
 * How many bytes of models and textures the map may hold. Browsers don't say how much memory is left,
 * so this starts from the device's size, and halves whenever the map ran out the time before: the tab
 * crashed, or the browser took the graphics context away.
 */

const KEY = 'carbon-map-memory'
const MB = 1024 * 1024
/** Of the device's memory. The graphics card, the page and other tabs need the rest. */
const DEVICE_PART = 1 / 8
const MIN_BYTES = 128 * MB
const MAX_BYTES = 2048 * MB
const MAX_PHONE_BYTES = 384 * MB
/** For browsers that don't tell (Firefox, Safari). */
const ASSUMED_GB = 8

interface Saved {
  /** Part of the device's budget in use, 1 until something went wrong. */
  share: number
  /** The map is open. Still set when the page loads again, the tab crashed. */
  open: boolean
}

// Kept per tab: a crashed tab gets it back when it reloads, and other tabs with a map don't count as crashes.
function read(): Saved {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
    return { share: saved?.share > 0 && saved.share <= 1 ? saved.share : 1, open: saved?.open === true }
  } catch {
    return { share: 1, open: false }
  }
}

function write(saved: Saved) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Without storage every visit starts with the full budget.
  }
}

function deviceBytes() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? ASSUMED_GB
  const most = matchMedia('(pointer: coarse)').matches ? MAX_PHONE_BYTES : MAX_BYTES
  return Math.min(most, memory * 1024 * MB * DEVICE_PART)
}

const onPageHide = () => closeMemory()

/** Call when the map opens. Returns the bytes it may use. */
export function openMemory() {
  const { share, open } = read()
  const next = open ? share / 2 : share
  write({ share: next, open: true })
  addEventListener('pagehide', onPageHide)
  return Math.max(MIN_BYTES, deviceBytes() * next)
}

/** Call when the map closes, saying whether it ran out of memory. */
export function closeMemory(ranOut = false) {
  removeEventListener('pagehide', onPageHide)
  const { share } = read()
  write({ share: ranOut ? share / 2 : share, open: false })
}
