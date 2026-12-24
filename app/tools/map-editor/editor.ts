import { computed, type InjectionKey, reactive, ref, shallowRef } from 'vue'
import type { FrameStats } from '../control-panel/map3d/render/map-scene'
import { loadSettings } from '../control-panel/map3d/settings'
import { Matrix4, Vector3 } from 'three'
import type { PrefabFacts } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { PrefabPart } from '../rust-files/parts'
import { prefabId } from '../server/protocol'
import type { Vec3 } from './format/world-file'
import { type CarriedLogic, giveLogic, takeLogic } from './model/carried-logic'
import { addCustomPrefab, type CustomPrefab } from './model/custom-prefabs'
import type { MapDocument } from './model/document'
import type { LogicItem, ObjectOptions, WireColor } from './model/logic'
import type { MapObject } from './model/objects'
import { Prefabs, readableName } from './model/prefabs'
import type { RouteKind } from './model/routes'
import { areaOf, outlineOf, type ZoneShape } from './model/zones'
import { leaning, matrixOf, placeOfMatrix } from './model/transform'
import { sample } from './terrain/brush'
import type { Brush, Limits } from './terrain/brush'
import type { PaintLayer } from './terrain/paint'
import type { Fill, SculptMode } from './terrain/sculpt'
import { Stamps } from './model/stamps'
import { Commands } from './ui/commands'

export type ToolId = 'select' | 'place' | 'sculpt' | 'paint' | 'paths' | 'logic'
export type LogicTab = 'cargo' | 'bradley' | 'wires' | 'loot' | 'shops' | 'zones' | 'rules'

export interface Spot {
  position: Vec3
  slope: number
}

type Clip = Omit<MapObject, 'key'>
interface Copied {
  objects: Clip[]
  logic: CarriedLogic
}

/** What the parts of the editor share: the map, what is selected, and how the tools are set. */
/** From here on volumes show however far away they are. */
export const FAR_ZONES = 5000

export class Editor {
  readonly document = shallowRef<MapDocument | null>(null)
  readonly prefabs = new Prefabs()
  readonly client = shallowRef<AssetClient | null>(null)
  readonly tool = ref<ToolId>('select')
  /** For menus, keys and the search. Any part of the editor can add its own. */
  readonly commands = new Commands()
  readonly selection = shallowRef<ReadonlySet<number>>(new Set())
  /** What breaking the selection apart would do, until that is decided. */
  readonly breaking = shallowRef<BreakPlan | null>(null)
  readonly spot = shallowRef<Spot | null>(null)
  /** Which points of the road or route that is being changed are picked. */
  readonly nodes = shallowRef<ReadonlySet<number>>(new Set())
  /** Set by the view. */
  focus: (position: Vec3, distance?: number) => void = () => {}
  finishDrawing: () => void = () => {}
  cancelDrawing: () => void = () => {}
  removeNodes: () => void = () => {}
  pickAllNodes: () => void = () => {}
  /** Moves the one point that is picked along an axis. */
  setNode: (axis: number, value: number) => void = () => {}
  /** Shows what is about to be placed under the mouse. False as long as there is nothing to see. */
  dragOver: (event: PointerEvent | null) => boolean = () => false
  /** Places it there. Gives the keys of what is new. */
  dropPrefab: (event: PointerEvent) => number[] = () => []

