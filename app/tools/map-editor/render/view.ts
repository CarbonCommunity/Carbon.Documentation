import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { effectScope, shallowRef, watch, watchEffect } from 'vue'
import { Doors, isDoorPath, type PlacedDoor } from '../../control-panel/map3d/render/doors'
import { MapScene } from '../../control-panel/map3d/render/map-scene'
import { closeMemory, openMemory } from '../../control-panel/map3d/render/memory-budget'
import { Navigation, type Pose, type Side } from '../../control-panel/map3d/render/navigation'
import { outfit } from '../../control-panel/map3d/outfit'
import type { PlayerState } from '../../control-panel/map3d/render/player'
import { type HeldShape, Shapes } from '../../control-panel/map3d/render/shapes'
import { flySettings, viewerSettings, walkSettings } from '../../control-panel/map3d/settings'
import type { MapWorldInfo, Monument, SplatType } from '../../control-panel/map3d/world/map-data'
import { gridOf, skyAt } from '../../control-panel/map3d/world/places'
import type { AssetClient } from '../../rust-files/client'
import type { ProceduralAssets } from '../../rust-files/library'
import { splitSkin } from '../../rust-files/skin'
import { type Editor, middleOf } from '../editor'
import { FAR_ZONES } from '../ui/views'
import { prefabId } from '../../server/protocol'
import type { Vec3 } from '../format/world-file'
import type { Change, MapDocument, MapPathItem } from '../model/document'
import { T, TOPOLOGIES } from '../model/layers'
import type { BradleyPath, CargoPath, LogicItem, NpcRoute } from '../model/logic'
import type { Rect } from '../model/grids'
import type { MapObject } from '../model/objects'
import { countOf, distance, drawnPath, evenly, flatDistance, isLoop, nextName, routeColor, routeKind, ROUTES, settle, smoothLine, weightsOf, without } from '../model/routes'
import type { Axis } from '../model/arrange'
import { noteUsed } from '../model/favourites'
import { Near } from '../model/near'
import { matrixOf, mirrored, placeOfMatrix, quaternionOf } from '../model/transform'
import { isLabelled, namedOn } from '../model/named'
import { reshaped } from '../model/zones'
import { sample } from '../terrain/brush'
import { applyRoadbed } from '../terrain/roadbed'
import { LandMemory, moveRoadbed } from '../terrain/roadbed-move'
import { shaping } from '../check/footing'
import { fitsLand, guessUnder, laidUnder, LandTrial, layLand, onlyParts, partsIn, type Standing } from '../terrain/monument-land'
import { MONUMENT, type MonumentSeat, seatHeight, seatOf } from '../terrain/monument-seat'
import { type Boxed, snapBox, snapTo } from './box-snap'
import { type Mark, Outlines } from './outline'
import { BrushTool } from './brush-tool'
import { Crowd } from './crowd'
import { DepthProbe, type Seen } from './depth-probe'
import { fieldOf, GroundLayer, placeOf } from './ground-layer'
import { Dots, type Line, Lines } from './lines'
import { GrowthLayer } from './growth-layer'
import { SpawnLayer } from './spawn-layer'
import { ObjectLayer } from './object-layer'
import { GroundOverlay } from './overlay'
import { Readout } from './readout'
import { Scatter } from './scatter'
import { Tape } from './tape'
import { ZoneTool } from './zone-tool'

/** Metres around the camera that the list can show on its own. */
const NEAR_CAMERA = 60
/** Pixels the pointer may move and still count as a click. */
const CLICK = 4
/** Pixels around a point or line that count as on it. */
const GRAB = 11
/** Objects that are drawn while they are being moved. More only show their boxes, which move as one. */
const MOST_HELD = 4000
/** Objects that are outlined along their own edges. More get boxes. */
const MOST_OUTLINED = 300
/** Whole monuments among them. */
const MOST_WHOLE = 3
/** The most monuments that show their land while they are moved. */
const MOST_LANDS = 6
/** The ground under them is painted once they rest for so long, if that takes a while (ms). */
const PAINT_AFTER = 90
/** What is larger than this (m) casts no shadow while it is held: it would be drawn over most of those there are, every frame. */
const MOST_SHADOW = 20
/** What was put down stays this long (ms) after the map has it, which draws it a moment later. */
const LEFT_FOR = 400
/** Prefabs whose shape is read at once, for the boxes around them. */
const MOST_READ = 80
/** How often what is under the pointer is looked up (ms). */
const HOVER_EVERY = 45
/** A click this soon after another one is a double click (ms). */
const DOUBLE = 420
/** Green goes unseen on grass, so what is picked is this on the map. */
const PICKED = '#ffd54a'
/** Holes in the ground, while they are painted. */
const HOLES = '#ff5a3c'
/** How much slower everything that is dragged goes with Ctrl. */
const FINE = 0.1
/** How often the numbers of the place under the mouse change (ms). */
const SPOT_TIME = 60
const WIRES: Record<string, string> = { Gray: '#9a9a9a', Red: '#e04a3f', Green: '#58b95a', Blue: '#4a7fe0', Yellow: '#e8c93f', Pink: '#ee7fb5', Purple: '#9a5fd0', Orange: '#ee8a3a', White: '#f2f2f2', LightBlue: '#7fd0ee', Invisible: '#5b5b5b' }

/** The points of a road, a ship's way or a patrol, whatever they belong to. */
interface Route {
  nodes: Vec3[]
  isClosed: boolean
  isSea: boolean
  set: (nodes: Vec3[], name: string) => void
}

/** The 3D view of the editor, and what the mouse does in it. */
export class EditorView {
  readonly scene: MapScene
  private readonly overlay = new GroundOverlay()
  private readonly probe: DepthProbe
  private readonly gizmo: TransformControls
  private readonly handle = new THREE.Object3D()
  private isCtrl = false
  private isShift = false
  private readonly outlines: Outlines
  /** Around what is selected. */
  private readonly picks: Mark
  /** Around what a click would select. */
  private readonly hoverMark: Mark
  /** Around copies that aren't made yet. */
  private readonly copyMark: Mark
  private readonly readout: Readout
  private readonly tape: Tape
  private readonly tapeLines = new Lines()
  private readonly tapeDots = new Dots()
  private readonly scattering: Scatter
  private near: Near | null = null
  private readonly routes = new Lines()
  private readonly sketch = new Lines()
  private readonly wires = new Lines()
  private readonly dots = new Dots()
  private readonly zones: ZoneTool
  private readonly scope = effectScope()
  private readonly raycaster = new THREE.Raycaster()
  private readonly looking = new THREE.Vector3()
  private readonly navigation: Navigation
  private placed: number[] = []
  private readonly frame: HTMLDivElement
  private document: MapDocument | null = null
  private info: MapWorldInfo | null = null
  private ground: GroundLayer | null = null
  private objects: ObjectLayer | null = null
  private shapes: Shapes | null = null
  private procedural: ProceduralAssets | null = null
  private stopListening = () => {}
  private isDisposed = false

  private readonly pointer = new THREE.Vector2()
  private isOver = false
  /** What the left button is doing. */
  private press: { x: number; y: number; isDrag: boolean; keys: { shift: boolean; ctrl: boolean } } | null = null
  private readonly brushes: BrushTool
  private isScattering = false
  private lastSpot: Vec3 | null = null
  private spotShown = -Infinity
  /** The points of a line that is being drawn. */
  private points: Vec3[] = []
  /** The point of a route under the pointer when it went down, and where on the ground that was. */
  private grabbed: { index: number; start: Vec3 } | null = null
  /** Points of a route on their way, by the gizmo or the pointer. */
  private bending: { nodes: Vec3[]; weights: number[]; start: THREE.Matrix4; now: Vec3[] } | null = null
  private bends = 0
  private land = new LandMemory()
  private moving: { objects: MapObject[]; matrices: THREE.Matrix4[]; start: THREE.Matrix4; heights: number[]; crowd: Crowd | null; now: THREE.Matrix4[]; from: THREE.Vector2; sticksAt: THREE.Vector2 | null; wait: number; isEnding: boolean; isCopy: boolean; isStale: boolean; isRough: boolean; isFinal: boolean; isCancelled: boolean; room: Boxed | null; isFlush: boolean; isTilted: boolean; /** What each turns and grows around. Null when that is the handle, for all. */ around: Around[] | null; /** From where they stand to the handle. */ lift: THREE.Vector3; /** The monuments among them that bring their land along. */ lands?: { i: number; seat: MonumentSeat }[] } | null = null
  /** The land as it would be with what is held where it is now. */
  private trial: LandTrial | null = null
  private trialState = ''
  private trialAt = 0
  private trialTook = 0
  /** What the ground was painted for, and when that was. */
  private paintedState = ''
  private paintedAt = 0
  private paintTook = 0
  /** Where what is about to be placed would stand. */
  private ghostStands: Standing['object'] | null = null
  /** Whether it is shown where players can't build and nothing spawns. */
  private readonly showsMarks = shallowRef(false)
  /** The step that puts the land under what was just put down, while it goes on. */
  private laying: Promise<void> | null = null
  private readonly seats = new Map<string, MonumentSeat | null>()
  private ghost: { id: string; prefab: number; group: THREE.Group; release: () => void } | null = null
  /** Where the button went down while placing. Dragging from there turns it. */
  private anchor: { spot: Vec3; facing: number | null } | null = null
  private ghostId = ''
  private turn = 0
  private size = 1
  private isRoutesDirty = true
  private isWiresDirty = true
  private isMonumentsDirty = true

  constructor(
    container: HTMLElement,
    private readonly editor: Editor,
    readonly events: { onLoad: (text: string, done: number, total: number) => void; onProblem: (text: string) => void; onLost: () => void; onTurn: (heading: number, pitch: number) => void; onWalk: (isOn: boolean) => void; onAim: (text: string) => void; onPace: (pace: number) => void; onNoclip: (isOn: boolean) => void; onPlayer: (state: PlayerState) => void }
  ) {
    const graphics = () => viewerSettings({ ...editor.graphics, fog: editor.view.fog })
    this.scene = new MapScene(container, graphics(), openMemory())
    this.scope.run(() => {
      watch(graphics, (value) => this.scene.setSettings(value))
      watch(() => walkSettings(editor.graphics), (value) => this.scene.setWalkSettings(value), { immediate: true })
    })
    this.scene.terrainOverlay = this.overlay
    this.scene.onFrame = this.update
    this.scene.onContextLost = () => events.onLost()
    this.outlines = new Outlines(this.scene)
    this.hoverMark = this.outlines.add('#ffffff', 1.5)
    this.copyMark = this.outlines.add('#7fd0ee', 1.5)
    this.picks = this.outlines.add(PICKED)
    this.scene.onDrawn = this.outlines.draw
    this.scene.onWalkChange = this.onWalk
    this.scene.onNoclipChange = (isOn) => events.onNoclip(isOn)
    this.scene.player.onState = (state) => events.onPlayer(state)
    document.addEventListener('pointerlockchange', this.onLock)
    this.probe = new DepthProbe(this.scene)
    this.scene.surfaceAt = (at) => this.probe.surfaceAt(at)
    const { controls, renderer, camera } = this.scene
    this.navigation = new Navigation(this.scene, { middle: () => this.middle(), altClick: (event) => this.pickUp(event), rightClick: (event) => void (event.shiftKey ? this.listUnder(event) : this.openMenu(event)) })
    this.navigation.onPace = events.onPace
    this.scope.run(() => watch(() => flySettings(editor.graphics), (value) => this.navigation.setFlySettings(value), { immediate: true }))
    const canvas = renderer.domElement
    canvas.setAttribute('aria-label', 'The map. Alt and the left button go around the selection, the right button looks around, the middle one moves the view and the wheel zooms.')
    this.gizmo = new TransformControls(camera, canvas)
    this.gizmo.setSize(0.9)
    this.scene.scene.add(this.handle, this.gizmo.getHelper())
    this.gizmo.addEventListener('dragging-changed', ({ value }) => {
      controls.enabled = !value
      if (value) this.startMove()
      else {
        this.endMove()
        this.setFine(false)
      }
    })
    this.gizmo.addEventListener('objectChange', () => this.move())
    this.slowDown()
    this.readout = new Readout(container)
    this.tape = new Tape(container, this.tapeLines, this.tapeDots)
    this.tapeDots.points.visible = false
    this.scattering = new Scatter(editor)
    this.scene.root.add(this.picks.boxes.mesh, this.hoverMark.boxes.mesh, this.copyMark.boxes.mesh, this.tapeLines.group, this.tapeDots.points, this.routes.group, this.sketch.group, this.wires.group, this.dots.points)
    this.dots.points.visible = false
    this.zones = new ZoneTool({
      root: this.scene.root, camera, container, editor,
      document: () => this.document,
      onScreen: (at) => this.onScreen(at),
      pointer: () => this.pointerOnScreen,
      aim: () => (this.raycaster.setFromCamera(this.pointer, camera), this.raycaster),
    })
    this.frame = document.createElement('div')
    this.frame.className = 'map-editor-frame'
    this.frame.hidden = true
    container.append(this.frame)
    // Before the camera controls hear of it.
    canvas.addEventListener('pointerdown', this.onDown, true)
    window.addEventListener('keydown', this.onHeld)
    window.addEventListener('keyup', this.onHeld)
    canvas.addEventListener('pointermove', this.onMove)
    // Not only on the canvas: the name of a monument can lie under the pointer by then, and the stroke would never end.
    window.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('pointercancel', this.onUp)
    canvas.addEventListener('pointerleave', this.onLeave)
    canvas.addEventListener('dblclick', this.onDouble)
    canvas.addEventListener('contextmenu', stop)
    this.brushes = this.scope.run(() => new BrushTool(this.scene, container, editor, this.overlay, { document: () => this.document, ground: () => this.ground, pick: (x, y) => this.pickAt(x, y), isFree: () => this.isOver && !this.press && !this.isFlying && !this.isWalking }))!
    canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
    this.editor.focus = (position, far) => this.scene.focus(position, far)
    this.editor.listUnder = (clientX, clientY) => void this.listUnder({ clientX, clientY })
    this.editor.finishDrawing = () => this.finishDrawing()
    this.editor.cancelDrawing = () => this.cancelDrawing()
    this.editor.removeNodes = () => this.removeNodes()
    this.editor.pickAllNodes = () => this.pickNodes(this.route()?.nodes.keys() ?? [])
    this.editor.setNode = (axis, value) => this.setNode(axis, value)
    this.editor.dragOver = (event) => this.dragOver(event)
    this.editor.dropPrefab = (event) => this.drop(event)
    this.editor.nearCamera = () => {
      const { position: { x, y, z } } = this.scene.camera
      const far = ({ position }: MapObject) => Math.hypot(position[0] - x, position[1] - y, position[2] + z)
      // Seen from high up, what is close is what is below.
      const reach = Math.max(NEAR_CAMERA, (y - this.document!.heightAt(x, -z)) * 0.7)
      return this.near?.around(x, -z, reach).sort((a, b) => far(a) - far(b)) ?? []
    }
    this.editor.boxOf = (path) => this.shapes?.peek(path)?.box ?? null
    this.editor.placeHere = (spot) => this.placeAt(spot)
    this.editor.readShapes = (paths) => Promise.all([...paths].map((x) => this.shapes?.of(x)))
    this.scope.run(() => this.watch())
  }

