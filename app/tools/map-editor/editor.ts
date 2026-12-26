import { computed, type InjectionKey, reactive, ref, shallowReactive, shallowRef } from 'vue'
import type { FrameStats } from '../control-panel/map3d/render/map-scene'
import { loadSettings } from '../control-panel/map3d/settings'
import { Box3, Matrix4, Vector3 } from 'three'
import type { PrefabFacts } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import type { PrefabPart } from '../rust-files/parts'
import type { SpawnRule } from '../rust-files/spawn-rules'
import { prefabId } from '../server/protocol'
import type { Vec3 } from './format/world-file'
import { align, type Axis, boundsIn, distribute, lineUp, mirror, type Repeat, shuffle, type Shuffle, stack, stepped, stepsOf } from './model/arrange'
import { type CarriedLogic, giveLogic, takeLogic } from './model/carried-logic'
import { addCustomPrefab, type CustomPrefab } from './model/custom-prefabs'
import type { MapDocument } from './model/document'
import type { LogicItem, ObjectOptions, WireColor } from './model/logic'
import type { MapObject } from './model/objects'
import { categoryOf, isUseful } from './model/kinds'
import { Prefabs, readableName } from './model/prefabs'
import type { RouteKind } from './model/routes'
import { Skins } from './model/skins'
import { areaOf, outlineOf, type ZoneShape } from './model/zones'
import { noteUsed } from './model/favourites'
import { leaning, matrixOf, placeOfMatrix } from './model/transform'
import { sample } from './terrain/brush'
import { captureLand } from './terrain/capture-land'
import type { Brush, Limits } from './terrain/brush'
import type { PaintLayer } from './terrain/paint'
import type { Fill, SculptMode } from './terrain/sculpt'
import { Stamps } from './model/stamps'
import { Commands } from './ui/commands'
import type { LandParts } from './terrain/monument-land'
import { spawnedIn, type SpawnedPart } from './model/spawned'
import { MONUMENT, type MonumentSeat } from './terrain/monument-seat'

export type ToolId = 'select' | 'place' | 'sculpt' | 'paint' | 'paths' | 'logic' | 'measure'
export type LogicTab = 'cargo' | 'bradley' | 'wires' | 'loot' | 'shops' | 'npcs' | 'zones' | 'rules'

export interface Spot {
  position: Vec3
  slope: number
}

/** Something the scatter brush puts down, more often the more it weighs. */
export interface MixItem {
  path: string
  custom: CustomPrefab | null
  category: string
  weight: number
}
/** What is placed: a prefab of the game, or one of someone's own. */
type Placeable = Pick<MixItem, 'path' | 'custom' | 'category'>

/** The menu of the right mouse button, in pixels of the page, and what it was opened on. */
export interface MapMenu {
  x: number
  y: number
  key: number | null
  spot: Vec3 | null
  /** All that is under the pointer, from near to far, to pick one of them instead. `far` is in metres, or null for what is all around. */
  under?: { key: number; far: number | null }[]
}

type Clip = Omit<MapObject, 'key'>
interface Copied {
  objects: Clip[]
  logic: CarriedLogic
}

/** What the parts of the editor share: the map, what is selected, and how the tools are set. */

export class Editor {
  readonly document = shallowRef<MapDocument | null>(null)
  readonly prefabs = new Prefabs()
  readonly skins = new Skins()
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
  /** The box around a prefab, once its shape was read. */
  boxOf: (path: string) => Box3 | null = () => null
  /** Puts what is in the hand down here. Gives the keys of what is new. */
  placeHere: (spot: Vec3) => number[] = () => []
  /** What is around the camera, the closest first. */
  nearCamera: () => MapObject[] = () => []
  /** Reads the shapes of prefabs, for `boxOf` to know them. */
  readShapes: (paths: Iterable<string>) => Promise<unknown> = async () => {}

