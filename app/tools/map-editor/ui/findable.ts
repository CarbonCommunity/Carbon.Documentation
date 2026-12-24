import { ListChecks, Locate, MapPin, Paintbrush, Route, Sun } from '@lucide/vue'
import type { Component } from 'vue'
import { search } from '../../asset-explorer/search'
import { formatHour, gridOf, gridSquare } from '../../control-panel/map3d/world/places'
import { prefabId } from '../../server/protocol'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import { categoryOf, isUseful, kindOf } from '../model/kinds'
import { readableName } from '../model/prefabs'
import { routeColor, routeKind, routeLabel } from '../model/routes'
import type { Command } from './commands'
import { fit, wordsOf } from './find'

/** A line of the search. */
export interface Found {
  id: string
  name: string
  kind: string
  note?: string
  key?: string
  icon?: Component
  color?: string
  /** A prefab to show a picture of. */
  path?: string
  isOn?: boolean
  isOff?: boolean
  href?: string
  run?: () => void
  score: number
}

const MARKER = prefabId('assets/bundled/prefabs/modding/volumes_and_triggers/monument_marker.prefab')
const MOST = 60
/** What the game draws from far away instead of the real thing. Hardly anybody wants to place it. */
const FAR = /hlod|lighting|_lod\d/

export const foundOf = (x: Command, score = 0): Found => ({ id: x.id, name: x.name, kind: x.kind, note: x.about, key: x.key, icon: x.icon, isOn: x.isOn?.(), isOff: x.isOff?.(), href: x.href, run: x.run, score })

/** Puts a prefab in the hand of the Place tool. */
export function takePrefab(editor: Editor, path: string) {
  Object.assign(editor.place, { custom: null, path, category: categoryOf(path) })
  editor.tool.value = 'place'
}

const placing = (editor: Editor, path: string, score = 0): Found => ({ id: `prefab ${path}`, name: `Place ${readableName(path)}`, kind: 'Prefab', note: path.split('/').at(-2)?.replaceAll('_', ' '), icon: kindOf(path).icon, path, run: () => takePrefab(editor, path), score })

/** What was used before may be a prefab, which is only there with the game's files. */
export function prefabAgain(editor: Editor, id: string): Found[] {
  const path = id.startsWith('prefab ') ? id.slice(7) : ''
  return path && editor.prefabs.pathOf(prefabId(path)) ? [placing(editor, path)] : []
}

interface Place extends Found {
  /** What it is called, in small letters. */
  small: string
}

/** What is on the map that people may want to go to. Read once when the search opens. */
export function placesOn(editor: Editor): Place[] {
  const document = editor.document.value
  if (!document) return []
  const { prefabs } = editor
  const out: Place[] = []
  const add = (x: Omit<Place, 'small' | 'score'>) => out.push({ ...x, small: x.name.replace(/^(Go to|Select (the only|all [\d,]+)) /, '').toLowerCase(), score: 0 })
  const counts = new Map<number, number>()
  for (const { key, prefab, category, position } of document.objects.values()) {
    counts.set(prefab, (counts.get(prefab) ?? 0) + 1)
    const isMarker = prefab === MARKER
    const path = prefabs.pathOf(prefab)
    // Not every map file calls them monuments.
    if (!isMarker && !(path && categoryOf(path) === 'Monument')) continue
    add({ id: `at ${key}`, name: `Go to ${isMarker ? category : readableName(path!)}`, kind: isMarker ? 'Name on the map' : 'Monument', note: gridSquare(position, document.size), icon: MapPin, run: () => editor.focus(position, 220) })
  }
  for (const path of document.paths.values()) {
    const kind = routeKind(path)
    const isRoute = kind !== 'other' && kind !== 'powerline'
    add({ id: `at ${path.key}`, name: `Go to ${path.name}`, kind: routeLabel(kind), icon: Route, color: routeColor(kind), run: () => {
      if (isRoute) {
        editor.tool.value = 'paths'
        editor.route.key = path.key
      }
      editor.focus(path.nodes[path.nodes.length >> 1], 200)
    } })
  }
  for (const [prefab, count] of counts) {
    const path = prefabs.pathOf(prefab)
    if (!path) continue
    add({ id: `all ${prefab}`, name: `Select ${count === 1 ? 'the only' : `all ${count.toLocaleString('en-US')}`} ${readableName(path)}`, kind: 'On the map', icon: ListChecks, run: () => {
      editor.tool.value = 'select'
      editor.selection.value = new Set([...document.objects.values()].filter((x) => x.prefab === prefab).map((x) => x.key))
      editor.focusSelection()
    } })
  }
  return out
}