  readonly gizmo = ref<'move' | 'turn' | 'scale'>('move')
  readonly snap = reactive({ isOn: false, move: 1, turn: 15, scale: 0.1, isLocal: false, followsGround: true })
  readonly brush = reactive<Brush & { steadiness: number; pressure: 'strength' | 'size' | 'off'; hasPen: boolean }>({ radius: 50, strength: 0.4, hardness: 0.1, isSquare: false, falloff: 'smooth', roughness: 0, steadiness: 0, pressure: 'strength', hasPen: false })
  readonly limits = reactive<Limits & { isShown: boolean }>({ isOn: false, minHeight: 0, maxHeight: 200, minSlope: 0, maxSlope: 90, fade: 0.2, isShown: true })
  readonly sculpt = reactive({ mode: 'raise' as SculptMode | 'ramp' | 'stamp', height: 10, movesObjects: true, followsSlope: false, fill: 'both' as Fill, step: 8, beach: 40 })
  readonly stamp = reactive(new Stamps())
  readonly paint = reactive({ layer: 'splat' as PaintLayer | 'look', look: 'meadow', looksGround: true, looksBiome: true, looksTopology: true, looksFit: false, splat: 4, biome: 1, topology: 1 << 5, isErasing: false, waterLevel: 5, opacity: 0.55 })
  readonly place = reactive({ path: '', custom: null as CustomPrefab | null, category: 'Decor', isScatter: false, randomTurn: true, leans: false, minScale: 1, maxScale: 1, offset: 0, turn: 0, spacing: 8, density: 0.5 })
  readonly route = reactive({ kind: 'road' as Exclude<RouteKind, 'other' | 'powerline'>, key: null as number | null, isDrawing: false, points: 0, reach: 0, shape: true, ground: true, topology: true })
  readonly logic = reactive({ tab: 'cargo' as LogicTab, key: null as number | null, isDrawing: false, points: 0, object: null as number | null, from: null as { object: number; output: number } | null, color: 'Yellow' as WireColor })
  /** The shape zones are drawn in, and what they start with. */
  readonly zones = reactive({ shape: 'sphere' as ZoneShape, preset: 'safe' })
  readonly view = reactive({ grid: false, contours: false, wireless: false, labels: true, zones: true, zoneRange: 600, hour: 11, fog: 0 })
  /** Shared with the 3D map, but for the fog: that is in the way of work. */
  readonly graphics = loadSettings()
  readonly stats = shallowRef<FrameStats | null>(null)

  private clipboard: Copied = { objects: [], logic: [] }
  readonly canPaste = ref(false)

  /** Only Carbon tells players how large some of what is selected is. */
  readonly needsCarbonToScale = computed(() => this.selected.value.some((x) => this.prefabs.isFixed(x.prefab)))
  readonly selected = computed<MapObject[]>(() => {
    const document = this.document.value
    if (!document) return []
    void document.revision.value
    const out: MapObject[] = []
    for (const key of this.selection.value) {
      const object = document.objects.get(key)
      if (object) out.push(object)
    }
    return out
  })

  setDocument(document: MapDocument | null) {
    this.selection.value = new Set()
    this.route.key = this.logic.key = this.logic.object = this.logic.from = null
    this.route.isDrawing = this.logic.isDrawing = false
    this.document.value = document
  }

  // ---------- Selecting ----------

  /** With the rest of their groups. */
  withGroups(keys: Iterable<number>) {
    const { objects } = this.document.value!
    const out = new Set(keys)
    const groups = new Set([...out].map((x) => objects.get(x)?.group).filter((x) => x !== undefined))
    if (groups.size) for (const object of objects.values()) if (object.group !== undefined && groups.has(object.group)) out.add(object.key)
    return out
  }

  select(keys: Iterable<number>, mode: 'set' | 'toggle' | 'add' = 'set') {
    const all = this.withGroups(keys)
    if (mode === 'set') return void (this.selection.value = all)
    const next = new Set(this.selection.value)
    const isOut = mode === 'toggle' && [...all].every((x) => next.has(x))
    for (const key of all) {
      if (isOut) next.delete(key)
      else next.add(key)
    }
    this.selection.value = next
  }

  selectSame() {
    const ids = new Set(this.selected.value.map((x) => x.prefab))
    this.selection.value = new Set([...this.document.value!.objects.values()].filter((x) => ids.has(x.prefab)).map((x) => x.key))
  }

