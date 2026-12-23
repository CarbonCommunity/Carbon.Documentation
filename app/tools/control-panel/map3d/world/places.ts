import type { Vec3 } from './map-data'

/** Metres in a map square before Rust stretches them to fill the map (MapHelper.GridCellsAcross). */
const SQUARE = 146.28572

/** How many squares go across the map, and how large they are in metres. */
export function gridOf(worldSize: number) {
  const across = Math.floor(worldSize / SQUARE + 0.001)
  return { across, square: across < 1 ? 0 : Math.floor(worldSize / across) }
}

/** The square a position is in, like "D11", worked out the way Rust's own map does it. */
export function gridSquare(position: Vec3, worldSize: number) {
  const { across, square } = gridOf(worldSize)
  if (across < 1) return ''
  const column = Math.max(0, Math.floor((position[0] + worldSize / 2) / square))
  const row = Math.floor((worldSize / 2 - position[2]) / square)
  let letters = ''
  for (let rest = column + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters
  }
  return `${letters}${row}`
}

/**
 * What a monument is called. Where the map maker gave it no name, the server sends its file's path or the
 * object's own name. Those become words, but plain markers and invisible zones get no name: it would say nothing about the place.
 */
export function placeName(label: string) {
  if (!/[\\/]|\.prefab$|^[^\s]+_[^\s]+$/i.test(label)) return label.trim()
  const file = label.split(/[\\/]/).at(-1)!.replace(/\.prefab$|\(Clone\)$/gi, '')
  if (/^(monument_marker|prevent_building)/i.test(file) || /volumes_and_triggers/i.test(label)) return ''
  const words = file.replace(/[_\s]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const formatHour = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`

/** Where the sun and moon stand at an hour: up in the east at 6, highest in the south at 12. */
export function skyAt(hour: number): { sun: Vec3; moon: Vec3 } {
  const angle = ((hour - 6) / 12) * Math.PI
  const sun: Vec3 = [Math.cos(angle), Math.sin(angle) * 0.92, -0.38 * Math.max(0.2, Math.sin(angle))]
  return { sun, moon: [-sun[0], -sun[1] * 0.8 + 0.2, -sun[2]] }
}