/** A map square such as H12, or two or three numbers. */
function spotOf(editor: Editor, query: string): Found[] {
  const document = editor.document.value
  if (!document) return []
  const go = (name: string, note: string, x: number, z: number, far: number, y = document.heightAt(x, z)): Found[] => [{ id: `spot ${name}`, name, kind: 'Place', note, icon: Locate, run: () => editor.focus([x, Math.max(0, y), z] as Vec3, far), score: 160 }]
  const square = query.match(/^([a-z]{1,2}) ?(\d{1,2})$/i)
  if (square) {
    const { across, square: wide } = gridOf(document.size)
    const column = [...square[1].toUpperCase()].reduce((sum, x) => sum * 26 + x.charCodeAt(0) - 64, 0) - 1
    const row = Number(square[2])
    if (column >= across || row >= across) return []
    return go(`Go to ${square[1].toUpperCase()}${row}`, 'Map square', (column + 0.5) * wide - document.size / 2, document.size / 2 - (row + 0.5) * wide, wide * 1.6)
  }
  const numbers = query.match(/^\(?(-?\d+(?:\.\d+)?)(?:[,; ]+(-?\d+(?:\.\d+)?))?[,; ]+(-?\d+(?:\.\d+)?)\)?$/)
  if (!numbers) return []
  const [x, z] = [Number(numbers[1]), Number(numbers[3])]
  const half = document.size / 2
  return Math.abs(x) > half || Math.abs(z) > half ? [] : go(`Go to ${x}, ${z}`, 'East and north of the middle', x, z, 120, numbers[2] === undefined ? undefined : Number(numbers[2]))
}

/** A setting with its number: "size 80", "time 14". */
function numberOf(editor: Editor, query: string): Found[] {
  const found = query.match(/^(?:brush |the )?(size|brush|strength|time|hour|fog)(?: of day)? (\d+(?:[.:]\d+)?)/i)
  if (!found) return []
  const what = found[1].toLowerCase()
  const [whole, minutes] = found[2].split(':').map(Number)
  const value = whole + (minutes ?? 0) / 60
  const set = (name: string, run: () => void, icon: Component): Found[] => [{ id: `set ${what}`, name, kind: 'Setting', icon, run, score: 150 }]
  if (what === 'size' || what === 'brush') {
    const radius = Math.min(400, Math.max(1, value))
    return set(`Brush size ${radius} m`, () => (editor.brush.radius = radius), Paintbrush)
  }
  if (what === 'strength') {
    const strength = Math.min(100, Math.max(1, value))
    return set(`Brush strength ${strength}%`, () => (editor.brush.strength = strength / 100), Paintbrush)
  }
  if (what === 'fog') return set(`Fog ${Math.min(200, value)}%`, () => (editor.view.fog = Math.min(2, value / 100)), Sun)
  const hour = Math.min(17.5, Math.max(6.5, value))
  return set(`Time of day ${formatHour(hour)}`, () => (editor.view.hour = hour), Sun)
}

export class Finder {
  private places: Place[] = []
  private useful: string[] = []
  private readFrom: readonly string[] | null = null

  constructor(private readonly editor: Editor) {}

  /** Call when the search opens. */
  prepare() {
    this.places = placesOn(this.editor)
    const { value: paths } = this.editor.prefabs.paths
    if (this.readFrom === paths) return
    this.readFrom = paths
    this.useful = paths.filter(isUseful)
  }

  /** `liking` is how much something was used, by its ID. */
  find(query: string, commands: Command[], liking: (id: string) => number): Found[] {
    const { editor } = this
    const text = query.trim()
    const go = text.match(/^(?:go|goto|find)(?: to)? (.+)$/i)
    const place = text.match(/^(?:place|put|add) (.+)$/i)
    const words = wordsOf(text)
    const out: Found[] = [...spotOf(editor, go?.[1] ?? text), ...numberOf(editor, text)]
    for (const x of commands) {
      const score = fit(words, x.name.toLowerCase(), `${x.words ?? ''} ${x.kind} ${x.about ?? ''}`.toLowerCase())
      if (score) out.push(foundOf(x, score + 6 - (x.isOff?.() ? 40 : 0)))
    }
    if (!place && text.length > 1) {
      const which = go ? wordsOf(go[1]) : words
      for (const x of this.places) {
        const score = fit(which, x.small)
        if (score) out.push({ ...x, score: score + (go ? 30 : 0) - (x.id.startsWith('all') ? 14 : 0) })
      }
    }
    if (!go && text.length > 1) {
      const which = place ? place[1] : text
      const list = wordsOf(which)
      for (const path of search(this.useful, which).slice(0, 40)) out.push(placing(editor, path, Math.max(20, fit(list, readableName(path).toLowerCase())) + (place ? 40 : -8) - (FAR.test(path) ? 25 : 0)))
    }
    for (const x of out) x.score += liking(x.id)
    return out.sort((a, b) => b.score - a.score).slice(0, MOST)
  }
}