  /** Not drawn and not in the way of the mouse. Nothing in the map file tells of it. */
  readonly hidden = shallowRef<ReadonlySet<number>>(new Set())
  /** Drawn, but the mouse goes past it. */
  readonly locked = shallowRef<ReadonlySet<number>>(new Set())
  readonly untouchable = computed<ReadonlySet<number>>(() => (!this.locked.value.size ? this.hidden.value : !this.hidden.value.size ? this.locked.value : new Set([...this.hidden.value, ...this.locked.value])))
  readonly menu = shallowRef<MapMenu | null>(null)
  /** Shown on the map while the pointer is on its line in that menu. */
  readonly pointed = shallowRef<number | null>(null)
  /** Lists what is under a point of the page. */
  listUnder: (x: number, y: number) => void = () => {}
  /** The search for a prefab in the middle of the map, and what happens with the one that is picked. */
  readonly quick = shallowRef<{ use: 'place' | 'replace' | 'mix'; at: Vec3 | null } | null>(null)
  /** Copies that would be made, to be seen before they are. */
  readonly preview = shallowRef<MapObject[]>([])
  readonly measured = shallowRef<Vec3[]>([])
  readonly repeat = reactive<Repeat>({ pattern: 'row', count: 5, gap: 6, direction: 90, rows: 1, radius: 10, turns: true, followsGround: true, path: null, aside: 8, isBothSides: false })
  readonly shuffle = reactive<Shuffle>({ turn: 180, move: 0, minSize: 1, maxSize: 1 })

  readonly gizmo = ref<'move' | 'turn' | 'scale'>('move')
  readonly snap = reactive({ isOn: false, move: 1, turn: 15, scale: 0.1, pivot: 'pivot' as 'pivot' | 'center', space: 'global' as 'global' | 'local' | 'grid', followsGround: false, leans: false, toObjects: false })
  readonly brush = reactive<Brush & { steadiness: number; pressure: 'strength' | 'size' | 'off'; hasPen: boolean }>({ radius: 50, strength: 0.4, hardness: 0.1, isSquare: false, falloff: 'smooth', roughness: 0, steadiness: 0, pressure: 'strength', hasPen: false })
  readonly limits = reactive<Limits & { isShown: boolean }>({ isOn: false, minHeight: 0, maxHeight: 200, minSlope: 0, maxSlope: 90, fade: 0.2, isShown: true })
  readonly sculpt = reactive({ mode: 'raise' as SculptMode | 'ramp' | 'stamp', height: 10, movesObjects: true, movesCoast: true, followsSlope: false, fill: 'both' as Fill, step: 8, beach: 40 })
  readonly stamp = reactive(new Stamps())
  readonly paint = reactive({ layer: 'splat' as PaintLayer | 'look', look: 'meadow', looksGround: true, looksBiome: true, looksTopology: true, looksFit: false, splat: 4, biome: 1, topology: 1 << 5, isErasing: false, waterLevel: 5, waterFits: false, opacity: 0.55, spawns: '' })
  /** What comes up by itself on a server, and where. Empty without the game's files. */
  readonly spawnRules = shallowRef<SpawnRule[]>([])
  readonly place = reactive({ path: '', custom: null as CustomPrefab | null, category: 'Decor', isScatter: false, randomTurn: true, leans: false, minScale: 1, maxScale: 1, offset: 0, turn: 0, spacing: 8, density: 0.5, spacesBySize: true, grounds: 0, biomes: 0, erasesAll: false, mix: shallowReactive<MixItem[]>([]) })
  /** Whether monuments bring their land along when they are placed and moved, and which parts of it. */
  readonly land = reactive({ isOn: true, parts: { height: true, splat: true, biome: true, topology: true, alpha: true } as LandParts })
  /** How the monument that is about to be placed stands on the land. */
  readonly seat = shallowRef<MonumentSeat | null>(null)
  readonly route = reactive({ kind: 'road' as Exclude<RouteKind, 'other' | 'powerline'>, key: null as number | null, isDrawing: false, points: 0, reach: 0, shape: true, ground: true, topology: true })
  readonly logic = reactive({ tab: 'cargo' as LogicTab, key: null as number | null, isDrawing: false, /** Whether the route that was just drawn ended where it began. */ isLoop: false, points: 0, object: null as number | null, from: null as { object: number; output: number } | null, color: 'Yellow' as WireColor })
  /** The shape zones are drawn in, and what they start with. */
  readonly zones = reactive({ shape: 'sphere' as ZoneShape, preset: 'safe' })
  readonly view = reactive({ grid: false, contours: false, wireless: false, labels: true, growth: true, spawns: false, zones: false, zoneRange: 600, hour: 11, fog: true, water: true })
  /** Shared with the 3D map, but for the fog. */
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
    this.hidden.value = this.locked.value = new Set()
    this.menu.value = this.quick.value = null
    this.measured.value = []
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

