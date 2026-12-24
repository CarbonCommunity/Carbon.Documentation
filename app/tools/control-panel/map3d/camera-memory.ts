import type { Pose } from './render/navigation'
import type { MapWorldInfo } from './world/map-data'

const KEY = 'carbon-map-viewer-camera'

/** Tells worlds apart. Nothing in it says which server it is. */
export const worldKey = ({ size, seed, worldName, level }: MapWorldInfo) => [size, seed, worldName, level].join('|')

/** Where the camera was left on the world that was open last. */
export function loadCamera(world: string): Pose | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    const isPlace = (x: unknown) => Array.isArray(x) && x.length === 3 && x.every(Number.isFinite)
    return saved?.world === world && isPlace(saved.position) && isPlace(saved.target) ? { position: saved.position, target: saved.target } : null
  } catch {
    return null
  }
}

export function saveCamera(world: string, { position, target }: Pose) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ world, position, target }))
  } catch {
    // Then the map starts with all of it in view again.
  }
}