  private watch() {
    const { editor } = this
    watch(outfit, ({ worn, isKept }) => {
      this.scene.player.wear(worn)
      this.scene.player.keep(isKept)
    }, { immediate: true })
    editor.skins.onChange = this.showSkins
    watch(editor.document, (value) => this.open(value), { immediate: true })
    // Before what goes by them.
    watch([() => editor.route.key, () => editor.logic.key, () => editor.logic.tab, editor.tool], () => (editor.nodes.value = NONE), { flush: 'sync' })
    watch([editor.selection, editor.nodes, editor.tool, editor.gizmo, () => editor.snap.pivot, () => editor.snap.space], () => this.showSelection())
    watch(editor.nodes, () => (this.isRoutesDirty = true))
    watch(editor.hidden, (keys) => {
      void this.objects?.hide(keys)
      this.forget()
    })
    watch([editor.selection, editor.tool, editor.locked], () => this.forget())
    watch(editor.selection, (keys) => this.objects?.showZonesOf(keys))
    watch(editor.pointed, (key) => {
      const object = key === null ? undefined : this.document?.objects.get(key)
      this.outline(this.hoverMark, object ? [object] : [])
      this.forget()
    })
    watch(editor.preview, (objects) => this.outline(this.copyMark, objects))
    // How much room each needs, before the brush asks.
    watch([() => editor.place.mix.map((x) => x.path), () => editor.place.isScatter, editor.client], ([paths, isScatter]) => isScatter && void editor.readShapes(paths.filter(Boolean)))
    watch(() => [editor.view.zones, editor.view.zoneRange], () => this.showZones())
    watch(() => editor.view.growth, (isShown) => this.growth?.show(isShown))
    watch(() => editor.view.spawns, () => this.showSpawns())
    watch(() => editor.view.water, (isShown) => (this.scene.showsWater = isShown), { immediate: true })
    watch([editor.tool, () => editor.logic.tab, () => editor.logic.key, () => editor.view.zones], () => (this.zones.isDirty = true))
    watch(() => editor.logic.isDrawing, () => this.zones.cancel())
    watchEffect(() => {
      // Moving goes by steps in inSteps().
      const { isOn, turn, scale } = this.steps
      this.gizmo.setRotationSnap(isOn ? turn * THREE.MathUtils.DEG2RAD : null)
      this.gizmo.setScaleSnap(isOn ? scale : null)
    })
    watchEffect(() => {
      const { sun, moon } = skyAt(editor.view.hour)
      this.scene.setTime(sun, moon, editor.view.hour)
    })
    watchEffect(() => {
      const size = editor.document.value?.size ?? 0
      this.overlay.lines.draw(size, editor.view.grid && size ? gridOf(size).square : 0, editor.view.contours)
      this.scene.setMarkersEnabled(editor.view.labels && !this.isWalking)
    })
    watch(editor.client, () => this.seats.clear(), { flush: 'sync' })
    watch([editor.selected, editor.client], ([selected]) => this.readSeats(selected))
    watchEffect(() => {
      const { layer, topology, opacity, spawns } = editor.paint
      if (this.showsMarks.value) return this.overlay.show('topology', 0.09, T.Monument, PICKED)
      // Trees and ore have no name of their own, so nothing picked must not find them.
      const rules = spawns ? editor.spawnRules.value.filter((x) => x.group === spawns || x.name === spawns) : []
      if (editor.tool.value === 'paint' && rules.length) return this.overlay.showSpawns(rules, opacity, SPAWN_COLORS[rules[0].group])
      if (editor.tool.value === 'paint' && layer === 'alpha') return this.overlay.show('holes', opacity, 0, HOLES)
      if (editor.tool.value !== 'paint' || layer === 'water' || layer === 'look') return this.overlay.show('none', 0)
      if (layer !== 'topology') return this.overlay.show(layer === 'splat' ? 'ground' : 'biome', opacity)
      const only = TOPOLOGIES.find((x) => 1 << x.index === topology)
      this.overlay.show('topology', opacity, topology, only?.color ?? PICKED)
    })
    watch([() => editor.route.key, () => editor.logic.key, () => editor.logic.tab, () => editor.logic.object, () => editor.tool.value], () => {
      this.isRoutesDirty = this.isWiresDirty = true
    })
    watch([() => editor.route.isDrawing, () => editor.logic.isDrawing, editor.tool], () => this.setPoints([]))
    watch([editor.tool, () => editor.place.path, () => editor.place.custom, () => editor.place.isScatter, editor.client], () => void this.loadGhost())
    watch([() => editor.place.path, editor.client], async ([path, client]) => {
      editor.seat.value = null
      const seat = client && MONUMENT.test(path) ? await seatOf(client, path) : null
      if (path === editor.place.path) editor.seat.value = seat
    })
  }

  // ---------- The map ----------

  private open(document: MapDocument | null) {
    this.walk(false)
    this.stopListening()
    this.objects?.dispose()
    this.objects = this.growth = this.spawns = null
    this.ground?.dispose()
    this.ground = null
    this.document = document
    this.showSelection()
    this.forget()
    if (!document) return
    this.near = new Near(document)
    this.editor.skins.follow(document.logic.values())
    const { beside } = document
    const field = fieldOf(document, beside?.pictures ?? undefined)
    if (beside) beside.pictures = null
    this.info = { protocol: 1, worldName: document.name.value, level: '', procedural: false, custom: true, size: document.size, seed: 0, ...placeOf(document.size), resolutions: { height: 0, splat: 0, biome: 0, topology: 0, water: 0, alpha: 0 }, config: this.procedural?.terrain ?? null, monuments: [], time: null }
    this.scene.setWorld(this.info, field)
    this.overlay.setField(field)
    this.ground = new GroundLayer(document, this.scene)
    this.land = new LandMemory()
    this.trial = this.laying = null
    this.showsMarks.value = false
    this.objects = new ObjectLayer(document, this.scene, this.editor.prefabs, this.editor.skins, () => this.shapes)
    this.objects.showZonesOf(this.editor.selection.value)
    this.showZones()
    this.stopListening = document.listen({ onItems: (change) => this.onItems(change), onGrid: (name, rect) => {
      this.ground?.change(name, rect)
      this.trialState = this.paintedState = ''
      this.trial?.forget()
      this.growth?.change(name, rect)
      this.spawns?.change(name, rect)
    } })
    this.isRoutesDirty = this.isWiresDirty = this.isMonumentsDirty = this.zones.isDirty = true
    void this.loadAssets()
  }

  /** Call when the game's files were closed: everything on the map is a plain block again, and the memory of the models is free. */
  unloadAssets() {
    this.walk(false)
    this.letGo()
    this.ghost?.release()
    this.ghost = null
    this.ghostId = ''
    this.growth = this.spawns = null
    this.objects?.unload()
    for (const mark of [this.picks, this.hoverMark, this.copyMark]) mark.clear()
    this.shapes?.dispose()
    this.shapes = this.procedural = null
    this.isShapeless.clear()
    this.showSelection()
    this.scene.onPlaced = null
    this.scene.clearAssets()
    this.isMonumentsDirty = true
    this.events.onLoad('', 0, 0)
  }

  /** Call when the game's files were opened. */
  async loadAssets() {
    const { document, info, objects } = this
    const client = this.editor.client.value
    if (!document || !info || !objects) return
    if (!client || !this.editor.prefabs.isKnown.value) return
    const isCurrent = () => !this.isDisposed && !client.isStopped && this.document === document && this.editor.client.value === client
    this.isMonumentsDirty = true
    this.editor.skins.use(client)
    // Doors belong to the files that were open.
    this.walk(false)
    try {
      this.events.onLoad('Reading what the ground looks like', 0, 0)
      this.procedural = await client.procedural()
      if (!isCurrent()) return
      info.config = this.procedural.terrain
      if (info.config) {
        this.scene.terrain?.setSplats(info.config.splats)
        const colors = this.paintedWith === info.config.splats ? null : await this.colorsOf(document, info.config.splats)
        if (!isCurrent()) return
        colors?.()
        this.scene.refreshTerrainMaps(info)
      }
      for (const mark of [this.picks, this.hoverMark, this.copyMark]) mark.clear()
      this.shapes?.dispose()
      this.shapes = new Shapes(client, () => this.scene.loader)
      this.isShapeless.clear()
      // What was selected before has a box by guess.
      this.showSelection()
      objects.useZones(client)
      const { procedural } = this
      void this.learnSizes(document.objects.values())
      this.scene.onPlaced = () => {
        objects.begin()
        // Their own edges can be drawn from here on.
        this.showSelection()
        void this.startGrowth(client, objects, isCurrent)
        this.spawns = objects.spawns = null
        this.showSpawns()
        void this.loadGhost()
        const { paths } = this.scene
        void paths?.loadKits(procedural).then(() => {
          if (isCurrent()) for (const path of document.paths.values()) paths.setPath(path.key, drawnPath(path))
          this.scene.refreshCollision()
        })
      }
      await this.scene.loadAssets(
        client,
        info,
        async () => objects.start(),
        async () => null,
        async () => [],
        ({ label, done, total }) => this.events.onLoad(total && done >= total * 0.97 ? '' : label, done, total),
        (text) => isCurrent() && this.events.onProblem(text)
      )
    } catch (ex) {
      if (isCurrent()) this.events.onProblem(ex instanceof Error ? ex.message : String(ex))
    }
    if (isCurrent()) this.events.onLoad('', 0, 0)
  }

  private growth: GrowthLayer | null = null

  /** Trees and bushes come once everything else has its place. */
  private async startGrowth(client: AssetClient, objects: ObjectLayer, isCurrent: () => boolean) {
    const growth = new GrowthLayer(this.document!, this.scene.field!, (x, z) => this.scene.loader!.cellOf(x, z), (path, cell) => objects.spoil(path, cell))
    this.growth = objects.growth = growth
    growth.show(this.editor.view.growth)
    const rules = await client.growth().catch(() => [])
    if (isCurrent() && this.growth === growth) growth.setRules(rules)
  }

  private spawns: SpawnLayer | null = null

  /** What the server puts on the map by itself. Nothing of it is read before someone wants to see it. */
  private showSpawns() {
    const { objects, document } = this
    const client = this.editor.client.value
    const isShown = this.editor.view.spawns
    if (!this.spawns && isShown && objects && document && client && objects.isReady) {
      const spawns = new SpawnLayer(document, this.scene.field!, (x, z) => this.scene.loader!.cellOf(x, z), () => objects.all(), (path, cell) => objects.spoil(path, cell))
      this.spawns = objects.spawns = spawns
      void spawns.load(() => client.spread().catch(() => []), () => this.spawns === spawns)
    }
    this.spawns?.show(isShown)
  }

  /** What the colours of the land from far away were made with. */
  private paintedWith: SplatType[] | null = null

  /** What the game's ground looks like, for whoever works out the next map's colours. */
  get splats() {
    return this.procedural?.terrain?.splats ?? null
  }

  /** Has the colours of the land from far away worked out beside the page. Gives what puts them in. */
  private async colorsOf(document: MapDocument, splats: SplatType[]) {
    const { beside } = document
    const field = this.scene.field!
    let changed: Rect[] = []
    const stop = document.listen({ onGrid: (name, rect) => (name === 'splat' || name === 'biome') && changed.push(rect) })
    if (beside) await beside.keeper.sync(document)
    const known = document.unsaved.blocks
    if (!known.splat.size && !known.biome.size) changed = []
    const colors = await beside?.keeper.macro(splats).catch(() => undefined)
    stop()
    return () => {
      field.buildMacroColor(splats, colors)
      this.paintedWith = splats
      for (const rect of changed) this.ground?.change('splat', rect)
    }
  }

  /** Draws those anew that the game shows at another size than the map gives them. */
  private async learnSizes(objects: Iterable<MapObject>, isAll = false) {
    const { document, editor } = this
    const client = editor.client.value
    if (!client || !document || !editor.prefabs.isKnown.value) return
    const keys = await editor.prefabs.learnSizes(client, objects, isAll)
    if (!keys.length || this.isDisposed || this.document !== document || editor.client.value !== client) return
    this.objects?.change(keys.map((key) => ({ key, after: document.objects.get(key) })))
    if (keys.some((x) => editor.selection.value.has(x))) this.showSelection()
  }

  private onItems({ objects, paths, logic }: Change) {
    const skinned = this.editor.skins.change(logic)
    if (objects.length) {
      this.near?.change(objects)
      this.forget()
      void this.learnSizes(objects.flatMap((x) => (x.after ? [x.after as MapObject] : [])))
      this.objects?.change(objects)
      this.showSelection()
      this.isWiresDirty = true
      if (objects.some((x) => isLabelled(x.before as MapObject) || isLabelled(x.after as MapObject))) this.isMonumentsDirty = true
    }
    if (skinned.length) void this.showSkins(skinned)
    for (const { key, after } of paths) this.scene.paths?.setPath(key, after ? drawnPath(after as MapPathItem) : null)
    if (paths.length) {
      this.isRoutesDirty = true
      this.scene.refreshCollision()
    }
    if (logic.length) this.isRoutesDirty = this.isWiresDirty = this.zones.isDirty = true
    const { route, logic: routes, tool, nodes } = this.editor
    const change = (tool.value === 'paths' ? paths : logic).find((x) => x.key === (tool.value === 'paths' ? route.key : routes.key))
    if (!change || !nodes.value.size) return
    // With points gone or added, the numbers mean others.
    const count = (x: object | null) => (x && 'nodes' in x ? (x.nodes as Vec3[]).length : 0)
    if (count(change.before) !== count(change.after)) nodes.value = NONE
    this.showSelection()
  }

  private readonly showSkins = async (keys: number[]) => {
    const { objects, editor: { skins } } = this
    if (!objects) return
    objects.change(keys.map((key) => ({ key })))
    await skins.during(keys, objects.whenDrawn(keys))
  }

  private showMonuments() {
    this.isMonumentsDirty = false
    this.scene.setMonuments(namedOn(this.document!, this.editor.prefabs).map((x): Monument => ({ ...x, prefab: '', rotation: [0, 0, 0, 1] })))
  }

  // ---------- Every frame ----------

  private readonly update = (seconds: number) => {
    const { document, editor } = this
    if (!document) return
    this.probe.poll()
    if (this.isMonumentsDirty) this.showMonuments()
    editor.stats.value = this.scene.stats
    this.stick()
    this.follow()
    const spot = this.isOver || this.press ? this.pickSpot() : null
    if (spot) {
      // The numbers in the page don't have to be new in every frame.
      const now = performance.now()
      const isNews = !editor.spot.value || (now - this.spotShown > SPOT_TIME && distance(spot, editor.spot.value.position) > 0.01)
      if (isNews) this.spotShown = now
      if (isNews) editor.spot.value = { position: spot, slope: (Math.acos(document.normalAt(spot[0], spot[2])[1]) * 180) / Math.PI }
      if (this.isScattering) this.scattering.work(document, this.near!, spot, seconds)
      this.lastSpot = spot
    }
    // What is held must not hide what it is being put on.
    if (this.isOver || this.press) this.scene.occlusion.peephole.copy(this.pointer)
    else this.scene.occlusion.peephole.set(Infinity, Infinity)
    this.showGhost(spot)
    this.showTrial()
    this.showTape(spot)
    this.hover()
    for (const { boxes } of [this.picks, this.copyMark]) boxes.update()
    this.brushes.update(spot, seconds, (at) => this.onScreen(at))
    this.ground?.update(this.brushes.isWorking)
    this.growth?.update(this.scene.camera.position.x, -this.scene.camera.position.z)
    this.spawns?.update(this.scene.camera.position.x, -this.scene.camera.position.z)
    this.objects?.update(seconds)
    // What the server puts there may only be known later.
    if (this.doors && this.doorsVersion !== (this.spawns?.version ?? 0)) this.dropDoors()
    if (this.isWalking && !this.doors) this.findDoors()
    this.doors?.update(seconds)
    const { camera } = this.scene
    camera.getWorldDirection(this.looking)
    this.events.onTurn(Math.atan2(this.looking.x, -this.looking.z), Math.asin(Math.min(1, Math.max(-1, -this.looking.y))))
    if (!this.bending && !this.points.length && this.dots.points.visible && this.seenFrom.distanceTo(camera.position) > camera.position.y * 0.05) {
      this.seenFrom.copy(camera.position)
      this.dots.set(this.apart(this.route()?.nodes ?? []))
    }
    this.zones.update(spot, this.isOver, !!this.press?.isDrag)
    if (this.isRoutesDirty) this.showRoutes()
    if (this.isWiresDirty) void this.showWires()
    this.showSketch(spot)
  }