  selectAll() {
    this.tool.value = 'select'
    const { value: untouchable } = this.untouchable
    this.selection.value = new Set(untouchable.size ? [...this.document.value!.objects.keys()].filter((x) => !untouchable.has(x)) : this.document.value!.objects.keys())
  }

  invertSelection() {
    const { value: selection } = this.selection
    const { value: untouchable } = this.untouchable
    this.tool.value = 'select'
    this.selection.value = new Set([...this.document.value!.objects.keys()].filter((x) => !selection.has(x) && !untouchable.has(x)))
  }

  /** The prefabs that make sense on a map. */
  readonly placeable = computed(() => this.prefabs.paths.value.filter(isUseful))

  /** Puts something in the hand, for the next clicks on the map. */
  take(what: string | CustomPrefab) {
    const { place } = this
    // A size turned with the wheel was for the last one. One at random stays.
    if (place.minScale === place.maxScale) place.minScale = place.maxScale = 1
    place.custom = typeof what === 'string' ? null : what
    place.path = typeof what === 'string' ? what : ''
    place.category = typeof what === 'string' ? categoryOf(what) : 'Decor'
  }

  /** The same from a list: a second click puts it back, and while scattering it is one more to scatter. */
  choose(what: string | CustomPrefab) {
    const { place } = this
    const isSame = (x: Pick<MixItem, 'path' | 'custom'>) => (typeof what === 'string' ? x.path === what && !x.custom : x.custom?.id === what.id)
    if (place.isScatter) {
      const at = place.mix.findIndex(isSame)
      if (at < 0) this.addToMix(what)
      else if (this.tool.value === 'place') place.mix.splice(at, 1)
    } else if (isSame(place)) Object.assign(place, { path: '', custom: null })
    else this.take(what)
    this.tool.value = 'place'
  }

  addToMix(what: string | CustomPrefab) {
    const isPath = typeof what === 'string'
    this.place.mix.push({ path: isPath ? what : '', custom: isPath ? null : what, category: isPath ? categoryOf(what) : 'Decor', weight: 5 })
  }

  private get pickedKeys() {
    return this.selected.value.map((x) => x.key)
  }

  // ---------- Hiding and locking ----------

  /** What is hidden can't be selected anymore. */
  hide(keys: Iterable<number> = this.pickedKeys) {
    this.hidden.value = new Set([...this.hidden.value, ...keys])
    this.letGo()
  }

  lock(keys: Iterable<number> = this.pickedKeys) {
    this.locked.value = new Set([...this.locked.value, ...keys])
    this.letGo()
  }

  show(keys: Iterable<number>) {
    const next = new Set(this.hidden.value)
    for (const key of keys) next.delete(key)
    this.hidden.value = next
  }

  unlock(keys: Iterable<number>) {
    const next = new Set(this.locked.value)
    for (const key of keys) next.delete(key)
    this.locked.value = next
  }

  /** Everything else is hidden. */
  showOnly() {
    const { value: selection } = this.selection
    if (selection.size) this.hidden.value = new Set([...this.document.value!.objects.keys()].filter((x) => !selection.has(x)))
  }

  private letGo() {
    const { value: untouchable } = this.untouchable
    if ([...this.selection.value].some((x) => untouchable.has(x))) this.selection.value = new Set([...this.selection.value].filter((x) => !untouchable.has(x)))
  }

  // ---------- Arranging ----------

  /** The room something takes up, as far as its shape is known. */
  boundsOf(object: MapObject) {
    const path = this.prefabs.pathOf(object.prefab)
    return boundsIn(this.prefabs.shown(object), path ? this.boxOf(path) : null)
  }

  /** The same, but null where it would be a guess. */
  knownBoundsOf(object: MapObject) {
    const path = this.prefabs.pathOf(object.prefab)
    const box = path && this.boxOf(path)
    return box ? boundsIn(this.prefabs.shown(object), box) : null
  }

  private put(name: string, objects: MapObject[], series = '') {
    if (objects.length) this.document.value!.edit(name, () => this.document.value!.change('objects', objects), series)
  }

  private readonly ownBounds = (object: MapObject) => this.boundsOf(object)

