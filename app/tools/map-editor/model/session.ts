import { onScopeDispose, watch } from 'vue'
import type { Editor, ToolId } from '../editor'
import type { Pose } from '../../control-panel/map3d/render/navigation'
import type { MapDocument } from './document'

/** How a map was left: the camera, the tool and what is selected. The map itself is in the draft, and how the tools are set goes for every map. */
export interface Session {
  /** The map it belongs to, and the state of its lists that the numbers below count in. */
  id: string
  /** 2 since volumes are off at first. */
  version?: number
  revision: number
  camera: Pose | null
  tool: ToolId
  /** Only in those from before the tools were kept by themselves. */
  settings?: ToolSettings
  objects: number[]
  path: number
  route: { kind: string; index: number } | null
  wired: number
  nodes: number[]
  hidden?: number[]
  locked?: number[]
}

type ToolSettings = Record<string, unknown>

const KEY = 'map-editor-session'
const TOOLS = 'map-editor-tools'

export function loadSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}

export function saveSession(session: Session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session))
  } catch {
    // Private windows may not keep anything.
  }
}

/** What isn't about one map. Tools that were in the middle of something start over. */
const settingsOf = ({ gizmo, snap, brush, limits, sculpt, paint, view, place, route, logic, zones, stamp }: Editor) => {
  const { path: _, custom: __, mix, ...rest } = place
  const placing = { ...rest, mix: mix.filter((x) => !x.custom) }
  const { kind, reach, shape, ground, topology } = route
  const { picked, seed, radius, height, turn, mode, fade, isFlipped, standsOnSea, base, isFilled, paints, varies } = stamp
  return { gizmo: gizmo.value, stamp: { picked, seed, radius, height, turn, mode, fade, isFlipped, standsOnSea, base, isFilled, paints, varies }, snap, brush, limits, sculpt, paint, view, place: placing, route: { kind, reach, shape, ground, topology }, logic: { tab: logic.tab, color: logic.color }, zones }
}

/** The routes that can be picked, in the order the map file has them. */
const routesOf = (document: MapDocument, kind: string) => [...document.logic.values()].filter((x) => x.kind === kind && (x.kind !== 'bradley' || x.nodes.length > 1))
const placeIn = (keys: Iterable<number>, key: number | null) => (key === null ? -1 : [...keys].indexOf(key))

/** Which of the map's objects these are: from, how many, from, how many... */
function rangesOf(document: MapDocument, picked: ReadonlySet<number>) {
  const out: number[] = []
  if (!picked.size) return out
  let i = 0
  for (const key of document.objects.keys()) {
    if (picked.has(key)) {
      if (out.length && out.at(-2)! + out.at(-1)! === i) out[out.length - 1]++
      else out.push(i, 1)
    }
    i++
  }
  return out
}

function inRanges(keys: number[], ranges: number[] = []) {
  const out = new Set<number>()
  for (let i = 0; i < ranges.length; i += 2) for (const key of keys.slice(ranges[i], ranges[i] + ranges[i + 1])) out.add(key)
  return out
}

export function sessionOf(editor: Editor, document: MapDocument, camera: Pose | null): Session {
  const item = editor.logic.key === null ? undefined : document.logic.get(editor.logic.key)
  return {
    id: document.id,
    version: 2,
    revision: document.revision.value,
    camera,
    tool: editor.tool.value,
    objects: rangesOf(document, editor.selection.value),
    path: placeIn(document.paths.keys(), editor.route.key),
    route: item ? { kind: item.kind, index: routesOf(document, item.kind).indexOf(item) } : null,
    wired: placeIn(document.objects.keys(), editor.logic.object),
    nodes: [...editor.nodes.value],
    hidden: rangesOf(document, editor.hidden.value),
    locked: rangesOf(document, editor.locked.value),
  }
}

function loadTools(): ToolSettings {
  try {
    const kept = JSON.parse(localStorage.getItem(TOOLS) ?? 'null')
    if (kept) return kept
  } catch {
    return {}
  }
  const session = loadSession()
  const settings = session?.settings ?? {}
  // They used to be on for everyone, so that says nothing about what people want.
  return session?.version || !settings.view ? settings : { ...settings, view: { ...settings.view, zones: false } }
}

function setTools(editor: Editor, { gizmo, ...groups }: ToolSettings) {
  // These were switches before they had more to pick from.
  const { isLocal } = (groups.snap ?? {}) as { isLocal?: boolean }
  if (isLocal) editor.snap.space = 'local'
  if (gizmo === 'move' || gizmo === 'turn' || gizmo === 'scale') editor.gizmo.value = gizmo
  for (const [name, values] of Object.entries(groups)) {
    const group = editor[name as 'snap'] as unknown as Record<string, unknown> | undefined
    // Settings can have other names and kinds in a later version.
    for (const [key, value] of Object.entries(values ?? {})) if (group && typeof group[key] === typeof value) group[key] = value
  }
}

/** Sets the tools and the view the way they were the last time, whichever map that was with, and keeps them from then on. */
export function keepTools(editor: Editor) {
  setTools(editor, loadTools())
  let timer: ReturnType<typeof setTimeout> | undefined
  function save() {
    clearTimeout(timer)
    timer = undefined
    try {
      localStorage.setItem(TOOLS, JSON.stringify(settingsOf(editor)))
    } catch {
      // Then they last until the page closes.
    }
  }
  const saveNow = () => timer && save()
  watch(() => settingsOf(editor), () => {
    clearTimeout(timer)
    timer = setTimeout(save, 300)
  }, { deep: true })
  addEventListener('pagehide', saveNow)
  onScopeDispose(() => {
    saveNow()
    removeEventListener('pagehide', saveNow)
  })
}

/** Puts everything back but the camera. */
export function restoreSession(editor: Editor, document: MapDocument, session: Session) {
  editor.tool.value = session.tool
  // The numbers only mean the same things in the same lists.
  if (session.revision !== document.revision.value) return
  const keys = [...document.objects.keys()]
  editor.hidden.value = inRanges(keys, session.hidden)
  editor.locked.value = inRanges(keys, session.locked)
  editor.selection.value = inRanges(keys, session.objects)
  editor.route.key = [...document.paths.keys()][session.path] ?? null
  editor.logic.key = session.route ? routesOf(document, session.route.kind)[session.route.index]?.key ?? null : null
  editor.logic.object = keys[session.wired] ?? null
  // Picking a road lets go of points, so they come last.
  editor.nodes.value = new Set(session.nodes)
}