  // ---------- The camera ----------

  get pose() {
    return this.navigation.pose
  }

  set pose(pose: Pose) {
    this.navigation.pose = pose
  }

  /** Where the camera or who walks is (Unity space), and which way they look: clockwise from north. */
  get whereabouts() {
    const { camera } = this.scene
    camera.getWorldDirection(this.looking)
    return { x: camera.position.x, z: -camera.position.z, heading: Math.atan2(this.looking.x, -this.looking.z) }
  }

  /** What is in the middle of the picture, or where who walks is (Unity space). */
  get focus(): Vec3 {
    const { position: { x, y, z } } = this.scene.camera
    if (this.isWalking) return [x, y, -z]
    const middle = new THREE.Vector2()
    const point = this.probe.around(middle)[0]?.point
    return point ? [point.x, point.y, -point.z] : this.groundOn(middle) ?? [x, y, -z]
  }

  /** Whether the sea is there where the land is low enough (Unity space). */
  readonly isSea = (x: number, z: number) => this.scene.field?.sea.has(x, z) ?? true

  // ---------- Walking ----------

  private doors: Doors | null = null
  /** Of what the server puts there, when its doors were looked for. */
  private doorsVersion = 0
  private wasLocked = false

  get isWalking() {
    return this.scene.walking
  }

  /** On foot from the middle of the view, or back to looking from above. */
  walk(isOn: boolean) {
    if (isOn === this.scene.walking || !this.document) return
    if (isOn) {
      this.editor.cancelDrawing()
      this.editor.tool.value = 'select'
      this.editor.select([])
    }
    this.navigation.walk(isOn)
  }

  /** Opens or closes the door in front. */
  useDoor() {
    this.doors?.use()
  }

  /** The game's files may still be opening when someone starts to walk. */
  private findDoors() {
    const client = this.editor.client.value
    const { objects, shapes, scene } = this
    const { prefabs } = this.editor
    if (!client || !objects || !shapes || !prefabs.isKnown.value) return
    const doors: PlacedDoor[] = []
    for (const object of this.document!.objects.values()) {
      const path = prefabs.pathOf(object.prefab)
      if (path && isDoorPath(path)) doors.push({ key: object.key, path, look: () => this.editor.skins.lookOf(object.key, path), position: object.position, matrix: () => matrixOf(prefabs.shown(object)) })
    }
    // Those a server puts into monuments have no key in the map: they get one below zero here.
    const { spawns } = this
    const spawned = [...(spawns?.some(isDoorPath) ?? [])]
    spawned.forEach(({ path, placement: { matrix } }, i) => {
      const own = new THREE.Matrix4().fromArray(matrix as number[])
      doors.push({ key: -1 - i, path, position: [matrix[12], matrix[13], matrix[14]], matrix: () => own })
    })
    this.doorsVersion = spawns?.version ?? 0
    const lift = (keys: Iterable<number>) => {
      const all = [...keys]
      const lifted = all.filter((x) => x < 0).map((x) => spawned[-1 - x])
      if (this.spawns === spawns) spawns?.lift(lifted)
      return Promise.all([objects.lift(all.filter((x) => x >= 0)), objects.settle([...new Set(spawned.map((x) => x.path))])])
    }
    this.doors = new Doors(doors, scene, client, lift, shapes, this.events.onAim)
  }

  private dropDoors() {
    this.doors?.dispose()
    this.doors = null
  }

  private showZones() {
    const { zones, zoneRange } = this.editor.view
    this.objects?.setZonesShown(zones, zoneRange >= FAR_ZONES ? Infinity : zoneRange, !this.isWalking)
  }

  private readonly onWalk = (isOn: boolean) => {
    this.isOver = this.wasLocked = false
    this.editor.spot.value = null
    this.dropDoors()
    // On foot the map looks the way it does in the game, without names and what only helps editing.
    this.scene.setMarkersEnabled(this.editor.view.labels && !isOn)
    this.showZones()
    const { picks, hoverMark, copyMark, routes, sketch, wires, objects } = this
    if (isOn) for (const x of [picks, hoverMark, copyMark]) x.clear()
    for (const group of [routes.group, sketch.group, wires.group, objects?.markers]) if (group) group.visible = !isOn
    this.zones.isVisible = !isOn
    this.scene.props.version++
    this.events.onWalk(isOn)
  }

  /** The browser gives the mouse back on Escape and doesn't tell of the key. */
  private readonly onLock = () => {
    const isLocked = document.pointerLockElement === this.scene.renderer.domElement
    if (this.wasLocked && !isLocked && document.hasFocus()) this.walk(false)
    this.wasLocked = isLocked
  }

  /** For something to click on without ending the walk. */
  freeMouse() {
    this.wasLocked = false
    if (document.pointerLockElement) document.exitPointerLock()
  }

  goTo(pose: Pose) {
    this.navigation.goTo(pose)
  }

  lookTo(side: Side) {
    this.navigation.lookTo(side)
  }

  seeAll() {
    if (this.document) this.navigation.seeAll(this.document.size)
  }

  /** The place on the ground or the sea bed under the pointer. */
  private pickGround(): Vec3 | null {
    return this.groundOn(this.pointer)
  }

  private groundOn(ndc: THREE.Vector2): Vec3 | null {
    // Land that is only shown isn't there yet.
    const field = this.brushes.isStamping || this.trial ? this.document! : this.scene.field!
    const half = this.document!.size / 2
    this.raycaster.setFromCamera(ndc, this.scene.camera)
    const { origin, direction } = this.raycaster.ray
    const isSea = this.route()?.isSea || (this.editor.tool.value === 'logic' && this.editor.logic.tab === 'cargo')
    const above = (t: number) => origin.y + direction.y * t - (isSea ? 0 : field.heightAt(origin.x + direction.x * t, -(origin.z + direction.z * t)))
    let last = 0
    let t = 0
    for (let i = 0; i < 700 && t < 20000; i++) {
      const height = above(t)
      if (height <= 0) {
        let to = t
        for (let k = 0; k < 14; k++) {
          const middle = (last + to) / 2
          if (above(middle) > 0) last = middle
          else to = middle
        }
        const [x, z] = [origin.x + direction.x * to, -(origin.z + direction.z * to)]
        return Math.abs(x) > half || Math.abs(z) > half ? null : [x, isSea ? 0 : field.heightAt(x, z), z]
      }
      if (direction.y >= 0 && height > 600) return null
      last = t
      t += Math.max(0.4, height * 0.5)
    }
    return null
  }

  /** The same for a point of the page. */
  private pickAt(x: number, y: number) {
    const { x: ownX, y: ownY } = this.pointer
    this.aim({ clientX: x, clientY: y })
    const spot = this.pickGround()
    this.pointer.set(ownX, ownY)
    return spot
  }

  /** Where something would be placed: on whatever is under the pointer, also on top of other things. */
  private pickSpot(isExact = false): Vec3 | null {
    const ground = this.pickGround()
    const { editor, scene } = this
    const isPlacing = editor.tool.value === 'place' && !editor.place.isScatter && !!this.ghost
    // NPCs walk on floors too.
    const isWalking = editor.tool.value === 'logic' && editor.logic.tab === 'npcs' && editor.logic.isDrawing
    if (!isPlacing && !isWalking && editor.tool.value !== 'measure') return ground
    // Every frame it goes by what the graphics card said last: waiting for it would hold everything up.
    const point = isExact ? this.probe.surfaceAt(this.pointer) : this.probe.surfaceSoon(this.pointer)
    if (!point) return ground
    const field = scene.field!
    const spot: Vec3 = [point.x, point.y, -point.z]
    const half = field.size[0] / 2
    if (Math.abs(spot[0]) > half || Math.abs(spot[2]) > half) return ground
    // The land is drawn less exactly further away, so there its own height is better.
    const slack = 0.03 + point.distanceTo(scene.camera.position) * 0.003
    return ground && Math.abs(spot[1] - field.heightAt(spot[0], spot[2])) < slack ? ground : spot
  }

  /** Whether a place is on the land itself, and not on something that stands there. */
  private isOnGround([x, y, z]: Vec3) {
    return Math.abs(y - (this.trial ? this.document! : this.scene.field!).heightAt(x, z)) < 1e-3
  }

  // ---------- The mouse ----------

  /** The middle of what the camera goes around: the selection, or what was placed last. */
  private middle() {
    const { editor } = this
    const nodes = this.picked()
    if (nodes.length) return new THREE.Box3().setFromPoints(nodes.map(([x, y, z]) => new THREE.Vector3(x, y, -z))).getCenter(new THREE.Vector3())
    const objects = editor.tool.value === 'place' ? this.placed.flatMap((key) => this.document?.objects.get(key) ?? []) : editor.selected.value
    if (!objects.length) return null
    const box = new THREE.Box3()
    for (const object of objects.slice(0, 500)) {
      const path = editor.prefabs.pathOf(object.prefab)
      const own = path && this.shapes?.peek(path)?.box
      if (own) box.union(own.clone().applyMatrix4(matrixOf(object)))
      else box.expandByPoint(new THREE.Vector3(...object.position))
    }
    const middle = box.getCenter(new THREE.Vector3())
    return middle.setZ(-middle.z)
  }

  /** Alt and a click takes the paint or the height from the ground. */
  private pickUp(event: PointerEvent) {
    const { tool, sculpt } = this.editor
    if ((tool.value !== 'paint' && tool.value !== 'sculpt') || !this.document) return
    this.aim(event)
    const spot = this.pickGround()
    if (!spot) return
    if (tool.value === 'paint') this.pickLayer(spot)
    else if (sculpt.mode === 'height') sculpt.height = Math.round(spot[1] * 2) / 2
  }

  /** Letters fly now, and don't pick tools. */
  get isFlying() {
    return this.navigation.isFlying
  }

  /** The key flew, and is only let go of later than the mouse. */
  isHeld(code: string) {
    return this.navigation.isHeld(code)
  }

  private readonly onHeld = (event: KeyboardEvent) => {
    this.isCtrl = event.ctrlKey || event.metaKey
    this.isShift = event.shiftKey
  }

  private aim(event: { clientX: number; clientY: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) {
    if (event.ctrlKey !== undefined) this.isCtrl = event.ctrlKey || !!event.metaKey
    if (event.shiftKey !== undefined) this.isShift = event.shiftKey
    const rect = this.scene.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === 'touch' || !this.document || this.scene.walking) return
    this.aim(event)
    // It only knows what is under the pointer once that has moved.
    if (this.gizmo.object) this.gizmo.pointerHover(this.pointer as unknown as PointerEvent)
    this.wasShift = event.shiftKey
    if (this.gizmo.object && this.gizmo.axis) {
      // It lies over the points it moves. Ctrl and Shift still pick those, and one pulled by its middle stays on the ground.
      const isPicking = (event.ctrlKey || event.metaKey || event.shiftKey || this.gizmo.axis === 'XYZ') && this.nodeHere() >= 0
      if (!isPicking) return void (this.gizmoPress = { x: event.clientX, y: event.clientY })
      event.stopImmediatePropagation()
    }
    this.scene.renderer.domElement.setPointerCapture(event.pointerId)
    this.press = { x: event.clientX, y: event.clientY, isDrag: false, keys: { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey } }
    const spot = this.pickGround()
    const { editor, document } = this
    const tool = editor.tool.value
    if (this.brushes.down(event, spot)) return
    if (tool === 'place' && editor.place.isScatter && spot) {
      this.scattering.begin(document!, this.near!, event.ctrlKey || event.metaKey)
      this.isScattering = true
    } else if (tool === 'place' && this.ghost) {
      const exact = this.pickSpot(true)
      this.anchor = exact && { spot: exact, facing: null }
    } else if ((tool === 'paths' || tool === 'logic') && !this.zones.down(spot)) this.grab()
  }