  align(axis: Axis, side: -1 | 0 | 1) {
    this.put('Align', align(this.selected.value, this.ownBounds, axis, side))
  }

  distribute(axis: Axis) {
    this.put('Space evenly', distribute(this.selected.value, this.ownBounds, axis))
  }

  stack() {
    this.put('Stack', stack(this.selected.value, this.ownBounds))
  }

  lineUp() {
    this.put('Put in a row', lineUp(this.selected.value, this.ownBounds))
  }

  mirror(axis: 0 | 2) {
    this.put('Mirror', mirror(this.selected.value, axis))
  }

  shuffled() {
    const document = this.document.value!
    this.put('Vary', shuffle(this.selected.value, this.shuffle, (x, z) => document.heightAt(x, z), (x) => this.prefabs.shown(x)))
  }

  /** Moves everything selected by this much. */
  nudge(by: Vec3) {
    this.update('Nudge', (x) => ({ position: x.position.map((v, i) => Math.round((v + by[i]) * 10000) / 10000) as Vec3 }), 'nudge')
  }

  /** The copies `repeat` would make, as objects without keys of their own. */
  copiesOf(): MapObject[][] {
    const { value: document } = this.document
    const { value: selected } = this.selected
    const { repeat } = this
    if (!document || !selected.length || selected.length > MOST_REPEATED) return []
    const middle = middleOf(selected)
    const line = repeat.pattern === 'path' && repeat.path !== null ? document.paths.get(repeat.path)?.nodes ?? null : null
    const above = middle[1] - document.heightAt(middle[0], middle[2])
    const half = document.size / 2
    return stepsOf(repeat, line, middle).slice(0, Math.floor(MOST_REPEATED / selected.length)).flatMap((step) => {
      const { elements } = step
      const [x, z] = [middle[0] + elements[12], middle[2] + elements[14]]
      if (Math.abs(x) > half || Math.abs(z) > half) return []
      // Along a road they stand on the ground next to it, and not as high over it as the first one happens to be.
      const isAlong = repeat.pattern === 'path'
      const lift = repeat.followsGround ? document.heightAt(x, z) + (isAlong ? 0 : above) - middle[1] - elements[13] : 0
      return [stepped(selected, step, middle, lift)]
    })
  }

  /** Makes them. */
  makeCopies() {
    const document = this.document.value!
    const { value: selected } = this.selected
    const copies = this.copiesOf()
    if (!copies.length) return
    const logic = takeLogic(document.logic.values(), selected.map((x) => x.key))
    const clips = selected.map(({ key: _, ...x }) => x)
    const made: MapObject[] = []
    document.edit('Repeat', () => {
      for (const copy of copies) {
        const objects = this.regrouped(copy)
        document.change('objects', objects)
        if (logic.length) document.change('logic', giveLogic(logic, clips, objects, document.nextKey))
        made.push(...objects)
      }
    })
    this.selection.value = new Set([...selected, ...made].map((x) => x.key))
    this.preview.value = []
  }

  /** New keys, and groups of their own. */
  private regrouped(objects: Clip[]): MapObject[] {
    const document = this.document.value!
    const groups = new Map<number, number>()
    // Copies keep RustEdit's wires among themselves.
    const set = document.nextKey()
    return objects.map((x) => {
      let { group } = x
      if (group !== undefined) {
        if (!groups.has(group)) groups.set(group, document.nextKey())
        group = groups.get(group)
      }
      return { ...x, group, old: x.old && { ...x.old, set }, key: document.nextKey() }
    })
  }

  /** Copies of what is selected, each at another place, as one step. They are selected afterwards. */
  addCopies(objects: MapObject[]) {
    const document = this.document.value!
    const logic = takeLogic(document.logic.values(), objects.map((x) => x.key))
    const made = this.regrouped(objects)
    document.edit('Duplicate', () => {
      document.change('objects', made)
      document.change('logic', giveLogic(logic, objects.map(({ key: _, ...x }) => x), made, document.nextKey))
    })
    this.selection.value = new Set(made.map((x) => x.key))
    return made
  }