  /** Reads what the selection is made of, to break it apart. */
  async startBreak() {
    const { value: client } = this.client
    const objects = this.selected.value.filter((x) => this.prefabs.pathOf(x.prefab))
    if (!client || !objects.length) return
    const plan: BreakPlan = { objects, parts: new Map(), lost: [], count: 0, isReading: true, hasMonument: false, problem: '' }
    this.breaking.value = plan
    try {
      const lost = new Map<string, number>()
      for (const path of new Set(objects.map((x) => this.prefabs.pathOf(x.prefab)!))) {
        const found = await client.parts(path)
        if (found.parts.length > 1) plan.parts.set(path, found.parts)
        for (const { name, count } of found.parts.length > 1 ? found.lost : []) lost.set(name, (lost.get(name) ?? 0) + count)
      }
      plan.lost = [...lost].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
      plan.hasMonument = [...plan.parts.keys()].some((x) => MONUMENT.test(x))
      plan.count = this.piecesOf(plan).length
    } catch (ex) {
      plan.problem = `It couldn’t be read. ${(ex as Error).message}`
    }
    if (this.breaking.value === plan) this.breaking.value = { ...plan, isReading: false }
  }

  /** The objects a plan puts in the place of others, without keys. */
  private piecesOf({ objects, parts }: BreakPlan): Omit<MapObject, 'key'>[] {
    const document = this.document.value!
    const at = new Vector3()
    return objects.flatMap((object) => {
      const path = this.prefabs.pathOf(object.prefab)!
      const list = parts.get(path)
      if (!list) return []
      const place = matrixOf(this.prefabs.shown(object))
      const pieces: Omit<MapObject, 'key'>[] = list.flatMap((part) => {
        if (part.biome) {
          at.fromArray(part.at!).applyMatrix4(place)
          if (!(part.biome & (1 << sample(document, 'biome', at.x, at.z)))) return []
        }
        return [{ prefab: prefabId(part.path), category: 'Decor', isScaled: object.isScaled, ...placeOfMatrix(new Matrix4().fromArray(part.matrix).premultiply(place)) }]
      })
      // The map only has a name for whole monuments.
      if (MONUMENT.test(path)) pieces.push({ prefab: prefabId(MARKER), category: readableName(path), position: object.position, rotation: [0, 0, 0], scale: [1, 1, 1] })
      return pieces
    })
  }

  /** Puts the prefabs something is made of in its place, to be changed one by one. */
  breakApart() {
    const { value: plan } = this.breaking
    const { value: document } = this.document
    this.breaking.value = null
    if (!plan || !document || !plan.count) return
    const pieces = this.piecesOf(plan).map((x): MapObject => ({ ...x, key: document.nextKey() }))
    const gone = plan.objects.filter((x) => plan.parts.has(this.prefabs.pathOf(x.prefab)!)).map((x) => x.key)
    document.edit('Break apart', () => document.change('objects', pieces, gone))
    this.selection.value = new Set(pieces.map((x) => x.key))
  }

  /** Takes the camera to what is selected: objects, or the road or route that is being changed. */
  focusSelection() {
    const document = this.document.value
    const path = this.tool.value === 'paths' && this.route.key !== null ? document?.paths.get(this.route.key) : null
    const route = this.tool.value === 'logic' && this.logic.key !== null ? document?.logic.get(this.logic.key) : null
    const nodes = path?.nodes ?? (route && 'nodes' in route ? route.nodes : [])
    const picked = [...this.nodes.value].flatMap((i) => (nodes[i] ? [nodes[i]] : []))
    if (picked.length) {
      const middle = [0, 1, 2].map((axis) => picked.reduce((sum, x) => sum + x[axis], 0) / picked.length) as Vec3
      return this.focus(middle, Math.max(35, ...picked.map((x) => Math.hypot(x[0] - middle[0], x[2] - middle[2]) * 2.5)))
    }
    if (path) return this.focus(path.nodes[path.nodes.length >> 1], 200)
    if (route?.kind === 'cargo' || route?.kind === 'bradley') return this.focus(route.nodes[0], route.kind === 'cargo' ? 600 : 120)
    if (route?.kind === 'zone') return this.focus(route.position, Math.max(45, Math.sqrt(areaOf(outlineOf(route))) * 1.8, route.shape === 'sphere' ? 0 : (route.top - route.position[1]) * 1.6))
    const { value: selected } = this.selected
    if (!selected.length) return
    const middle = middleOf(selected)
    const far = Math.max(...selected.map((x) => Math.hypot(x.position[0] - middle[0], x.position[2] - middle[2])))
    this.focus(middle, Math.max(selected.some((x) => x.category === 'Monument') ? 160 : 14, far * 2.5))
  }

