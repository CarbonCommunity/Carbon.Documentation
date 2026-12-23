import type { MapInfo } from '../server/calls'
import { readRustText } from './rust-text'

export interface Place {
  id: number
  name: string
  /** From a color tag in the name. Custom maps use those for their own marks. */
  color?: string
  /** 0 to 1 from the south-west corner. */
  x: number
  y: number
  /** The width of its name on screen. */
  width: number
  /** Room it needs around its name. More for a name that is there many times. */
  gap: number
}

const FONT_SIZE = 12
const HEIGHT = 19
const PADDING = 10
/** Room for the colored dot in front of a name. */
const MARK = 12
const GAP = 3
const GAP_PER_REPEAT = 6
const MAX_GAP = 60

/** The named places of a map, those that matter most first. What a map has many of, like substations, comes last. */
export function placesOf(monuments: MapInfo['monuments'], fontFamily: string): Place[] {
  const pen = document.createElement('canvas').getContext('2d')
  if (pen) pen.font = `${FONT_SIZE}px ${fontFamily}`
  const places = monuments.flatMap((monument, id) => {
    const parts = readRustText(monument.label)
    const name = parts.map((x) => x.text).join('').replace(/\s+/g, ' ').trim()
    if (!name) return []
    const color = parts.find((x) => x.color && x.color !== 'inherit')?.color
    const width = (pen?.measureText(name).width ?? name.length * 7) + PADDING + (color ? MARK : 0)
    return [{ id, name, color, x: monument.x, y: monument.y, width, gap: GAP }]
  })
  const counts = new Map<string, number>()
  for (const { name } of places) counts.set(name, (counts.get(name) ?? 0) + 1)
  for (const place of places) place.gap = Math.min(MAX_GAP, GAP + (counts.get(place.name)! - 1) * GAP_PER_REPEAT)
  return places.sort((a, b) => counts.get(a.name)! - counts.get(b.name)! || a.id - b.id)
}

/** Which places have room for their name when the map is `side` pixels wide. The others are left as dots. */
export function namedPlaces(places: Place[], side: number) {
  const taken: { x: number; y: number; width: number }[] = []
  const named = new Set<number>()
  for (const place of places) {
    // One letter or sign says no more than a dot does.
    if (place.name.length < 2) continue
    const [x, y] = [place.x * side, (1 - place.y) * side]
    if (taken.some((other) => Math.abs(other.x - x) < (other.width + place.width) / 2 + place.gap && Math.abs(other.y - y) < HEIGHT + place.gap)) continue
    taken.push({ x, y, width: place.width })
    named.add(place.id)
  }
  return named
}