  /** Puts another prefab in the place of everything selected. */
  replaceWith(path: string) {
    const document = this.document.value!
    const { value: selected } = this.selected
    if (!selected.length) return
    const prefab = prefabId(path)
    const category = categoryOf(path)
    // What was wired or filled was another thing.
    document.edit('Replace', () => {
      document.change('objects', [], selected.map((x) => x.key))
      document.change('objects', selected.map((x) => ({ ...x, prefab, category })))
    })
    noteUsed(path)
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
    const plan: BreakPlan = { objects, parts: new Map(), lost: [], count: 0, spawned: new Map(), spawnedCount: 0, isReading: true, hasMonument: false, problem: '' }
    this.breaking.value = plan
    try {
      const lost = new Map<string, number>()
      for (const path of new Set(objects.map((x) => this.prefabs.pathOf(x.prefab)!))) {
        const found = await client.parts(path)
        if (found.parts.length > 1) {
          plan.parts.set(path, found.parts)
          // Only what is in the game now can be placed.
          plan.spawned.set(path, (await spawnedIn(path, found.parts)).filter((x) => this.prefabs.pathOf(prefabId(x.path))))
        }
        for (const { name, count } of found.parts.length > 1 ? found.lost : []) lost.set(name, (lost.get(name) ?? 0) + count)
      }
      plan.lost = [...lost].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
      plan.hasMonument = [...plan.parts.keys()].some((x) => MONUMENT.test(x))
      plan.count = this.piecesOf(plan, false).length
      plan.spawnedCount = this.piecesOf(plan, true).length - plan.count
    } catch (ex) {
      plan.problem = `It couldn’t be read. ${(ex as Error).message}`
    }
    if (this.breaking.value === plan) this.breaking.value = { ...plan, isReading: false }
  }