  // ---------- Objects ----------

  update(name: string, change: (object: MapObject) => Partial<MapObject>, series = '') {
    const { value: selected } = this.selected
    if (selected.length) this.document.value!.edit(name, () => this.document.value!.change('objects', selected.map((x) => ({ ...x, ...change(x) }))), series)
  }

  remove() {
    const keys = this.selected.value.map((x) => x.key)
    if (!keys.length) return
    this.document.value!.edit(keys.length === 1 ? 'Delete object' : `Delete ${keys.length} objects`, () => this.document.value!.change('objects', [], keys))
    this.selection.value = new Set()
  }

  copy() {
    if (!this.selected.value.length) return
    this.clipboard = this.copied()
    this.canPaste.value = true
  }

  private copied(): Copied {
    const { value: selected } = this.selected
    return { objects: selected.map(({ key: _, ...x }) => x), logic: takeLogic(this.document.value!.logic.values(), selected.map((x) => x.key)) }
  }

  /** At a place, or where it was. */
  paste(at: Vec3 | null = this.spot.value?.position ?? null) {
    if (this.clipboard.objects.length) this.add(this.clipboard, at, 'Paste')
  }

  duplicate() {
    if (this.selected.value.length) this.add(this.copied(), null, 'Duplicate')
  }

  private add({ objects: clips, logic }: Copied, at: Vec3 | null, name: string) {
    const document = this.document.value!
    const middle = middleOf(clips)
    const move = at ? [at[0] - middle[0], at[1] - middle[1], at[2] - middle[2]] : [0, 0, 0]
    const groups = new Map<number, number>()
    const objects = clips.map((x) => {
      let group = x.group
      if (group !== undefined) {
        if (!groups.has(group)) groups.set(group, document.nextKey())
        group = groups.get(group)
      }
      return { ...x, group, key: document.nextKey(), position: x.position.map((v, i) => v + move[i]) as Vec3 }
    })
    document.edit(name, () => {
      document.change('objects', objects)
      document.change('logic', giveLogic(logic, clips, objects, document.nextKey))
    })
    this.selection.value = new Set(objects.map((x) => x.key))
  }

  group() {
    const id = this.document.value!.nextKey()
    this.update('Group', () => ({ group: id }))
  }

  ungroup() {
    this.update('Ungroup', () => ({ group: undefined }))
  }

  /** Down to the ground, each of them or all as one. */
  drop() {
    const document = this.document.value!
    const { value: selected } = this.selected
    if (!selected.length) return
    const isGroup = selected.length > 1 && selected.every((x) => x.group !== undefined && x.group === selected[0].group)
    const middle = middleOf(selected)
    const by = isGroup ? document.heightAt(middle[0], middle[2]) - middle[1] : null
    this.update('Drop to the ground', ({ position: [x, y, z] }) => ({ position: [x, by === null ? document.heightAt(x, z) : y + by, z] }))
  }