  private readonly onMove = (event: PointerEvent) => {
    if (this.scene.walking) return
    this.aim(event)
    this.isOver = true
    this.brushes.move(event)
    const { press } = this
    if (!press) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK) press.isDrag = true
    if (this.anchor && press.isDrag) this.face()
    if (press.isDrag && (this.editor.tool.value === 'select' || (!this.grabbed && !this.zones.isBusy && this.route()))) {
      const rect = this.scene.renderer.domElement.getBoundingClientRect()
      this.frame.hidden = false
      Object.assign(this.frame.style, { left: `${Math.min(press.x, event.clientX) - rect.left}px`, top: `${Math.min(press.y, event.clientY) - rect.top}px`, width: `${Math.abs(press.x - event.clientX)}px`, height: `${Math.abs(press.y - event.clientY)}px` })
    }
  }

  private readonly onLeave = () => {
    this.isOver = false
    if (!this.press) this.editor.spot.value = null
  }

  /** Where the arrows, rings or cubes were pressed. */
  private gizmoPress: { x: number; y: number } | null = null

  private readonly onUp = (event: PointerEvent) => {
    const { press, document, gizmoPress } = this
    if (event.button !== 0) return
    this.gizmoPress = null
    if (gizmoPress && !event.shiftKey && !event.ctrlKey && !event.metaKey && Math.hypot(event.clientX - gizmoPress.x, event.clientY - gizmoPress.y) <= CLICK) {
      this.aim(event)
      // Once the arrows let go. They lie over what was just picked, and a click there again still gets at what is behind.
      return void setTimeout(() => !this.moving && this.editor.tool.value === 'select' && this.clickObject('set', true))
    }
    if (!press || !document) return
    this.aim(event)
    this.press = null
    this.frame.hidden = true
    if (this.brushes.up(event)) return
    if (this.isScattering) {
      this.isScattering = false
      return this.scattering.end(document)
    }
    if (this.zones.up(press.isDrag)) return
    const mode = press.keys.shift ? 'add' : press.keys.ctrl ? 'toggle' : 'set'
    if (this.grabbed) {
      const { index } = this.grabbed
      this.grabbed = null
      if (!this.bending) return this.pickNodes([index], mode)
      return this.endBend('Move')
    }
    if (press.isDrag && this.editor.tool.value === 'select') return this.selectBox(press, event, mode)
    const route = press.isDrag ? this.route() : null
    if (route) {
      const isInside = this.boxOf(press, event)
      return this.pickNodes([...route.nodes.keys()].filter((i) => isInside(route.nodes[i])), mode)
    }
    if (this.anchor) {
      const { spot } = this.anchor
      this.placeAt(spot)
      this.anchor = null
      return
    }
    if (!press.isDrag) this.click(mode)
  }

  private click(mode: 'set' | 'add' | 'toggle') {
    const { editor } = this
    const tool = editor.tool.value
    if (tool === 'select') return void this.clickObject(mode)
    const spot = this.pickSpot(true)
    if (tool === 'measure') {
      if (spot) editor.measured.value = [...editor.measured.value, spot]
    } else if (tool === 'place' && !editor.place.isScatter && spot) this.placeAt(spot)
    else if (editor.route.isDrawing || editor.logic.isDrawing) {
      if (spot) this.addPoint(spot)
    } else if (editor.nodes.value.size && mode !== 'set') return
    else if (tool === 'paths') {
      const key = this.nearestPath()
      // Next to the road, the first click only lets go of its points.
      if (key !== null || !editor.nodes.value.size) editor.route.key = key
      editor.nodes.value = NONE
    } else if (tool === 'logic') {
      if (editor.logic.tab === 'zones') {
        // Next to the zone, the first click only lets go of its points.
        if (!editor.nodes.value.size) this.zones.pick(spot)
        editor.nodes.value = NONE
      } else if (editor.logic.tab === 'wires') void this.pickObject().then((key) => (editor.logic.object = key))
      else {
        const key = this.nearestLogic()
        if (key !== null || !editor.nodes.value.size) editor.logic.key = key
        editor.nodes.value = NONE
      }
    }
  }

  private readonly onDouble = () => {
    const { route, logic } = this.editor
    if (route.isDrawing || logic.isDrawing) return this.finishDrawing()
    if (this.editor.tool.value === 'select' || this.editor.nodes.value.size) return this.editor.focusSelection()
    this.addNode()
  }

  /** What was under the last click, to get at what is behind it with the next one. */
  private clicked: { x: number; y: number; time: number; key: number | null; behind: number[] | null; from: THREE.Matrix4 } | null = null

  private async clickObject(mode: 'set' | 'add' | 'toggle', isAgainOnly = false) {
    const { editor, clicked } = this
    const { x, y } = this.pointerOnScreen
    const time = performance.now()
    const from = this.scene.camera.matrixWorld
    const isAgain = mode === 'set' && !!clicked && clicked.key !== null && Math.hypot(clicked.x - x, clicked.y - y) < CLICK && editor.selection.value.has(clicked.key) && clicked.from.equals(from)
    if (isAgainOnly && !isAgain) return
    if (isAgain && time - clicked.time < DOUBLE) return void (clicked.time = time)
    let key: number | null
    let behind: number[] | null = null
    if (isAgain) {
      behind = clicked.behind ?? (await this.objects?.through(this.mapRay(this.pointer), editor.untouchable.value)) ?? []
      if (!behind.includes(clicked.key!)) behind.unshift(clicked.key!)
      key = behind[(behind.indexOf(clicked.key!) + 1) % behind.length]
    } else key = this.isHoverFresh ? this.hovered : await this.pickObject()
    this.clicked = { x, y, time, key, behind, from: from.clone() }
    if (key !== null) editor.select([key], mode)
    else if (mode === 'set') editor.select([])
  }

  private mapRay(at: THREE.Vector2) {
    this.raycaster.setFromCamera(at, this.scene.camera)
    const { origin, direction } = this.raycaster.ray
    return new THREE.Ray(new THREE.Vector3(origin.x, origin.y, -origin.z), new THREE.Vector3(direction.x, direction.y, -direction.z))
  }

  private async pickObject(past = this.editor.untouchable.value) {
    return this.pickSeen(this.probe.around(this.pointer), past)
  }

  /** Lines and handles don't write any depth, so they aren't in the way. */
  private async pickSeen(seen: Seen[], past: ReadonlySet<number>) {
    const rays = seen.map((x) => this.mapRay(x.ndc))
    for (const [i, { point }] of seen.entries()) {
      const key = (await this.objects?.pick(rays[i], point && new THREE.Vector3(point.x, point.y, -point.z), past)) ?? null
      if (key !== null) return key
    }
    // Through what is locked it goes on to the next thing, but not into the ground.
    const { value: locked } = this.editor.locked
    const [{ point }] = seen
    if (!locked.size || !point || !this.objects) return null
    const front = await this.objects.pick(rays[0], new THREE.Vector3(point.x, point.y, -point.z), this.editor.hidden.value)
    if (front === null || !locked.has(front)) return null
    const ground = this.groundOn(seen[0].ndc)
    return (await this.objects.through(rays[0], past, ground ? new THREE.Vector3(...ground).distanceTo(rays[0].origin) + 0.5 : undefined))[0] ?? null
  }

  // ---------- What is under the pointer ----------

  private hovered: number | null = null
  private hoverAt = new THREE.Vector2(9, 9)
  private readonly hoverFrom = new THREE.Matrix4()
  private hoverTime = 0
  private isHoverKnown = false

  private forget() {
    this.isHoverKnown = false
    this.hoverAt.set(9, 9)
  }

  /** Whether a click here and now would find the same. */
  private get isHoverFresh() {
    return this.isHoverKnown && this.hoverAt.equals(this.pointer) && this.hoverFrom.equals(this.scene.camera.matrixWorld)
  }

  private get canHover() {
    const { tool, logic } = this.editor
    return this.isOver && !this.press && !this.moving && !this.isWalking && !this.isFlying && !this.gizmo.axis && (tool.value === 'select' || (tool.value === 'logic' && logic.tab === 'wires'))
  }

  /** Shows what a click would select. It never waits: the answer comes a few frames later. */
  private hover() {
    // The menu shows what its line is about.
    if (this.editor.pointed.value !== null) return
    if (!this.canHover) {
      if (this.hovered !== null || this.isHoverKnown) this.setHovered(null)
      return this.forget()
    }
    const now = performance.now()
    const { matrixWorld } = this.scene.camera
    if ((this.hoverAt.equals(this.pointer) && this.hoverFrom.equals(matrixWorld)) || now - this.hoverTime < HOVER_EVERY) return
    this.hoverTime = now
    const at = this.pointer.clone()
    const from = matrixWorld.clone()
    void this.probe.aroundLater(at).then(async (seen) => {
      if (!seen || this.isDisposed) return
      const key = await this.pickSeen(seen, this.editor.untouchable.value)
      if (this.isDisposed || !this.canHover) return
      this.hoverAt.copy(at)
      this.hoverFrom.copy(from)
      this.isHoverKnown = true
      this.setHovered(key)
    })
  }

  private setHovered(key: number | null) {
    this.hovered = key
    const object = key === null || this.editor.selection.value.has(key) ? undefined : this.document?.objects.get(key)
    // The rest of its group would be selected with it.
    this.outline(this.hoverMark, object ? [object] : [])
    this.scene.renderer.domElement.classList.toggle('over', key !== null)
  }

  /** All that is under the pointer, to pick what is behind something else. */
  private async listUnder(event: { clientX: number; clientY: number }) {
    const { editor, objects } = this
    if (!this.document || !objects || this.isWalking || this.press) return
    this.aim(event)
    const [x, y] = [event.clientX, event.clientY]
    const ray = this.mapRay(this.pointer)
    const at = this.pointer.clone()
    const front = await this.pickObject()
    const { value: past } = editor.untouchable
    const ground = this.groundOn(at)
    const land = ground ? new THREE.Vector3(...ground).distanceTo(ray.origin) + 0.5 : Infinity
    const hits = await objects.hits(ray, past)
    // Tunnels below the land would only be in the way, unless that is where the camera is.
    const isBelow = !!hits[0] && hits[0].far > land
    const under = hits.filter((hit) => isBelow || hit.far < land || hit.far >= 1e5).map(({ key, far }) => ({ key, far: far >= 1e5 ? null : far }))
    // What a click would select, also where that is a whole monument.
    const first = under.findIndex((hit) => hit.key === front)
    if (front !== null) under.unshift(first < 0 ? { key: front, far: null } : under.splice(first, 1)[0])
    if (this.isDisposed) return
    if (editor.tool.value !== 'select' && !editor.nodes.value.size) editor.tool.value = 'select'
    editor.menu.value = { x, y, key: null, spot: null, under }
  }

  private async openMenu(event: PointerEvent) {
    const { editor } = this
    if (!this.document || this.isWalking || this.press) return
    this.aim(event)
    const [x, y] = [event.clientX, event.clientY]
    const spot = this.pickSpot(true)
    const key = await this.pickObject(editor.hidden.value)
    if (key !== null && !editor.selection.value.has(key) && !editor.locked.value.has(key)) {
      if (!editor.nodes.value.size && editor.tool.value !== 'place') editor.tool.value = 'select'
      editor.select([key])
    }
    editor.menu.value = { x, y, key, spot }
  }

  private selectBox(from: { x: number; y: number }, to: { clientX: number; clientY: number }, mode: 'set' | 'add' | 'toggle') {
    const isInside = this.boxOf(from, to)
    const { value: untouchable } = this.editor.untouchable
    const keys: number[] = []
    for (const object of this.document!.objects.values()) if (isInside(object.position) && !untouchable.has(object.key)) keys.push(object.key)
    this.editor.select(keys, mode)
  }

  /** Tells what is in a box between two points of the page, as far as things can be told apart. */
  private boxOf(from: { x: number; y: number }, to: { clientX: number; clientY: number }) {
    const rect = this.scene.renderer.domElement.getBoundingClientRect()
    const x0 = Math.min(from.x, to.clientX) - rect.left
    const x1 = Math.max(from.x, to.clientX) - rect.left
    const y0 = Math.min(from.y, to.clientY) - rect.top
    const y1 = Math.max(from.y, to.clientY) - rect.top
    const far = Math.max(600, this.scene.camera.position.distanceTo(this.scene.controls.target) * 2.5)
    const { camera, renderer } = this.scene
    const { clientWidth, clientHeight } = renderer.domElement
    const { x: cx, y: cy, z: cz } = camera.position
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
    // Written out: it runs for every object of the map.
    return ([x, y, z]: Vec3) => {
      const w = m[3] * x + m[7] * y - m[11] * z + m[15]
      if (w < 0.1) return false
      const px = (((m[0] * x + m[4] * y - m[8] * z + m[12]) / w) * 0.5 + 0.5) * clientWidth
      if (px < x0 || px > x1) return false
      const py = (0.5 - ((m[1] * x + m[5] * y - m[9] * z + m[13]) / w) * 0.5) * clientHeight
      return py >= y0 && py <= y1 && (x - cx) ** 2 + (y - cy) ** 2 + (z + cz) ** 2 < far * far
    }
  }

  /** Where a place is on the canvas, in CSS pixels. Null behind the camera. */
  private onScreen([x, y, z]: Vec3) {
    const { camera, renderer } = this.scene
    const at = new THREE.Vector3(x, y, -z)
    const far = at.distanceTo(camera.position)
    at.applyMatrix4(camera.matrixWorldInverse)
    if (at.z > -0.1) return null
    at.applyMatrix4(camera.projectionMatrix)
    return { x: (at.x * 0.5 + 0.5) * renderer.domElement.clientWidth, y: (0.5 - at.y * 0.5) * renderer.domElement.clientHeight, far }
  }

  private get pointerOnScreen() {
    const { clientWidth, clientHeight } = this.scene.renderer.domElement
    return { x: (this.pointer.x * 0.5 + 0.5) * clientWidth, y: (0.5 - this.pointer.y * 0.5) * clientHeight }
  }

  // ---------- Brushes ----------

  /** Takes back the stroke or stamp that isn't done yet. Gives whether there was one. */
  cancelBrush() {
    return this.brushes.cancel()
  }

  private pickLayer(spot: Vec3) {
    const { paint } = this.editor
    if (paint.layer === 'splat' || paint.layer === 'biome') paint[paint.layer] = sample(this.document!, paint.layer, spot[0], spot[2])
    else if (paint.layer === 'topology') paint.topology = sample(this.document!, 'topology', spot[0], spot[2]) || paint.topology
    else if (paint.layer === 'water') paint.waterLevel = Math.round(sample(this.document!, 'water', spot[0], spot[2]) * 10) / 10
  }

  private wasShift = false

  private randomSize() {
    const { minScale, maxScale } = this.editor.place
    return Math.round((minScale + Math.random() * Math.max(0, maxScale - minScale)) * 1000) / 1000
  }

  // ---------- Placing ----------

  private roll() {
    this.turn = this.editor.place.randomTurn ? Math.round(Math.random() * 3600) / 10 : 0
    this.size = this.randomSize()
  }

  /** How the monument that is about to be placed gets its land. Null for everything else. */
  private get shapingSeat() {
    const { place, seat, land } = this.editor
    return land.isOn && !place.isScatter && !place.custom && seat.value?.path === place.path ? seat.value : null
  }

  /** Where something would stand and which way it would look, with everything that pulls it into place. */
  private aimed(spot: Vec3): { at: Vec3; turn: number; isOnGround: boolean; size?: number } {
    const { editor, shapingSeat: seat } = this
    const isOnGround = this.isOnGround(spot)
    const at = this.snapped(spot)
    const turn = this.anchor?.facing ?? this.turn + editor.place.turn
    // A monument with land of its own stands upright, as high as in the game.
    if (seat) return { at: [at[0], seatHeight(this.document!, seat, at[0], at[2], turn), at[2]], turn, isOnGround: false, size: seat.stamp ? 1 : this.size }
    const { path } = editor.place
    const box = path && editor.snap.toObjects ? this.shapes?.peek(path)?.box : null
    if (!box) return { at, turn, isOnGround }
    // As it stands next to others, it looks the way they do.
    const reach = this.snapReach(at)
    const others = this.boxesNear(at, NEAREST + box.getSize(new THREE.Vector3()).length() / 2, NONE)
    let closest: Boxed | null = null
    let least = Infinity
    const here = new THREE.Vector3(at[0], at[1], at[2])
    const inside = new THREE.Vector3()
    for (const other of others) {
      const far = other.box.distanceToPoint(inside.copy(here).applyMatrix4(new THREE.Matrix4().copy(other.matrix).invert()))
      if (far >= least) continue
      least = far
      closest = other
    }
    if (!closest) return { at, turn, isOnGround }
    const yaw = Math.atan2(closest.matrix.elements[8], closest.matrix.elements[10]) * THREE.MathUtils.RAD2DEG
    const straight = (this.anchor?.facing ?? editor.place.turn) - yaw
    const own = yaw + Math.round(straight / 90) * 90
    const position: Vec3 = [at[0], at[1] + editor.place.offset, at[2]]
    const matrix = matrixOf({ position, rotation: [0, own, 0], scale: [this.size, this.size, this.size] })
    const by = snapTo({ matrix, box: snapBox(path, box) }, others, reach)
    return by ? { at: [at[0] + by.x, at[1] + by.y, at[2] + by.z], turn: own, isOnGround: false } : { at, turn, isOnGround }
  }

  /** How close is close enough to snap to: about the same on screen from near and far. */
  private snapReach([x, y, z]: Vec3) {
    return Math.min(2.5, Math.max(0.3, this.scene.camera.position.distanceTo(new THREE.Vector3(x, y, -z)) * 0.025))
  }

  /** The boxes of what is around a place, as far as their shapes are known. The others are read for next time. */
  private boxesNear([x, , z]: Vec3, radius: number, without: ReadonlySet<number>): Boxed[] {
    const { shapes, near, editor } = this
    const out: Boxed[] = []
    if (!shapes || !near) return out
    for (const object of near.around(x, z, radius)) {
      const path = editor.prefabs.pathOf(object.prefab)
      if (!path || without.has(object.key) || editor.hidden.value.has(object.key)) continue
      const shape = shapes.peek(path)
      if (!shape) void shapes.of(path)
      else if (shape.parts.length) out.push({ matrix: matrixOf(editor.prefabs.shown(object)), box: snapBox(path, shape.box) })
    }
    return out
  }

  /** Dragging away from where the button went down turns it that way. */
  private face() {
    const to = this.pickGround()
    const { anchor } = this
    if (!anchor || !to || flatDistance(anchor.spot, to) < 0.05) return
    const { isOn, turn } = this.editor.snap
    const facing = Math.atan2(to[0] - anchor.spot[0], to[2] - anchor.spot[2]) * THREE.MathUtils.RAD2DEG
    anchor.facing = isOn ? Math.round(facing / turn) * turn : facing
    const here = this.pointerOnScreen
    this.readout.show(`${Math.round((anchor.facing + 360) % 360)}°`, here.x, here.y, 1)
  }

  /** With Shift the wheel turns what is about to be placed, with Ctrl it makes it larger or smaller. */
  private readonly onWheel = (event: WheelEvent) => {
    const { place, snap, tool } = this.editor
    const isSize = event.ctrlKey || event.metaKey
    if (tool.value !== 'place' || place.isScatter || !this.ghost || this.isFlying || (!event.shiftKey && !isSize)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const by = Math.sign(event.deltaY || event.deltaX)
    if (!isSize) return void (place.turn = (((place.turn + by * (snap.isOn ? snap.turn : 5)) % 360) + 360) % 360)
    this.size = Math.round(Math.min(20, Math.max(0.05, this.size * (by > 0 ? 1 / 1.05 : 1.05))) * 1000) / 1000
    place.minScale = place.maxScale = this.size
  }

  private placeAt(spot: Vec3) {
    const { editor, document } = this
    const { at, turn, isOnGround, size = this.size } = this.aimed(spot)
    const objects = editor.objectsAt(at, turn, size, isOnGround)
    this.readout.hide()
    if (!objects.length) return []
    const put = () => {
      document!.change('objects', objects)
      document!.change('logic', editor.logicAt(objects))
    }
    const stamp = this.shapingSeat?.stamp
    if (stamp) {
      const own = onlyParts(stamp, editor.land.parts)
      this.lay(document!.editSlowly('Place', function* () {
        put()
        yield* shaping(document!, [{ object: objects[0], stamp: own }])
      }))
    } else document!.edit('Place', put)
    noteUsed(editor.place.path)
    this.roll()
    this.placed = objects.map((x) => x.key)
    return this.placed
  }

  /** Something from the library, which has the mouse until it is let go of. */
  private dragOver(event: PointerEvent | null) {
    this.isOver = !!event && document.elementFromPoint(event.clientX, event.clientY) === this.scene.renderer.domElement
    if (event && this.isOver) this.aim(event)
    return this.isOver && !!this.ghost
  }

  private drop(event: PointerEvent) {
    this.dragOver(event)
    const spot = this.isOver && this.document ? this.pickSpot(true) : null
    return spot ? this.placeAt(spot) : []
  }

  private snapped(spot: Vec3): Vec3 {
    const { isOn, move } = this.editor.snap
    if (!isOn) return spot
    const x = Math.round(spot[0] / move) * move
    const z = Math.round(spot[2] / move) * move
    return [x, this.isOnGround(spot) ? this.document!.heightAt(x, z) : spot[1], z]
  }

  private biomeAt([x, , z]: Vec3) {
    return this.scene.field?.dominantBiome(x, z)
  }

  /** Without a place, it looks the way it would where the camera looks. */
  private async hold(look: string, showsZones = this.editor.view.zones, biome = this.biomeAt([this.scene.controls.target.x, 0, -this.scene.controls.target.z])): Promise<HeldShape | null> {
    const shape = await this.shapes?.hold(look, 1, biome).catch(() => undefined)
    const path = splitSkin(look).name
    // The rest is for what can't be seen anyway, not for what couldn't be read.
    const zones = this.objects?.zones
    if (shape === null) {
      const effect = await this.objects?.effects?.hold(path)
      if (effect) return effect
      const only = await zones?.hold(path)
      return only ? { ...only, casters: [], place: () => {} } : null
    }
    // Its volumes go along.
    const own = shape && showsZones && zones?.has(path) ? await zones.hold(path) : null
    if (!shape || !own) return shape ?? null
    shape.object.add(own.object)
    return { ...shape, release: () => (own.release(), shape.release()) }
  }

  /** Reads what is about to be placed, so it can be seen before it is. */
  private async loadGhost() {
    const { place, tool } = this.editor
    const isWanted = tool.value === 'place' && !place.isScatter && !!this.shapes
    const parts = !isWanted ? [] : place.custom ? place.custom.objects : place.path ? [{ prefab: 0, position: [0, 0, 0] as Vec3, rotation: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 }] : []
    const id = parts.length ? place.custom?.id ?? place.path : ''
    if (id === this.ghostId && (this.ghost || !id)) return
    this.ghostId = id
    this.ghost?.release()
    this.ghost = null
    this.roll()
    if (!id) return
    // Its sides, for snapping them to others.
    if (!place.custom) void this.shapes!.of(place.path)
    const group = new THREE.Group()
    group.matrixAutoUpdate = false
    const held = await Promise.all(parts.slice(0, 60).map(async (part) => {
      const path = place.custom ? this.editor.prefabs.pathOf(part.prefab) : place.path
      const one = path ? await this.hold(path) : null
      if (one) {
        matrixOf(this.editor.prefabs.shown(part), one.object.matrix)
        group.add(one.object)
      }
      return one
    }))
    const release = () => {
      held.forEach((x) => x?.release())
      group.removeFromParent()
    }
    if (this.isDisposed || this.ghostId !== id) return release()
    this.ghost = { id, prefab: place.custom ? 0 : prefabId(place.path), group, release }
    this.scene.root.add(group)
  }

  private showGhost(spot: Vec3 | null) {
    const { ghost, editor } = this
    this.ghostStands = null
    if (!ghost) return
    const from = this.anchor?.spot ?? spot
    ghost.group.visible = !!from
    if (!from) return
    // One object with the place and turn a click would give it.
    const { at, turn, isOnGround, size = this.size } = this.aimed(from)
    const [object] = new GhostPlace(editor, this.document!).at(at, turn, size, isOnGround)
    if (object) matrixOf(object, ghost.group.matrix)
    if (object && this.shapingSeat?.stamp) this.ghostStands = object
    ghost.group.matrixWorldNeedsUpdate = true
  }

  // ---------- The land of monuments ----------

  /** What the game knows of the selected monuments, for when they are moved. */
  private readSeats(selected: MapObject[]) {
    const { client: { value: client }, prefabs } = this.editor
    if (!client || selected.length > MOST_HELD) return
    for (const { prefab } of selected) {
      const path = prefabs.pathOf(prefab)
      if (!path || this.seats.has(path) || !MONUMENT.test(path)) continue
      this.seats.set(path, null)
      void seatOf(client, path).then((seat) => this.editor.client.value === client && this.seats.set(path, seat))
    }
  }

  /** Finds which of what is held brings its land along, and what was there before it. */
  private liftLand() {
    const { moving, document, editor } = this
    if (!moving || moving.lands) return
    const lands = !editor.land.isOn || editor.gizmo.value === 'scale' || moving.isRough ? [] : moving.objects.flatMap((object, i) => {
      const seat = this.seats.get(editor.prefabs.pathOf(object.prefab) ?? '')
      return seat?.stamp && fitsLand(object) ? [{ i, seat }] : []
    })
    moving.lands = lands.length > MOST_LANDS ? [] : lands
    if (!moving.lands.length) return
    // Only then is it known what the last one did.
    if (this.laying) document!.commit()
    this.trial = new LandTrial(document!, moving.isCopy ? [] : this.landUnder(moving.lands.map(({ i, seat }) => ({ object: moving.objects[i], stamp: seat.stamp! }))).filter((x) => x !== null))
    this.trialState = this.paintedState = ''
  }

  private landUnder(list: Standing[]) {
    return list.map((x) => laidUnder(this.document!, x.object) ?? guessUnder(this.document!, x))
  }

  /** The land under what is held, as it will be. For large monuments the ground is painted a moment after its heights. */
  private showTrial(isLast = false) {
    const { moving, ground, editor } = this
    if (this.laying || !ground) return
    const { parts } = editor.land
    let list: Standing[] = []
    if (moving?.lands?.length) {
      list = moving.lands.flatMap(({ i, seat }) => {
        const object = placeOfMatrix(moving.now[i])
        return fitsLand(object) ? [{ object, stamp: onlyParts(seat.stamp!, parts) }] : []
      })
    } else if (this.ghostStands) {
      this.trial ??= new LandTrial(this.document!)
      list = [{ object: this.ghostStands, stamp: onlyParts(this.shapingSeat!.stamp!, parts) }]
    } else {
      if (!this.trial) return
      this.trial = null
      this.trialState = this.paintedState = ''
      this.showsMarks.value = false
      return ground.try(null)
    }
    const state = JSON.stringify([list.map((x) => [x.object.position, x.object.rotation]), parts])
    const now = performance.now()
    const isStill = state === this.trialState
    if (isStill && state === this.paintedState) return
    const isLate = isStill ? now - this.trialAt > PAINT_AFTER : now - this.paintedAt > PAINT_AFTER * 4 + this.paintTook * 5
    const isQuick = !isLast && !!this.paintedState && this.paintTook > 12 && !isLate
    if (isStill && isQuick) return
    if (!isLast && isQuick && now - this.trialAt < this.trialTook * 1.5) return
    this.trial!.show(list, isQuick)
    ground.try(this.trial, isQuick)
    this.showsMarks.value = list.some((x) => partsIn(x.stamp).includes('topology'))
    this.trialState = state
    if (!isStill) this.trialAt = now
    if (isQuick) this.trialTook = performance.now() - now
    else {
      this.paintedState = state
      this.paintedAt = now
      this.paintTook = performance.now() - now
    }
  }

  /** What was shown stays until the map has it. */
  private lay(work: Promise<void>) {
    const laying = work.catch((ex) => this.events.onProblem(ex instanceof Error ? ex.message : String(ex))).then(() => {
      if (this.laying === laying) this.laying = null
    })
    this.laying = laying
  }

  // ---------- Moving what is selected ----------

  private showSelection() {
    const { editor } = this
    if (this.moving || this.bending) return
    const nodes = this.picked()
    // Ships stay on the water.
    const isSea = nodes.length > 0 && !!this.route()?.isSea
    this.gizmo.showX = this.gizmo.showZ = !isSea || editor.gizmo.value !== 'turn'
    this.gizmo.showY = !isSea || editor.gizmo.value === 'turn'
    if (nodes.length) return this.showNodeGizmo(nodes)
    const { value: selected } = editor.selected
    if (editor.tool.value !== 'select' || !selected.length) {
      this.gizmo.detach()
      this.outline(this.picks, editor.tool.value === 'select' || editor.tool.value === 'place' ? selected : [])
      return
    }
    this.placeHandle(selected)
    this.gizmo.attach(this.handle)
    this.gizmo.setMode(editor.gizmo.value === 'move' ? 'translate' : editor.gizmo.value === 'turn' ? 'rotate' : 'scale')
    this.gizmo.setSpace(editor.snap.space === 'local' || editor.gizmo.value === 'scale' ? 'local' : 'world')
    this.outline(this.picks, selected)
    void this.readBoxes(selected)
    // Before any of them is made larger or smaller.
    void this.learnSizes(selected, true)
  }

  private placeHandle(selected: MapObject[]) {
    const { handle } = this
    const { pivot, space } = this.editor.snap
    handle.position.copy(pivot === 'center' ? this.centerOf(selected) : this.footOf(selected))
    handle.quaternion.identity()
    handle.scale.set(1, 1, 1)
    // Of several, the last one says which way it is turned.
    if (selected.length === 1 || space === 'local') mirrored(matrixOf({ ...selected.at(-1)!, scale: [1, 1, 1] })).decompose(new THREE.Vector3(), handle.quaternion, new THREE.Vector3())
  }

  /** Where what is selected stands, in three.js space: the origin of the last one or the middle of its group, or with Center the middle of all. */
  private footOf(objects: MapObject[]) {
    const last = objects.at(-1)!
    const of = this.editor.snap.pivot === 'center' ? objects : last.group === undefined ? [last] : objects.filter((x) => x.group === last.group)
    const [x, y, z] = middleOf(of)
    return new THREE.Vector3(x, y, -z)
  }

  /** The middle of the box around all of them, in three.js space. */
  private centerOf(objects: MapObject[]) {
    if (objects.length > MOST_HELD) return this.footOf(objects)
    const all = new THREE.Box3()
    const matrix = new THREE.Matrix4()
    for (const object of objects) {
      const box = this.knownBox(object)
      if (box) all.union(box.clone().applyMatrix4(matrixOf(this.editor.prefabs.shown(object), matrix)))
      else all.expandByPoint(new THREE.Vector3(...object.position))
    }
    const middle = all.getCenter(new THREE.Vector3())
    return middle.setZ(-middle.z)
  }

  private knownBox({ prefab }: MapObject) {
    const path = this.editor.prefabs.pathOf(prefab)
    const box = path ? this.shapes?.peek(path)?.box ?? this.objects?.zones?.boxOf(path) : null
    return box && !box.isEmpty() ? box : null
  }

  /** With Pivot, several each turn and grow around their own origin, and those of a group around the middle of it. */
  private aroundOf(objects: MapObject[]): Around[] | null {
    if (this.editor.snap.pivot === 'center' || objects.length === 1) return null
    const groups = new Map<number, MapObject[]>()
    for (const object of objects) {
      if (object.group === undefined) continue
      const group = groups.get(object.group)
      if (group) group.push(object)
      else groups.set(object.group, [object])
    }
    const middles = new Map([...groups].map(([id, group]) => [id, middleOf(group)]))
    return objects.map(({ group, position }) => (group === undefined ? { at: position, isOwn: true } : { at: middles.get(group)!, isOwn: false }))
  }

  /** Boxes fit once the shape of each prefab is known. */
  private async readBoxes(selected: MapObject[]) {
    const { shapes } = this
    if (!shapes) return
    const paths = new Set<string>()
    for (const { prefab } of selected) {
      const path = this.editor.prefabs.pathOf(prefab)
      if (path && !shapes.peek(path) && !this.isShapeless.has(path)) paths.add(path)
      if (paths.size >= MOST_READ) break
    }
    if (!paths.size) return
    await Promise.all([...paths].map((x) => shapes.of(x).then(async (shape) => {
      if (shape) return
      await this.objects?.effects?.read(x)
      this.isShapeless.add(x)
    })))
    if (!this.isDisposed && !this.moving && this.editor.tool.value === 'select') {
      const { value: now } = this.editor.selected
      this.outline(this.picks, now)
      // The middle is only known with them.
      if (now.length && !this.bending && !this.editor.nodes.value.size) this.placeHandle(now)
    }
  }

  /** Whether all there is of it are particles. With `orUnread` also while that isn't known yet. */
  private isEffect({ prefab }: MapObject, orUnread: boolean) {
    const path = this.editor.prefabs.pathOf(prefab)
    if (!path || !this.shapes) return false
    return !!this.objects?.effects?.has(path) || (orUnread && !this.shapes.peek(path) && !this.isShapeless.has(path))
  }

  /** Read before, and there was nothing to draw. */
  private readonly isShapeless = new Set<string>()

  private outline(mark: Mark, all: MapObject[], allMatrices: THREE.Matrix4[] | null = null) {
    // Effects show by themselves where they are.
    const isBoxed = all.map((x) => !this.isEffect(x, mark === this.picks && all.length <= MOST_READ))
    const objects = all.filter((_, i) => isBoxed[i])
    const matrices = allMatrices && allMatrices.filter((_, i) => isBoxed[i])
    if (!objects.length) return mark.clear()
    const { prefabs, skins } = this.editor
    const { shapes } = this
    const zones = this.objects?.zones
    // Of very many only the boxes are drawn.
    const looks = shapes && this.scene.loader && objects.length <= MOST_OUTLINED ? objects.map((x) => skins.lookOf(x.key, prefabs.pathOf(x.prefab))) : null
    const isWhole = (look: string | undefined) => !!look && shapes!.peek(look)?.parts.length === 0
    mark.isCalm = !!looks?.some(isWhole)
    // Drawing a whole monument takes too long for only passing over it, and too much memory for a lot of them.
    const isFew = mark !== this.hoverMark && (looks?.filter(isWhole).length ?? 0) <= MOST_WHOLE
    looks?.forEach((x, i) => {
      if (isWhole(x) ? !isFew : x && looks.length > MOST_WHOLE && !shapes!.peek(x)) looks[i] = undefined
    })
    mark.set(objects.length, (i, matrix) => {
      const object = objects[i]
      if (matrices) matrix.copy(matrices[i])
      else matrixOf(prefabs.shown(object), matrix)
      const path = prefabs.pathOf(object.prefab)
      return (path && (this.shapes?.peek(path)?.box ?? zones?.boxOf(path))) || (object.category === 'Monument' ? LARGE_BLOCK : BLOCK)
    }, looks, (look, count, first) => shapes!.hold(look, count, this.biomeAt(objects[first].position)))
  }

  private showNodeGizmo(nodes: Vec3[]) {
    const { value: mode } = this.editor.gizmo
    const middle = middleOf(nodes.map((position) => ({ position })))
    this.handle.position.set(middle[0], middle[1] + LIFT, -middle[2])
    this.handle.quaternion.identity()
    this.handle.scale.set(1, 1, 1)
    this.gizmo.attach(this.handle)
    // One point has no turn or size.
    this.gizmo.setMode(nodes.length < 2 || mode === 'move' ? 'translate' : mode === 'turn' ? 'rotate' : 'scale')
    this.gizmo.setSpace('world')
    this.picks.clear()
  }

  private startMove() {
    if (this.editor.nodes.value.size) return this.startBend()
    this.letGo()
    const { value: objects } = this.editor.selected
    const matrices = objects.map((x) => matrixOf(this.editor.prefabs.shown(x)))
    this.handle.updateMatrix()
    const heights = objects.map(({ position: [x, y, z] }) => y - this.document!.heightAt(x, z))
    const isRough = objects.length > MOST_HELD
    // With Ctrl as well, Shift tilts it.
    const isCopy = this.wasShift && !this.isSticking
    const moving: NonNullable<EditorView['moving']> = { objects, matrices, start: this.handle.matrix.clone(), heights, crowd: null, now: matrices, from: this.pointer.clone(), sticksAt: null, wait: Infinity, isEnding: false, isCopy, isStale: false, isRough, isFinal: false, isCancelled: false, room: this.roomOf(objects, matrices), isFlush: false, isTilted: false, around: this.aroundOf(objects), lift: this.handle.position.clone().sub(this.footOf(objects)) }
    this.moving = moving
    this.setHovered(null)
    if (isRough || !this.shapes) return
    const { shapes } = this
    void Crowd.of(objects.map((x) => this.editor.skins.lookOf(x.key, this.editor.prefabs.pathOf(x.prefab))), (path, count, first) => {
      const biome = this.biomeAt(objects[first].position)
      return count > 1 ? shapes.hold(path, count, biome) : this.hold(path, true, biome)
    }).then(async (crowd) => {
      if (this.moving !== moving) return crowd.release()
      moving.crowd = crowd
      crowd.place(moving.now)
      this.castHeld()
      await crowd.add(this.scene.root)
      // Put down before it was all there.
      if (this.moving !== moving) return
      // With Shift the originals stay where they are.
      return isCopy ? undefined : this.objects!.lift(crowd.indices.map((i) => objects[i].key)).then(() => this.redrawShadows())
    }).catch(() => {}).then(() => {
      // They are gone from the picture a frame later.
      moving.wait = 2
    })
  }

  /** The shadow of what is held, which shows how high above the ground it is. */
  private castHeld() {
    const { moving } = this
    const held = moving?.crowd?.only
    const path = held && this.editor.prefabs.pathOf(moving!.objects[0].prefab)
    const box = path && this.shapes!.peek(path)?.box
    if (!held?.casters.length || !box) return
    const { center, radius } = box.getBoundingSphere(new THREE.Sphere()).applyMatrix4(moving!.now[0])
    if (radius > MOST_SHADOW) return
    for (const part of held.casters) part.castShadow = true
    this.scene.environment.movingShadows.move(held.object, center.setZ(-center.z), radius)
  }

  private redrawShadows() {
    if (this.isDisposed) return
    this.scene.props.version++
    this.scene.environment.redrawShadows()
  }

  /** What was put down, until the map draws it itself. */
  private left: Crowd | null = null

  private letGo() {
    const { left } = this
    this.left = null
    const held = left?.only
    if (held) this.scene.environment.movingShadows.remove(held.object)
    left?.release()
  }

  /** The box around everything that is moved, for sides to snap to. */
  private roomOf(objects: MapObject[], matrices: THREE.Matrix4[]): Boxed | null {
    if (!this.shapes || objects.length > 200) return null
    const boxes = objects.map((x) => {
      const path = this.editor.prefabs.pathOf(x.prefab)
      const box = path && this.shapes!.peek(path)?.box
      return box ? snapBox(path, box) : null
    })
    if (objects.length === 1) return boxes[0] && { matrix: matrices[0], box: boxes[0] }
    const all = new THREE.Box3()
    boxes.forEach((box, i) => box && all.union(box.clone().applyMatrix4(matrices[i])))
    if (all.isEmpty()) return null
    const middle = all.getCenter(new THREE.Vector3()).setY(all.min.y)
    return { matrix: new THREE.Matrix4().setPosition(middle), box: all.translate(middle.clone().negate()) }
  }

  /** With Ctrl, what is held by its middle goes to the surface under the pointer. With Shift too, it tilts the way the ground does there. */
  private stick() {
    const { moving } = this
    if (!moving) return
    if (!moving.isEnding) {
      moving.sticksAt = this.isSticking ? this.pointer : null
      moving.isTilted = this.isSticking && this.isShift
    }
    const { sticksAt } = moving
    // Its own land comes up below it, so that is no place to go by.
    const isLooking = !moving.isRough && !!this.shapes && !moving.lands?.length
    if (isLooking && moving.wait > 0) moving.wait--
    if (!sticksAt || (isLooking && moving.wait > 0)) return
    if (Math.abs(sticksAt.x) <= 1 && Math.abs(sticksAt.y) <= 1) {
      const ground = isLooking ? null : this.pickGround()
      const spot = isLooking ? (moving.isEnding ? this.probe.surfaceAt(sticksAt) : this.probe.surfaceSoon(sticksAt)) : ground && new THREE.Vector3(ground[0], ground[1], -ground[2])
      if (spot) {
        this.handle.position.copy(spot).add(moving.lift)
        moving.isStale = true
      }
    }
    if (moving.isEnding) this.endMove()
  }

  private get isSticking() {
    return this.isCtrl && this.gizmo.axis === 'XYZ' && this.gizmo.mode === 'translate'
  }

  /** Ctrl was held during this drag. It stays that way until the end, or things would jump back to the larger steps. */
  private readonly isFine = shallowRef(false)
  /** Where the handle takes the pointer to be. */
  private readonly held = new THREE.Vector2()

  private setFine(isOn: boolean) {
    this.isFine.value = isOn
  }

  /** What Snap goes by, with a tenth of it for fine moves. */
  private get steps() {
    const { isOn, move, turn, scale } = this.editor.snap
    const by = this.isFine.value ? FINE : 1
    return { isOn, move: move * by, turn: turn * by, scale: scale * by }
  }

  /** With Ctrl the handle follows the pointer only a tenth of the way. It goes on from there without it. */
  private slowDown() {
    const gizmo = this.gizmo as TransformControls & { _getPointer: (event: PointerEvent) => { x: number; y: number; button: number } }
    const last = new THREE.Vector2()
    const getPointer = gizmo._getPointer
    gizmo._getPointer = (event) => {
      const real = getPointer(event)
      const { held } = this
      // Held by its middle, Ctrl puts things onto what is under the pointer.
      if (!gizmo.dragging || (this.moving && gizmo.axis === 'XYZ' && gizmo.mode === 'translate')) held.set(real.x, real.y)
      else {
        const isFine = event.ctrlKey || event.metaKey
        if (isFine && !this.isFine.value && (real.x !== last.x || real.y !== last.y)) this.setFine(true)
        const by = isFine ? FINE : 1
        held.x += (real.x - last.x) * by
        held.y += (real.y - last.y) * by
      }
      last.set(real.x, real.y)
      return { x: held.x, y: held.y, button: real.button }
    }
  }

  /** Moves by even steps from where it was, or with Grid from line to line of the map. */
  private inSteps() {
    const { handle, gizmo } = this
    const start = (this.bending ?? this.moving)?.start
    const { isOn, move } = this.steps
    const { space } = this.editor.snap
    if (!start || gizmo.mode !== 'translate' || this.isSticking || !(isOn || space === 'grid')) return
    const axis = gizmo.axis ?? ''
    const from = new THREE.Vector3()
    if (space !== 'grid') from.setFromMatrixPosition(start)
    // Points of roads have their handle a little above them.
    else if (this.bending) from.y = LIFT
    const turned = new THREE.Quaternion()
    if (gizmo.space === 'local') turned.setFromRotationMatrix(start)
    const by = handle.position.clone().sub(from).applyQuaternion(turned.clone().invert())
    for (const [i, name] of (['x', 'y', 'z'] as const).entries()) if (axis.includes('XYZ'[i])) by[name] = Math.round(by[name] / move) * move
    handle.position.copy(by.applyQuaternion(turned).add(from))
  }

  private move() {
    this.inSteps()
    if (this.bending) {
      this.handle.updateMatrix()
      const axis = this.gizmo.axis ?? ''
      const isFlat = this.gizmo.mode === 'translate' ? !axis.includes('Y') : this.gizmo.mode === 'rotate' ? axis === 'Y' : axis !== 'Y'
      return this.bend(mirrored(new THREE.Matrix4().multiplyMatrices(this.handle.matrix, this.bending.start.clone().invert())), isFlat)
    }
    if (this.gizmo.mode === 'scale') this.grow()
    // With the next frame, as the mouse can be faster than that.
    if (this.moving) this.moving.isStale = true
  }

  /** The controls go by how far from the middle the pointer took hold, so close to it sizes explode. This goes by how far it moved. */
  private grow() {
    const { handle, moving } = this
    const gizmo = this.gizmo as TransformControls & { pointStart: THREE.Vector3; pointEnd: THREE.Vector3 }
    const { isOn, scale: step } = this.steps
    const { camera, renderer } = this.scene
    const axis = gizmo.axis ?? ''
    if (!moving) return
    const sized = (by: number) => Math.max(isOn ? step : 0.01, isOn ? Math.round(by / step) * step : by)
    if (axis === 'XYZ') {
      const { clientWidth, clientHeight } = renderer.domElement
      const pixels = ((this.held.x - moving.from.x) * clientWidth + (this.held.y - moving.from.y) * clientHeight) / 2
      handle.scale.setScalar(sized(2 ** (pixels / 150)))
      return
    }
    // As far as an arm of the handle is long makes it twice as large.
    const arm = (camera.position.distanceTo(handle.position) * Math.min(1.9 * Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, 7) * gizmo.size) / 8
    const turned = handle.quaternion.clone().invert()
    const from = gizmo.pointStart.clone().applyQuaternion(turned)
    const to = gizmo.pointEnd.clone().applyQuaternion(turned)
    for (const [i, name] of (['x', 'y', 'z'] as const).entries()) {
      handle.scale[name] = axis.includes('XYZ'[i]) ? sized(1 + ((to[name] - from[name]) * (from[name] < 0 ? -1 : 1)) / arm) : 1
    }
  }

  /** What is held goes where the handle is. Once a frame at most. */
  private follow() {
    const { moving } = this
    if (!moving?.isStale) return
    moving.isStale = false
    const { snap, gizmo } = this.editor
    const { value: mode } = gizmo
    this.applyTyped()
    const isSideways = mode === 'move' && !moving.sticksAt && !this.gizmo.axis?.includes('Y')
    const isAlongGround = isSideways && snap.followsGround
    moving.isFlush = false
    if (mode === 'move' && snap.toObjects && !moving.sticksAt && !this.isFine.value && this.readout.number === null) this.pullToOthers(isAlongGround)
    this.handle.updateMatrix()
    this.showReadout()
    // What the handle did, in the map's own space.
    const step = mirrored(new THREE.Matrix4().multiplyMatrices(this.handle.matrix, moving.start.clone().invert()))
    // Too many to go through: their boxes move as one, and each finds its place at the end.
    if (moving.isRough && !moving.isFinal) {
      moving.now = []
      return this.picks.boxes.shift(step)
    }
    this.liftLand()
    const { around } = moving
    const turned = new THREE.Quaternion().setFromRotationMatrix(step)
    // Along the object, each goes around its own sides by as much as the handle did around its.
    const facing = snap.space === 'local' ? new THREE.Quaternion().setFromRotationMatrix(mirrored(moving.start)) : null
    moving.now = moving.matrices.map((matrix, i) => {
      if (mode === 'scale') return matrixOf({ ...moving.objects[i], ...this.grown(i, moving) })
      if (mode === 'turn' && around) {
        const { at, isOwn } = around[i]
        const turn = turned.clone()
        if (isOwn && facing) {
          const own = quaternionOf(moving.objects[i].rotation).multiply(facing.clone().invert())
          turn.premultiply(own).multiply(own.invert())
        }
        const middle = new THREE.Vector3(...at)
        const place = new THREE.Vector3().setFromMatrixPosition(matrix).sub(middle).applyQuaternion(turn).add(middle)
        return new THREE.Matrix4().makeRotationFromQuaternion(turn).multiply(matrix).setPosition(place)
      }
      const next = new THREE.Matrix4().multiplyMatrices(step, matrix)
      // Dragged along the ground, things keep standing on it.
      if (isAlongGround && !moving.isFlush) {
        const { elements } = next
        elements[13] = this.document!.heightAt(elements[12], elements[14]) + moving.heights[i]
      }
      const land = moving.lands?.find((x) => x.i === i)
      if (land) {
        // As high as the game would put it, by the land without it.
        const { elements } = next
        if (isAlongGround || (mode === 'move' && moving.sticksAt)) elements[13] = this.trial!.without(() => seatHeight(this.document!, land.seat, elements[12], elements[14], moving.objects[i].rotation[1]))
        return next
      }
      if (moving.isTilted || (snap.leans && !moving.isFlush && (isSideways || (mode === 'move' && moving.sticksAt)))) this.lean(next, moving.objects[i], !!moving.sticksAt)
      return next
    })
    this.outline(this.picks, moving.objects, moving.now)
    moving.crowd?.place(moving.now)
    this.castHeld()
  }

  /** Turns something the way the ground goes where it is now. What stood straight up or already leaned keeps the way it looks. */
  private lean(matrix: THREE.Matrix4, object: MapObject, isAnywhere: boolean) {
    const { elements } = matrix
    const [x, y, z] = [elements[12], elements[13], elements[14]]
    const up = new THREE.Vector3(0, 1, 0)
    const own = quaternionOf(object.rotation)
    const was = new THREE.Vector3(...this.document!.normalAt(object.position[0], object.position[2]))
    const stood = up.clone().applyQuaternion(own)
    // Tilted with Shift it lies flat on the ground, also when it leaned some other way. What was laid on its side stays so.
    const from = this.moving?.isTilted && stood.y > 0.5 ? stood : stood.distanceTo(was) < stood.distanceTo(up) ? was : up
    const to = isAnywhere && !this.isOnGround([x, y, z]) ? up : new THREE.Vector3(...this.document!.normalAt(x, z))
    const turn = new THREE.Quaternion().setFromUnitVectors(from, to).multiply(own)
    const place = new THREE.Vector3(x, y, z)
    matrix.compose(place, turn, new THREE.Vector3(...this.editor.prefabs.shown(object).scale))
  }

  /** Sides of what is dragged snap to those of what is around it. */
  private pullToOthers(isAlongGround: boolean) {
    const { moving, handle } = this
    if (!moving?.room) return
    const axis = this.gizmo.axis ?? ''
    handle.updateMatrix()
    const step = mirrored(new THREE.Matrix4().multiplyMatrices(handle.matrix, moving.start.clone().invert()))
    const matrix = new THREE.Matrix4().multiplyMatrices(step, moving.room.matrix)
    const at = new THREE.Vector3().setFromMatrixPosition(matrix).toArray() as Vec3
    const start = new THREE.Vector3().setFromMatrixPosition(moving.room.matrix)
    let rise = 0
    if (isAlongGround) {
      rise = this.document!.heightAt(at[0], at[2]) - this.document!.heightAt(start.x, start.z)
      matrix.elements[13] += rise
    }
    const without = new Set(moving.isCopy ? [] : moving.objects.map((x) => x.key))
    const size = moving.room.box.getSize(new THREE.Vector3()).length() * matrix.getMaxScaleOnAxis()
    const by = snapTo({ matrix, box: moving.room.box }, this.boxesNear(at, NEAREST + size / 2, without), this.snapReach(at))
    if (!by) return
    by.y += rise
    by.z *= -1
    if (axis.length === 1) {
      // Held by one arrow, it only goes that way.
      const way = this.wayOf(axis)
      if (!isAlongGround) by.copy(way.multiplyScalar(by.dot(way)))
      else by.set(way.x * by.dot(way), by.y, way.z * by.dot(way))
    } else if (!axis.includes('Y') && !isAlongGround) by.y = 0
    handle.position.add(by)
    moving.isFlush = true
  }

  /** The direction of an arrow of the handle, in three.js space. */
  private wayOf(axis: string) {
    const way = new THREE.Vector3(axis === 'X' ? 1 : 0, axis === 'Y' ? 1 : 0, axis === 'Z' ? 1 : 0)
    return this.gizmo.space === 'local' ? way.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(this.moving!.start)) : way
  }

  /** The number typed while dragging, instead of what the mouse says. */
  private applyTyped() {
    const { handle, moving } = this
    const value = this.readout.number
    const axis = this.gizmo.axis ?? ''
    if (value === null || !moving) return
    const start = new THREE.Vector3().setFromMatrixPosition(moving.start)
    if (this.gizmo.mode === 'translate' && axis.length === 1) {
      // The map has z the other way around.
      handle.position.copy(start).addScaledVector(this.wayOf(axis), axis === 'Z' ? -value : value)
    } else if (this.gizmo.mode === 'rotate' && axis.length === 1) {
      const turn = new THREE.Quaternion().setFromAxisAngle(this.wayOf(axis), (axis === 'Z' ? value : -value) * THREE.MathUtils.DEG2RAD)
      handle.quaternion.setFromRotationMatrix(moving.start).premultiply(turn)
    } else if (this.gizmo.mode === 'scale' && value > 0) {
      for (const [i, name] of (['x', 'y', 'z'] as const).entries()) handle.scale[name] = axis.includes('XYZ'[i]) ? value : 1
    }
  }

  private showReadout() {
    const { handle, moving, gizmo } = this
    if (!moving) return
    const name = gizmo.axis ?? ''
    const axis = name.length === 1 && 'XYZ'.includes(name) ? ('XYZ'.indexOf(name) as Axis) : null
    let text: string
    if (gizmo.mode === 'translate') {
      const by = handle.position.clone().sub(new THREE.Vector3().setFromMatrixPosition(moving.start))
      const far = axis === null ? by.length() : by.dot(this.wayOf(name)) * (name === 'Z' ? -1 : 1)
      text = `${far.toFixed(this.isFine.value ? 3 : 2)} m`
    } else if (gizmo.mode === 'rotate') {
      const from = new THREE.Quaternion().setFromRotationMatrix(moving.start)
      const turn = handle.quaternion.clone().multiply(from.invert())
      if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w)
      const angle = 2 * Math.acos(Math.min(1, turn.w)) * THREE.MathUtils.RAD2DEG
      const sign = axis === null ? 1 : Math.sign(this.wayOf(name).dot(new THREE.Vector3(turn.x, turn.y, turn.z))) * (name === 'Z' ? 1 : -1)
      text = `${(angle * sign).toFixed(this.isFine.value ? 2 : 1)}°`
    } else text = `× ${Math.max(handle.scale.x, handle.scale.y, handle.scale.z) === 1 ? Math.min(handle.scale.x, handle.scale.y, handle.scale.z).toFixed(2) : Math.max(handle.scale.x, handle.scale.y, handle.scale.z).toFixed(2)}`
    const here = this.pointerOnScreen
    this.readout.show(text, here.x, here.y, axis)
  }

  /** Numbers while something is dragged, and Esc to put it back. Gives whether the key was for that. */
  typeWhileDragging(event: KeyboardEvent) {
    if (!this.moving || event.ctrlKey || event.metaKey) return false
    if (event.key === 'Escape') this.cancelMove()
    else if (event.key === 'Enter') this.gizmo.pointerUp(null)
    else if ((this.gizmo.axis?.length === 1 || this.gizmo.mode === 'scale') && this.readout.type(event.key)) this.moving.isStale = true
    else return !event.altKey && !/^Shift|^F\d/.test(event.key)
    return true
  }

  private cancelMove() {
    if (!this.moving) return
    this.moving.isCancelled = true
    this.gizmo.pointerUp(null)
  }

  /** Each object grows along its own sides, so none gets skewed. Several that grow as one also move apart. */
  private grown(i: number, { objects, start, around }: NonNullable<EditorView['moving']>) {
    const { scale } = this.handle
    const object = objects[i]
    const own = around?.[i]
    const isOne = own?.isOwn ?? objects.length === 1
    const even = Math.cbrt(Math.abs(scale.x * scale.y * scale.z)) || 1
    const by = isOne ? [scale.x, scale.y, scale.z] : [even, even, even]
    const from = own ? new THREE.Vector3(...own.at) : new THREE.Vector3().setFromMatrixPosition(mirrored(start))
    const away = new THREE.Vector3(...object.position).sub(from)
    // Its own origin stays exactly where it is.
    const isStill = away.lengthSq() < 1e-8
    const turned = isOne ? quaternionOf(object.rotation) : new THREE.Quaternion()
    away.applyQuaternion(turned.clone().invert()).multiply(new THREE.Vector3(...by)).applyQuaternion(turned).add(from)
    const position = isStill ? object.position : (away.toArray().map((v) => Number(v.toFixed(4))) as Vec3)
    const size = this.editor.prefabs.shown(object).scale
    return { position, scale: size.map((v, i) => Number((v * by[i]).toFixed(5))) as Vec3, isScaled: true }
  }

  private endMove() {
    if (this.bending) return this.endBend({ translate: 'Move', rotate: 'Turn', scale: 'Scale' }[this.gizmo.mode])
    const { moving, document } = this
    if (!moving) return
    const { isCancelled } = moving
    if (this.isSticking && !moving.isEnding && !isCancelled) {
      // The last bit of the way, or a click too short to have shown anything yet.
      moving.isEnding = true
      moving.sticksAt = this.pointer.clone()
      moving.isTilted = this.isShift
      return
    }
    // The last move may not have been drawn yet, and many are only worked out now.
    const isMoved = moving.isStale || moving.now !== moving.matrices
    moving.isFinal = true
    if (isMoved && !isCancelled && (moving.isStale || moving.isRough)) {
      moving.isStale = true
      this.follow()
    }
    if (!isCancelled) this.showTrial(true)
    this.readout.hide()
    this.moving = null
    const names = { move: 'Move', turn: 'Turn', scale: 'Scale' }
    const { snap, gizmo } = this.editor
    const { value: mode } = gizmo
    const moved = isCancelled || !isMoved ? [] : moving.objects.map((object, i) => {
      if (mode === 'scale') return { ...object, ...this.grown(i, moving) }
      const { position, rotation } = placeOfMatrix(moving.now[i])
      // Only what was meant to change, so nothing drifts from being worked out again and again.
      if (mode === 'turn') return { ...object, position: moving.around?.[i].isOwn ? object.position : position, rotation }
      return { ...object, position, rotation: (snap.leans || moving.isTilted) && !moving.lands?.some((x) => x.i === i) ? rotation : object.rotation }
    })
    // Someone else who edits the map may have deleted some of them meanwhile.
    const changed = moving.isCopy ? moved : moved.filter((x) => document!.objects.has(x.key))
    const lands = (moving.lands ?? []).flatMap(({ i, seat }) => {
      const at = changed.indexOf(moved[i])
      return at >= 0 && fitsLand(moved[i]) ? [{ at, was: moving.objects[i], stamp: onlyParts(seat.stamp!, this.editor.land.parts) }] : []
    })
    if (lands.length) {
      const old = moving.isCopy ? [] : this.landUnder(lands.map(({ was, at }) => ({ object: was, stamp: moving.lands!.find((x) => moved[x.i] === changed[at])!.seat.stamp! })))
      const { editor } = this
      this.lay(document!.editSlowly(moving.isCopy ? 'Duplicate' : names[mode], function* () {
        const put = moving.isCopy ? editor.addCopies(changed) : changed
        if (!moving.isCopy) document!.change('objects', changed)
        yield* layLand(document!, lands.map(({ at, stamp }) => ({ object: put[at], stamp })), old, put.map((x) => x.key))
      }))
    } else if (changed.length && moving.isCopy) this.editor.addCopies(changed)
    else if (changed.length) document!.edit(names[mode], () => document!.change('objects', changed))
    const { crowd } = moving
    this.left = crowd
    void this.objects!.lift([]).then(() => new Promise((resolve) => setTimeout(resolve, LEFT_FOR))).then(() => {
      if (crowd && this.left === crowd) this.letGo()
      this.redrawShadows()
    })
    this.showSelection()
  }

  /** With Ctrl and the arrow keys, by a step of the snapping, sideways the way the camera looks. */
  nudge(code: string) {
    const { editor } = this
    const { snap, selected, tool } = editor
    if (tool.value !== 'select' || !selected.value.length || this.moving) return false
    const step = snap.isOn || snap.space === 'grid' ? snap.move : 0.1
    if (code === 'PageUp' || code === 'PageDown') editor.nudge([0, code === 'PageUp' ? step : -step, 0])
    else {
      const [side, ahead] = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[code] ?? [0, 0]
      if (!side && !ahead) return false
      this.scene.camera.getWorldDirection(this.looking)
      // The side of the map that is nearest to where the camera looks.
      const isNorth = Math.abs(this.looking.z) >= Math.abs(this.looking.x)
      const [x, z] = isNorth ? [0, -Math.sign(this.looking.z) || 1] : [Math.sign(this.looking.x), 0]
      editor.nudge([(x * ahead + z * side) * step, 0, (z * ahead - x * side) * step])
    }
    return true
  }

  // ---------- Measuring ----------

  private tapeState = ''

  private showTape(spot: Vec3 | null) {
    const { tool, measured } = this.editor
    const { value: points } = measured
    if (tool.value !== 'measure' && !points.length) {
      if (this.tapeState) this.tape.clear()
      if (this.tapeState) this.tapeDots.set([])
      this.tapeState = ''
      return
    }
    // Right after a click there is nothing to measure yet.
    const next = tool.value === 'measure' && points.length && spot && distance(spot, points.at(-1)!) > 0.05 ? spot : null
    const state = `${points.length}|${points[0]}|${next}`
    if (state !== this.tapeState) this.tape.set(points, next)
    this.tapeState = state
    this.tape.update((at) => this.onScreen(at))
  }

  // ---------- Roads, ship routes and patrols ----------

  private route(): Route | null {
    const { editor, document } = this
    if (!document) return null
    if (editor.tool.value === 'paths') {
      const path = editor.route.key === null ? null : document.paths.get(editor.route.key)
      return path ? { nodes: path.nodes, isClosed: isLoop(path.nodes), isSea: false, set: (nodes, name) => this.bendPath(path, nodes, name) } : null
    }
    if (editor.tool.value !== 'logic' || editor.logic.key === null) return null
    const item = document.logic.get(editor.logic.key)
    if (item?.kind === 'zone' && item.shape === 'outline') return { nodes: item.nodes, isClosed: true, isSea: false, set: (nodes, name) => document.edit(name, () => document.change('logic', [reshaped(item, { nodes }, (x, z) => document.heightAt(x, z))])) }
    if (item?.kind !== 'cargo' && item?.kind !== 'bradley' && item?.kind !== 'route') return null
    return { nodes: item.nodes, isClosed: item.kind === 'cargo' || item.isLoop, isSea: item.kind === 'cargo', set: (nodes, name) => document.edit(name, () => document.change('logic', [{ ...item, nodes }])) }
  }

  /** The picked points of the route that is being changed. */
  private picked(): Vec3[] {
    const { size } = this.editor.nodes.value
    const nodes = size ? this.route()?.nodes : null
    return nodes ? [...this.editor.nodes.value].flatMap((i) => (nodes[i] ? [nodes[i]] : [])) : []
  }

  private pickNodes(which: Iterable<number>, mode: 'set' | 'add' | 'toggle' = 'set') {
    const route = this.route()
    if (!route) return
    const count = countOf(route.nodes)
    const found = [...which].map((i) => i % count)
    const next = new Set(mode === 'set' ? [] : this.editor.nodes.value)
    const isOut = mode === 'toggle' && found.every((x) => next.has(x))
    for (const i of found) isOut ? next.delete(i) : next.add(i)
    this.editor.nodes.value = next
  }

  /** The point of the route under the pointer, -1 if there is none. */
  private nodeHere() {
    const { route: drawn, logic } = this.editor
    const route = drawn.isDrawing || logic.isDrawing ? null : this.route()
    if (!route) return -1
    const here = this.pointerOnScreen
    let best = GRAB
    let index = -1
    route.nodes.slice(0, countOf(route.nodes)).forEach((node, i) => {
      const at = this.onScreen(lifted(node))
      const far = at ? Math.hypot(at.x - here.x, at.y - here.y) : Infinity
      if (far < best) {
        best = far
        index = i
      }
    })
    return index
  }

  private grab() {
    const index = this.nodeHere()
    if (index >= 0) this.grabbed = { index, start: this.pickGround() ?? this.route()!.nodes[index] }
  }

  /** Pulls the point under the pointer over the ground, with the others that are picked. */
  private dragNode(spot: Vec3) {
    const { grabbed, press } = this
    if (!grabbed || !press?.isDrag) return
    if (!this.bending) {
      if (!this.editor.nodes.value.has(grabbed.index)) this.pickNodes([grabbed.index], press.keys.shift || press.keys.ctrl ? 'add' : 'set')
      this.startBend()
    }
    this.bend(new THREE.Matrix4().makeTranslation(spot[0] - grabbed.start[0], 0, spot[2] - grabbed.start[2]), true)
  }

  private startBend() {
    const route = this.route()
    if (!route) return
    this.handle.updateMatrix()
    // Points of ship routes and patrols are far apart and move one by one.
    const reach = this.editor.tool.value === 'paths' ? this.editor.route.reach : 0
    this.bending = { nodes: route.nodes, weights: weightsOf(route.nodes, this.editor.nodes.value, reach), start: this.handle.matrix.clone(), now: route.nodes }
  }

  /** Moves the points by this from where they were. Flat keeps them as high over the ground as they are. */
  private bend(step: THREE.Matrix4, isFlat: boolean) {
    const { bending } = this
    const route = this.route()
    if (!bending || !route) return
    const heightAt = (x: number, z: number) => this.document!.heightAt(x, z)
    const at = new THREE.Vector3()
    bending.now = bending.nodes.map((node, i) => {
      const weight = bending.weights[i]
      if (!weight) return node
      at.set(...node).applyMatrix4(step)
      const [x, y, z] = [at.x, at.y, at.z].map((v, axis) => node[axis] + (v - node[axis]) * weight)
      return [x, route.isSea ? 0 : isFlat ? heightAt(x, z) + node[1] - heightAt(node[0], node[2]) : y, z]
    })
    this.bends++
  }

  private endBend(verb: string) {
    const { bending } = this
    this.bending = null
    if (bending && bending.now !== bending.nodes) this.route()?.set(bending.now, `${verb} ${this.editor.nodes.value.size === 1 ? 'point' : 'points'}`)
    this.showSelection()
  }

  private removeNodes() {
    const route = this.route()
    const { value: picked } = this.editor.nodes
    if (!route || !picked.size || this.bending) return
    const nodes = without(route.nodes, picked, route.isClosed)
    if (nodes) route.set(nodes, picked.size === 1 ? 'Delete point' : 'Delete points')
  }

  /** Puts a new point where the line is under the pointer. */
  private addNode() {
    const route = this.route()
    if (!route) return
    const here = this.pointerOnScreen
    const { nodes } = route
    const isOpenEnd = !route.isClosed || countOf(nodes) < nodes.length
    let best = GRAB + 2
    let found: { index: number; at: Vec3 } | null = null
    for (let i = 1; i < nodes.length + (isOpenEnd ? 0 : 1); i++) {
      const [from, to] = [nodes[i - 1], nodes[i % nodes.length]]
      const [a, b] = [this.onScreen(lifted(from)), this.onScreen(lifted(to))]
      if (!a || !b) continue
      const { t, far } = alongLine(here, a, b)
      if (far >= best) continue
      best = far
      found = { index: i, at: from.map((v, axis) => v + (to[axis] - v) * t) as Vec3 }
    }
    if (!found) return
    route.set([...nodes.slice(0, found.index), found.at, ...nodes.slice(found.index)], 'Add point')
    this.pickNodes([found.index])
  }

  private settled(nodes: Vec3[], path: Parameters<typeof routeKind>[0]) {
    return settle(nodes, (x, z) => this.document!.heightAt(x, z), routeKind(path))
  }

  private setPoints(points: Vec3[]) {
    this.points = points
    this.editor.route.points = this.editor.logic.points = points.length
  }

  private addPoint(spot: Vec3) {
    const { route } = this.editor
    const last = this.points.at(-1)
    if (last && flatDistance(last, spot) < 1) return
    const first = this.points[0]
    const at = first && this.onScreen(first)
    const here = this.pointerOnScreen
    // Back at the first point it becomes a loop.
    if (this.points.length > 2 && at && Math.hypot(at.x - here.x, at.y - here.y) < GRAB + 3) {
      if (route.isDrawing) this.points.push([...first])
      this.editor.logic.isLoop = true
      return this.finishDrawing()
    }
    this.setPoints([...this.points, spot])
  }

  undoPoint() {
    if (!this.points.length) return false
    this.setPoints(this.points.slice(0, -1))
    return true
  }

  private get drawnKind() {
    const { tab } = this.editor.logic
    return tab === 'cargo' ? ('cargo' as const) : tab === 'npcs' ? ('route' as const) : ('bradley' as const)
  }

  /** The line through the points clicked so far. */
  private lineOf(points: Vec3[]): Vec3[] {
    const { route, logic } = this.editor
    if (points.length < 2) return points
    if (logic.isDrawing && logic.tab === 'zones') return [...points, points[0]]
    // They find their own way from one point to the next.
    if (logic.isDrawing && this.drawnKind === 'route') return points
    if (logic.isDrawing) {
      const line = points.length > 2 ? smoothLine(points, this.drawnKind === 'cargo', this.drawnKind === 'cargo' ? 60 : 12) : evenly(points, 12)
      return line.map(([x, , z]) => [x, this.drawnKind === 'cargo' ? 0 : this.document!.heightAt(x, z), z])
    }
    const loop = isLoop(points)
    const nodes = smoothLine(loop ? points.slice(0, -1) : points, loop)
    if (loop) nodes[nodes.length - 1] = [...nodes[0]]
    return settle(nodes, (x, z) => this.document!.heightAt(x, z), route.kind)
  }

  private finishDrawing() {
    const { editor, document } = this
    const { route, logic } = editor
    const { points } = this
    if (!document) return
    if (route.isDrawing && points.length > 1) {
      const { settings, name } = ROUTES[route.kind]
      const path: MapPathItem = { ...settings, key: document.nextKey(), name: nextName(document.paths.values(), name), nodes: this.lineOf(points) }
      if (isLoop(path.nodes)) path.start = path.end = false
      document.edit(`Draw ${ROUTES[route.kind].label.toLowerCase()}`, () => {
        this.fitLand(path)
        document.change('paths', [path])
      })
      route.key = path.key
    } else if (logic.isDrawing && logic.tab === 'zones') this.zones.finish(points)
    else if (logic.isDrawing && points.length > (this.drawnKind === 'cargo' ? 2 : 1)) {
      const nodes = this.lineOf(points)
      const key = document.nextKey()
      if (this.drawnKind === 'cargo') {
        // The first point follows the last by itself.
        if (distance(nodes[0], nodes.at(-1)!) < 1) nodes.pop()
        const old = [...document.logic.values()].filter((x) => x.kind === 'cargo').map((x) => x.key)
        document.edit('Draw ship route', () => document.change('logic', [{ key, kind: 'cargo', nodes } satisfies CargoPath], old))
      } else if (this.drawnKind === 'route') {
        const names = new Set([...document.logic.values()].flatMap((x) => (x.kind === 'route' ? [x.name] : [])))
        let number = 1
        while (names.has(`Route ${number}`)) number++
        document.edit('Draw NPC route', () => document.change('logic', [{ key, kind: 'route', name: `Route ${number}`, nodes, isLoop: logic.isLoop } satisfies NpcRoute]))
      } else {
        const count = [...document.logic.values()].filter((x) => x.kind === 'bradley').length
        document.edit('Draw patrol', () => document.change('logic', [{ key, kind: 'bradley', name: `Bradley ${count + 1}`, nodes, isLoop: true, respawnMinutes: 0 } satisfies BradleyPath]))
      }
      logic.key = key
    }
    this.cancelDrawing()
  }

  private cancelDrawing() {
    this.editor.route.isDrawing = this.editor.logic.isDrawing = this.editor.logic.isLoop = false
    this.setPoints([])
  }

  /** Changes the land along a path the way the tool is set. Part of the step that is open. */
  fitLand(path: MapPathItem) {
    const { shape, ground, topology } = this.editor.route
    if (shape || ground || topology) this.land.watch(path.key, this.document!.grids.height.data, () => applyRoadbed(this.document!, path, { shape, ground, topology }))
  }

  /** The land goes along with a road or river, the way the tool is set. */
  private bendPath(path: MapPathItem, nodes: Vec3[], name: string) {
    const document = this.document!
    const { shape, ground, topology } = this.editor.route
    const next = { ...path, nodes }
    document.edit(name, () => {
      if (path.width && (shape || ground || topology)) moveRoadbed(document, path, next, { shape, ground, topology }, [...document.paths.values()].filter((x) => x.key !== path.key), this.land)
      document.change('paths', [next])
    })
  }

  /** Moves the one point that is picked to an exact place. */
  private setNode(axis: number, value: number) {
    const route = this.route()
    const [index] = this.editor.nodes.value
    if (!route?.nodes[index]) return
    const moved = route.nodes[index].map((v, i) => (i === axis ? value : v)) as Vec3
    const isBoth = countOf(route.nodes) < route.nodes.length && index === 0
    route.set(route.nodes.map((x, i) => (i === index || (isBoth && i === route.nodes.length - 1) ? moved : x)), 'Move point')
  }

  private nearestLine(lines: Iterable<{ key: number; nodes: Vec3[] }>) {
    const here = this.pointerOnScreen
    let best = GRAB + 2
    let found: number | null = null
    for (const { key, nodes } of lines) {
      let last: ReturnType<typeof this.onScreen> = null
      for (const node of nodes) {
        const at = this.onScreen(node)
        if (at && last) {
          const { far } = alongLine(here, last, at)
          if (far < best) {
            best = far
            found = key
          }
        }
        last = at
      }
    }
    return found
  }

  private nearestPath() {
    return this.nearestLine(this.document!.paths.values())
  }

  private nearestLogic() {
    return this.nearestLine([...this.document!.logic.values()].filter((x) => x.kind === (this.editor.logic.tab === 'npcs' ? 'route' : this.editor.logic.tab)) as BradleyPath[])
  }

  private showRoutes() {
    this.isRoutesDirty = false
    const { editor, document } = this
    const tool = editor.tool.value
    const lines: Line[] = []
    if (tool === 'paths') {
      for (const path of document!.paths.values()) {
        const isChosen = path.key === editor.route.key
        lines.push({ points: path.nodes.map(lifted), color: isChosen ? PICKED : routeColor(routeKind(path)), width: isChosen ? 4 : 2.5, opacity: isChosen ? 1 : 0.75 })
      }
    } else if (tool === 'logic' && editor.logic.tab !== 'wires') {
      for (const item of document!.logic.values()) {
        if (item.kind !== 'cargo' && item.kind !== 'bradley' && item.kind !== 'route') continue
        const isChosen = item.key === editor.logic.key
        lines.push({ points: item.nodes.map(lifted), isClosed: item.kind === 'cargo' || item.isLoop, color: isChosen ? PICKED : item.kind === 'cargo' ? '#7fd0ee' : item.kind === 'route' ? '#e58a4a' : '#e8c93f', width: isChosen ? 4 : 2.5, opacity: isChosen ? 1 : 0.75 })
      }
    }
    this.routes.set(lines)
    const route = this.route()
    this.dots.set(route ? this.apart(route.nodes) : [])
  }

  /** Leaves out points that would cover each other on screen. */
  private apart(nodes: Vec3[]) {
    const { value: picked } = this.editor.nodes
    let last: { x: number; y: number } | null = null
    return nodes.slice(0, countOf(nodes)).flatMap((node, i) => {
      const at = this.onScreen(node)
      if (!at || (!picked.has(i) && last && Math.hypot(at.x - last.x, at.y - last.y) < 26)) return []
      last = at
      return [{ at: lifted(node), color: picked.has(i) ? PICKED : '#ffffff' }]
    })
  }

  private readonly seenFrom = new THREE.Vector3()
  private sketched = ''

  /** What is only being drawn or dragged so far. */
  private showSketch(spot: Vec3 | null) {
    if (this.grabbed && spot) this.dragNode(spot)
    const { route, logic } = this.editor
    const isDrawing = route.isDrawing || logic.isDrawing
    const state = this.bending ? `g${this.bends}` : isDrawing ? `d${this.points.length}|${spot}` : ''
    if (state === this.sketched) return
    const wasDrawing = this.sketched !== ''
    this.sketched = state
    if (!state) {
      this.sketch.clear()
      if (wasDrawing) this.isRoutesDirty = true
      return
    }
    if (this.bending) {
      const { now } = this.bending
      this.sketch.set([{ points: now.map(lifted), color: '#ffffff', width: 3, isClosed: this.editor.tool.value === 'logic' && this.route()?.isClosed }])
      return this.dots.set(this.apart(now))
    }
    const all = spot ? [...this.points, spot] : this.points
    const color = route.isDrawing ? ROUTES[route.kind].color : '#7fd0ee'
    this.sketch.set(all.length > 1 ? [{ points: this.lineOf(all).map(lifted), color, width: 4 }] : [])
    this.dots.set(this.points.map((at, i) => ({ at: lifted(at), color: i ? '#ffffff' : PICKED })))
  }

  // ---------- Wires ----------

  private async showWires() {
    this.isWiresDirty = false
    const { editor, document } = this
    if (editor.tool.value !== 'logic' || editor.logic.tab !== 'wires') {
      if (this.isShowingWires) this.picks.clear()
      this.isShowingWires = false
      return this.wires.clear()
    }
    this.isShowingWires = true
    const lines: Line[] = []
    for (const item of [...document!.logic.values()]) {
      if (item.kind !== 'wire') continue
      const from = document!.objects.get(item.from)
      const to = document!.objects.get(item.to)
      if (!from || !to) continue
      const [a, b] = await Promise.all([this.socket(from, 'outputs', item.output), this.socket(to, 'inputs', item.input)])
      const isChosen = editor.logic.object === item.from || editor.logic.object === item.to
      lines.push({ points: [a, ...item.points, b], color: WIRES[item.color], width: isChosen ? 5 : 3 })
    }
    if (this.isDisposed || this.isWiresDirty || !this.isShowingWires) return
    this.wires.set(lines)
    const object = editor.logic.object === null ? null : document!.objects.get(editor.logic.object)
    const path = object && editor.prefabs.pathOf(object.prefab)
    if (path) await this.shapes?.of(path)
    this.outline(this.picks, object ? [object] : [])
  }

  private isShowingWires = false

  private async socket(object: MapObject, side: 'inputs' | 'outputs', index: number): Promise<Vec3> {
    const path = this.editor.prefabs.pathOf(object.prefab)
    const facts = path ? await this.editor.factsOf(path) : null
    return this.editor.socketPosition(object, (facts?.[side]?.[index] ?? facts?.[side]?.at(-1))?.position ?? [0, 0.5, 0])
  }

  dispose() {
    window.removeEventListener('pointerup', this.onUp)
    document.removeEventListener('pointerlockchange', this.onLock)
    window.removeEventListener('keydown', this.onHeld)
    window.removeEventListener('keyup', this.onHeld)
    this.doors?.dispose()
    this.brushes.dispose()
    this.ground?.dispose()
    this.navigation.dispose()
    this.isDisposed = true
    this.scope.stop()
    this.stopListening()
    this.ghost?.release()
    this.moving?.crowd?.release()
    this.letGo()
    this.outlines.dispose()
    this.readout.dispose()
    this.tape.clear()
    this.tapeDots.dispose()
    this.objects?.dispose()
    this.shapes?.dispose()
    this.gizmo.detach()
    this.gizmo.dispose()
    for (const lines of [this.routes, this.sketch, this.wires]) lines.clear()
    this.dots.dispose()
    this.zones.dispose()
    this.probe.dispose()
    this.frame.remove()
    this.scene.dispose()
    closeMemory()
  }
}