  /** The objects a plan puts in the place of others, without keys. */
  private piecesOf({ objects, parts, spawned }: BreakPlan, withSpawned: boolean): Omit<MapObject, 'key'>[] {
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
      if (withSpawned) {
        for (const part of spawned.get(path) ?? []) pieces.push({ prefab: prefabId(part.path), category: 'Decor', ...placeOfMatrix(new Matrix4().fromArray(part.matrix).premultiply(place)), scale: [1, 1, 1] })
      }
      // The map only has a name for whole monuments.
      if (MONUMENT.test(path)) pieces.push({ prefab: prefabId(MARKER), category: readableName(path), position: object.position, rotation: [0, 0, 0], scale: [1, 1, 1] })
      return pieces
    })
  }

  /** Puts the prefabs something is made of in its place, to be changed one by one. */
  breakApart(withSpawned: boolean) {
    const { value: plan } = this.breaking
    const { value: document } = this.document
    this.breaking.value = null
    if (!plan || !document || !plan.count) return
    const pieces = this.piecesOf(plan, withSpawned).map((x): MapObject => ({ ...x, key: document.nextKey() }))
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
    if (route?.kind === 'cargo' || route?.kind === 'bradley' || route?.kind === 'route') return this.focus(route.nodes[0], route.kind === 'cargo' ? 600 : route.kind === 'bradley' ? 120 : 50)
    if (route?.kind === 'zone') return this.focus(route.position, Math.max(45, Math.sqrt(areaOf(outlineOf(route))) * 1.8, route.shape === 'sphere' ? 0 : (route.top - route.position[1]) * 1.6))
    if (this.selected.value.length) void this.focusObjects()
  }

  /** From where all of them can be seen, by their size. */
  private async focusObjects() {
    const { value: selected } = this.selected
    const unknown = new Set(selected.length > MOST_TO_READ ? [] : selected.filter((x) => !this.knownBoundsOf(x)).flatMap((x) => this.prefabs.pathOf(x.prefab) ?? []))
    // Most were read when they were drawn. The camera doesn't wait long for the others.
    if (unknown.size) await Promise.race([this.readShapes(unknown), new Promise((resolve) => setTimeout(resolve, 400))])
    if (this.selected.value !== selected) return
    const all = new Box3()
    for (const x of selected) {
      const isLarge = MONUMENT.test(this.prefabs.pathOf(x.prefab) ?? '') || x.category === 'Monument'
      all.union(this.knownBoundsOf(x) ?? boundsIn(this.prefabs.shown(x), isLarge ? LIKELY_MONUMENT : LIKELY_OBJECT))
    }
    const middle = all.getCenter(new Vector3())
    // The camera looks at the ground or the sea over what is below it, so it needs to see that much farther.
    const depth = Math.max(0, this.document.value!.heightAt(middle.x, middle.z)) - middle.y
    const reach = all.getSize(new Vector3()).length() / 2
    this.focus([middle.x, middle.y, middle.z], Math.max(NEAREST_LOOK, reach * 1.6 + Math.max(0, depth)))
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
    const objects = this.regrouped(clips.map((x) => ({ ...x, position: x.position.map((v, i) => v + move[i]) as Vec3 })))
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
  objectsAt(position: Vec3, turn: number, scale: number, isOnGround = true, what: Placeable = this.place): MapObject[] {
    const document = this.document.value!
    const { path, custom, category } = what
    const { leans, offset } = this.place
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
  logicAt(objects: MapObject[], { custom }: Placeable = this.place): LogicItem[] {
    return custom?.logic ? giveLogic(custom.logic, custom.objects, objects, this.document.value!.nextKey) : []
  }

  readonly idOf = (path: string) => prefabId(path)

  /** How wide something is, for the room it needs next to others. */
  reachOf({ path, custom }: Placeable) {
    if (custom) return Math.max(1, ...custom.objects.map((x) => Math.hypot(x.position[0], x.position[2]) * 2))
    const box = this.boxOf(path)
    return box ? Math.max(box.max.x - box.min.x, box.max.z - box.min.z) : 0
  }

  /** How far from their middle the selected objects are, for the land to save with them. */
  readonly reachOfSelected = computed(() => {
    const { value: selected } = this.selected
    if (!selected.length) return 0
    const [x, , z] = middleOf(selected)
    return selected.reduce((most, { position }) => Math.max(most, Math.hypot(position[0] - x, position[2] - z)), 0)
  })

  /** `radius` is how far around their middle the land comes along. Without it none does. */
  saveAsPrefab(name: string, radius = 0) {
    const { value: selected } = this.selected
    if (!selected.length) return
    const [x, , z] = middleOf(selected)
    const y = Math.min(...selected.map((o) => o.position[1]))
    const logic = takeLogic(this.document.value!.logic.values(), selected.map((o) => o.key)).map((item) => (item.kind === 'wire' ? { ...item, points: item.points.map((p): Vec3 => [p[0] - x, p[1] - y, p[2] - z]) } : item))
    const { grids, size } = this.document.value!
    const land = radius ? captureLand(grids, size, [x, y, z], radius) : undefined
    addCustomPrefab({ name, logic, land, objects: selected.map((o) => ({ prefab: o.prefab, category: o.category, position: [o.position[0] - x, o.position[1] - y, o.position[2] - z], rotation: o.rotation, scale: this.prefabs.shown(o).scale, isScaled: o.isScaled })) })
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

  /** Puts a picture on each of these signs, or takes it away. `at` is which one, of those that have several. */
  setPictures(keys: number[], at: number, pictureOf: (key: number) => { picture: string | null; count: number }) {
    const document = this.document.value!
    const known = new Map([...document.logic.values()].flatMap((x): [number, ObjectOptions][] => (x.kind === 'options' ? [[x.object, x]] : [])))
    const items = keys.filter((x) => document.objects.has(x)).map((object): ObjectOptions => {
      const options = known.get(object) ?? { key: document.nextKey(), kind: 'options', object }
      const { picture, count } = pictureOf(object)
      const pictures = Array.from({ length: count }, (_, i) => (i === at ? picture : (options.pictures?.[i] ?? null)))
      return { ...options, pictures: pictures.some(Boolean) ? pictures : undefined }
    })
    if (items.length) document.edit('Change picture', () => document.change('logic', items))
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
  /** By path, what a server would put there. */
  spawned: Map<string, SpawnedPart[]>
  /** How many more it would be with those. */
  spawnedCount: number
  isReading: boolean
  hasMonument: boolean
  problem: string
}

/** Copies made at once. */
const MOST_REPEATED = 5000
/** Of the shapes of more objects than this only the known ones count. */
const MOST_TO_READ = 50
/** The camera doesn't go closer than this to look at something, in meters. */
const NEAREST_LOOK = 4
/** What the camera looks at where a shape isn't known. */
const LIKELY_OBJECT = new Box3(new Vector3(-1.1, 0, -1.1), new Vector3(1.1, 2.6, 1.1))
const LIKELY_MONUMENT = new Box3(new Vector3(-60, 0, -60), new Vector3(60, 30, 60))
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