  /** Objects for a click with the place tool. Only the slope of the ground is known, so on other things they stand upright. */
  objectsAt(position: Vec3, turn: number, scale: number, isOnGround = true): MapObject[] {
    const document = this.document.value!
    const { path, custom, category, leans, offset } = this.place
    let rotation: Vec3 = [0, turn, 0]
    if (leans && isOnGround) rotation = leaning(rotation, document.normalAt(position[0], position[2]))
    const base = { position: [position[0], position[1] + offset, position[2]] as Vec3, rotation, scale: [scale, scale, scale] as Vec3, isScaled: scale !== 1 || undefined }
    if (!custom) return path ? [{ key: document.nextKey(), prefab: prefabId(path), category, ...base }] : []
    const matrix = matrixOf(base)
    const own = new Matrix4()
    const group = custom.objects.length > 1 ? document.nextKey() : undefined
    return custom.objects.map((x) => ({ key: document.nextKey(), prefab: x.prefab, category: x.category, group, isScaled: x.isScaled || base.isScaled, ...placeOfMatrix(matrixOf(this.prefabs.shown(x), own).premultiply(matrix)) }))
  }

  /** The wires and settings that come with the objects of one click. */
  logicAt(objects: MapObject[]): LogicItem[] {
    const { custom } = this.place
    return custom?.logic ? giveLogic(custom.logic, custom.objects, objects, this.document.value!.nextKey) : []
  }

  saveAsPrefab(name: string) {
    const { value: selected } = this.selected
    if (!selected.length) return
    const [x, , z] = middleOf(selected)
    const y = Math.min(...selected.map((o) => o.position[1]))
    const logic = takeLogic(this.document.value!.logic.values(), selected.map((o) => o.key)).map((item) => (item.kind === 'wire' ? { ...item, points: item.points.map((p): Vec3 => [p[0] - x, p[1] - y, p[2] - z]) } : item))
    addCustomPrefab({ name, logic, objects: selected.map((o) => ({ prefab: o.prefab, category: o.category, position: [o.position[0] - x, o.position[1] - y, o.position[2] - z], rotation: o.rotation, scale: this.prefabs.shown(o).scale, isScaled: o.isScaled })) })
  }

  // ---------- What prefabs are ----------

  private readonly factsByPath = new Map<string, Promise<PrefabFacts | null>>()

  factsOf(path: string) {
    let facts = this.factsByPath.get(path)
    if (!facts) {
      facts = this.client.value?.prefabFacts(path).catch(() => null) ?? Promise.resolve(null)
      this.factsByPath.set(path, facts)
    }
    return facts
  }

  /** Where a socket of an object is in the world. */
  socketPosition(object: MapObject, socket: Vec3): Vec3 {
    return new Vector3(...socket).applyMatrix4(matrixOf(this.prefabs.shown(object))).toArray()
  }

  optionsOf(key: number): ObjectOptions | null {
    for (const item of this.document.value?.logic.values() ?? []) if (item.kind === 'options' && item.object === key) return item
    return null
  }

  setOptions(keys: number[], change: Partial<ObjectOptions>, series = '') {
    const document = this.document.value!
    const items: LogicItem[] = keys.map((object) => ({ ...(this.optionsOf(object) ?? { key: document.nextKey(), kind: 'options' as const, object }), ...change }))
    document.edit('Change behavior', () => document.change('logic', items), series)
  }
}

export interface BreakPlan {
  objects: MapObject[]
  /** By the path of what they are in. */
  parts: Map<string, PrefabPart[]>
  /** What has no prefab of its own, and would be gone. */
  lost: { name: string; count: number }[]
  /** How many objects there would be. */
  count: number
  isReading: boolean
  hasMonument: boolean
  problem: string
}

const MONUMENT = /\/autospawn\/monument\//
const MARKER = 'assets/bundled/prefabs/modding/volumes_and_triggers/monument_marker.prefab'

export function middleOf(objects: { position: Vec3 }[]): Vec3 {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const { position } of objects) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], position[i])
      max[i] = Math.max(max[i], position[i])
    }
  }
  return [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]
}

export const editorKey: InjectionKey<Editor> = Symbol('map editor')