/** Works out where a click would put things, without using up any keys. */
class GhostPlace {
  constructor(
    private readonly editor: Editor,
    private readonly document: MapDocument
  ) {}

  at(position: Vec3, turn: number, scale: number, isOnGround: boolean) {
    const { leans, offset } = this.editor.place
    const up = leans && isOnGround ? this.document.normalAt(position[0], position[2]) : ([0, 1, 0] as Vec3)
    const lean = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...up))
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(position[0], position[1] + offset, position[2]), lean.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn * THREE.MathUtils.DEG2RAD)), new THREE.Vector3(scale, scale, scale))
    return [placeOfMatrix(matrix)]
  }
}

const SPAWN_COLORS = { trees: '#4fd06a', ore: '#ffb43c', animals: '#ff6d8a' }
const NONE: ReadonlySet<number> = new Set()
/** What something turns and grows around, in the map's space: its own origin, or the middle of its group. */
interface Around {
  at: Vec3
  isOwn: boolean
}

/** What is around something counts for snapping when its middle is this close, besides half its own size (m). */
const NEAREST = 12
const blockOf = (half: number) => new THREE.Box3(new THREE.Vector3(-half, 0, -half), new THREE.Vector3(half, half * 2.4, half))
/** Around what has no shape of its own. */
const BLOCK = blockOf(1.1)
const LARGE_BLOCK = blockOf(4)
/** How far lines and points hang over the ground (m). */
const LIFT = 0.6
const lifted = ([x, y, z]: Vec3): Vec3 => [x, y + LIFT, z]
/** How far along a line on screen the nearest place to a point is, and how many pixels away. */
function alongLine(here: { x: number; y: number }, from: { x: number; y: number }, to: { x: number; y: number }) {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const t = Math.min(1, Math.max(0, ((here.x - from.x) * dx + (here.y - from.y) * dy) / (dx * dx + dy * dy || 1)))
  return { t, far: Math.hypot(here.x - from.x - dx * t, here.y - from.y - dy * t) }
}
const stop = (event: Event) => event.preventDefault()
