import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { effectScope, watch, watchEffect } from 'vue'
import { Doors, isDoorPath, type PlacedDoor } from '../../control-panel/map3d/render/doors'
import { MapScene } from '../../control-panel/map3d/render/map-scene'
import { closeMemory, openMemory } from '../../control-panel/map3d/render/memory-budget'
import { Navigation, type Pose, type Side } from '../../control-panel/map3d/render/navigation'
import { outfit } from '../../control-panel/map3d/outfit'
import type { PlayerState } from '../../control-panel/map3d/render/player'
import { Shapes } from '../../control-panel/map3d/render/shapes'
import { viewerSettings, walkSettings } from '../../control-panel/map3d/settings'
import type { MapWorldInfo, Monument } from '../../control-panel/map3d/world/map-data'
import { gridOf, skyAt } from '../../control-panel/map3d/world/places'
import type { AssetClient } from '../../rust-files/client'
import type { ProceduralAssets } from '../../rust-files/library'
import { type Editor, FAR_ZONES, middleOf } from '../editor'
import { prefabId } from '../../server/protocol'
import type { Vec3 } from '../format/world-file'
import type { Change, MapDocument, MapPathItem } from '../model/document'
import { TOPOLOGIES } from '../model/layers'
import type { BradleyPath, CargoPath, LogicItem } from '../model/logic'
import type { MapObject } from '../model/objects'
import { readableName } from '../model/prefabs'
import { countOf, distance, drawnPath, evenly, flatDistance, isLoop, nextName, routeColor, routeKind, ROUTES, settle, smoothLine, weightsOf, without } from '../model/routes'
import { matrixOf, mirrored, placeOfMatrix } from '../model/transform'
import { reshaped } from '../model/zones'
import { type Paint, paintDab, sample, SculptStroke, buildRamp, weightAt } from '../terrain/brush'
import { applyRoadbed } from '../terrain/roadbed'
import { LandMemory, moveRoadbed } from '../terrain/roadbed-move'
import { DepthProbe } from './depth-probe'
import { shaping } from '../check/footing'
import { MONUMENT, seatHeight, seatOf } from '../terrain/monument-seat'
import { fieldOf, GroundLayer, placeOf } from './ground-layer'
import { Dots, type Line, Lines } from './lines'
import { ObjectLayer } from './object-layer'
import { GroundOverlay } from './overlay'
import { ZoneTool } from './zone-tool'

/** Pixels the pointer may move and still count as a click. */
const CLICK = 4
/** Pixels around a point or line that count as on it. */
const GRAB = 11
/** Objects that are drawn while they are being moved. More only show their boxes. */
const MOST_HELD = 40
const MOST_BOXES = 400
/** Green goes unseen on grass, so what is picked is this on the map. */
const PICKED = '#ffd54a'
/** How often the numbers of the place under the mouse change (ms). */
const SPOT_TIME = 60
const WIRES: Record<string, string> = { Gray: '#9a9a9a', Red: '#e04a3f', Green: '#58b95a', Blue: '#4a7fe0', Yellow: '#e8c93f', Pink: '#ee7fb5', Purple: '#9a5fd0', Orange: '#ee8a3a', White: '#f2f2f2', LightBlue: '#7fd0ee', Invisible: '#5b5b5b' }

type Held = { object: THREE.Group; release: () => void }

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
  private readonly boxes = new Lines()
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
  private stroke: SculptStroke | null = null
  private isPainting = false
  private rampStart: [number, number] | null = null
  private lastSpot: Vec3 | null = null
  private spotShown = -Infinity
  private before: Float32Array | null = null
  private touchedArea: { x0: number; z0: number; x1: number; z1: number } | null = null
  /** The points of a line that is being drawn. */
  private points: Vec3[] = []
  /** The point of a route under the pointer when it went down, and where on the ground that was. */
  private grabbed: { index: number; start: Vec3 } | null = null
  /** Points of a route on their way, by the gizmo or the pointer. */
  private bending: { nodes: Vec3[]; weights: number[]; start: THREE.Matrix4; now: Vec3[] } | null = null
  private bends = 0
  private land = new LandMemory()
  private moving: { objects: MapObject[]; matrices: THREE.Matrix4[]; start: THREE.Matrix4; heights: number[]; held: Map<number, Held>; now: THREE.Matrix4[]; from: THREE.Vector2; sticksAt: THREE.Vector2 | null; wait: number; isEnding: boolean } | null = null
  private ghost: { id: string; prefab: number; group: THREE.Group; release: () => void } | null = null
  private ghostId = ''
  private turn = 0
  private size = 1
  private isRoutesDirty = true
  private isWiresDirty = true
  private isMonumentsDirty = true

  constructor(
    container: HTMLElement,
    private readonly editor: Editor,
    readonly events: { onLoad: (text: string, part: number) => void; onProblem: (text: string) => void; onLost: () => void; onTurn: (heading: number, pitch: number) => void; onWalk: (isOn: boolean) => void; onAim: (text: string) => void; onPace: (pace: number) => void; onNoclip: (isOn: boolean) => void; onPlayer: (state: PlayerState) => void }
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
    this.scene.onWalkChange = this.onWalk
    this.scene.onNoclipChange = (isOn) => events.onNoclip(isOn)
    this.scene.player.onState = (state) => events.onPlayer(state)
    document.addEventListener('pointerlockchange', this.onLock)
    this.probe = new DepthProbe(this.scene)
    this.scene.surfaceAt = (at) => this.probe.surfaceAt(at)
    const { controls, renderer, camera } = this.scene
    this.navigation = new Navigation(this.scene, { middle: () => this.middle(), altClick: (event) => this.pickUp(event) })
    this.navigation.onPace = events.onPace
    const canvas = renderer.domElement
    canvas.setAttribute('aria-label', 'The map. Alt and the left button go around the selection, the right button looks around, the middle one moves the view and the wheel zooms.')
    this.gizmo = new TransformControls(camera, canvas)
    this.gizmo.setSize(0.9)
    this.scene.scene.add(this.handle, this.gizmo.getHelper())
    this.gizmo.addEventListener('dragging-changed', ({ value }) => {
      controls.enabled = !value
      if (value) this.startMove()
      else this.endMove()
    })
    this.gizmo.addEventListener('objectChange', () => this.move())
    this.scene.root.add(this.boxes.group, this.routes.group, this.sketch.group, this.wires.group, this.dots.points)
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
    window.addEventListener('keydown', this.onCtrl)
    window.addEventListener('keyup', this.onCtrl)
    canvas.addEventListener('pointermove', this.onMove)
    canvas.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('pointercancel', this.onUp)
    canvas.addEventListener('pointerleave', this.onLeave)
    canvas.addEventListener('dblclick', this.onDouble)
    canvas.addEventListener('contextmenu', stop)
    this.editor.focus = (position, far) => this.scene.focus(position, far)
    this.editor.finishDrawing = () => this.finishDrawing()
    this.editor.cancelDrawing = () => this.cancelDrawing()
    this.editor.removeNodes = () => this.removeNodes()
    this.editor.pickAllNodes = () => this.pickNodes(this.route()?.nodes.keys() ?? [])
    this.editor.setNode = (axis, value) => this.setNode(axis, value)
    this.editor.dragOver = (event) => this.dragOver(event)
    this.editor.dropPrefab = (event) => this.drop(event)
    this.scope.run(() => this.watch())
  }

  private watch() {
    const { editor } = this
    watch(outfit, ({ worn, isKept }) => {
      this.scene.player.wear(worn)
      this.scene.player.keep(isKept)
    }, { immediate: true })
    watch(editor.document, (value) => this.open(value), { immediate: true })
    // Before what goes by them.
    watch([() => editor.route.key, () => editor.logic.key, () => editor.logic.tab, editor.tool], () => (editor.nodes.value = NONE), { flush: 'sync' })
    watch([editor.selection, editor.nodes, editor.tool, editor.gizmo, () => editor.snap.isLocal], () => this.showSelection())
    watch(editor.nodes, () => (this.isRoutesDirty = true))
    watch(() => [editor.view.zones, editor.view.zoneRange], () => this.showZones())
    watch([editor.tool, () => editor.logic.tab, () => editor.logic.key, () => editor.view.zones], () => (this.zones.isDirty = true))
    watch(() => editor.logic.isDrawing, () => this.zones.cancel())
    watchEffect(() => {
      const { isOn, move, turn, scale } = editor.snap
      this.gizmo.setTranslationSnap(isOn ? move : null)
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
    watchEffect(() => {
      const { layer, topology, opacity, spawns } = editor.paint
      const rules = editor.spawnRules.value.filter((x) => x.group === spawns || x.name === spawns)
      if (editor.tool.value === 'paint' && rules.length) return this.overlay.showSpawns(rules, opacity, SPAWN_COLORS[rules[0].group])
      if (editor.tool.value !== 'paint' || layer === 'alpha' || layer === 'water') return this.overlay.show('none', 0)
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
    this.objects = null
    this.ground = null
    this.document = document
    this.showSelection()
    if (!document) return
    const field = fieldOf(document)
    this.info = { protocol: 1, worldName: document.name.value, level: '', procedural: false, custom: true, size: document.size, seed: 0, ...placeOf(document.size), resolutions: { height: 0, splat: 0, biome: 0, topology: 0, water: 0, alpha: 0 }, config: null, monuments: [], time: null }
    this.scene.setWorld(this.info, field)
    this.overlay.setField(field)
    this.ground = new GroundLayer(document, this.scene)
    this.land = new LandMemory()
    this.objects = new ObjectLayer(document, this.scene, this.editor.prefabs, () => this.shapes)
    this.showZones()
    this.stopListening = document.listen({ onItems: (change) => this.onItems(change), onGrid: (name, rect) => this.ground?.change(name, rect) })
    this.isRoutesDirty = this.isWiresDirty = this.isMonumentsDirty = this.zones.isDirty = true
    void this.loadAssets()
  }

  /** Call when the game's files were opened or closed. */
  async loadAssets() {
    const { document, info, objects } = this
    const client = this.editor.client.value
    if (!document || !info || !objects) return
    if (!client || !this.editor.prefabs.isKnown.value) return
    const isCurrent = () => !this.isDisposed && this.document === document && this.editor.client.value === client
    this.isMonumentsDirty = true
    // Doors belong to the files that were open.
    this.walk(false)
    try {
      this.events.onLoad('Reading what the ground looks like', 0)
      this.procedural = await client.procedural()
      if (!isCurrent()) return
      info.config = this.procedural.terrain
      if (info.config) {
        this.scene.terrain?.setSplats(info.config.splats)
        this.scene.field!.buildMacroColor(info.config.splats)
        this.scene.refreshTerrainMaps(info)
      }
      this.shapes?.dispose()
      this.shapes = new Shapes(client, () => this.scene.loader)
      objects.useZones(client)
      const { procedural } = this
      void this.learnSizes(document.objects.values())
      this.scene.onPlaced = () => {
        objects.begin()
        void this.loadGhost()
        const { paths } = this.scene
        void paths?.loadKits(procedural).then(() => {
          if (isCurrent()) for (const path of document.paths.values()) paths.setPath(path.key, drawnPath(path))
        })
      }
      await this.scene.loadAssets(
        client,
        info,
        async () => objects.start(),
        async () => null,
        async () => [],
        ({ label, done, total }) => this.events.onLoad(total && done >= total * 0.97 ? '' : label, total ? done / total : 0),
        (text) => this.events.onProblem(text)
      )
    } catch (ex) {
      if (isCurrent()) this.events.onProblem(ex instanceof Error ? ex.message : String(ex))
    }
    if (isCurrent()) this.events.onLoad('', 0)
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
    if (objects.length) {
      void this.learnSizes(objects.flatMap((x) => (x.after ? [x.after as MapObject] : [])))
      this.objects?.change(objects)
      this.showSelection()
      this.isWiresDirty = true
      if (objects.some((x) => isLabelled(x.before as MapObject) || isLabelled(x.after as MapObject))) this.isMonumentsDirty = true
    }
    for (const { key, after } of paths) this.scene.paths?.setPath(key, after ? drawnPath(after as MapPathItem) : null)
    if (paths.length) this.isRoutesDirty = true
    if (logic.length) this.isRoutesDirty = this.isWiresDirty = this.zones.isDirty = true
    const { route, logic: routes, tool, nodes } = this.editor
    const change = (tool.value === 'paths' ? paths : logic).find((x) => x.key === (tool.value === 'paths' ? route.key : routes.key))
    if (!change || !nodes.value.size) return
    // With points gone or added, the numbers mean others.
    const count = (x: object | null) => (x && 'nodes' in x ? (x.nodes as Vec3[]).length : 0)
    if (count(change.before) !== count(change.after)) nodes.value = NONE
    this.showSelection()
  }

  private showMonuments() {
    this.isMonumentsDirty = false
    const monuments: Monument[] = []
    for (const object of this.document!.objects.values()) {
      if (!isLabelled(object)) continue
      const path = this.editor.prefabs.pathOf(object.prefab)
      const isMarker = !!path?.includes('monument_marker')
      if (!path && object.category !== 'Monument') continue
      if (path && !isMarker && object.category !== 'Monument') continue
      monuments.push({ label: isMarker ? object.category : path ? readableName(path) : 'Monument', prefab: '', position: object.position, rotation: [0, 0, 0, 1] })
    }
    this.scene.setMonuments(monuments)
  }

  // ---------- Every frame ----------

  private readonly update = (seconds: number) => {
    const { document, editor } = this
    if (!document) return
    if (this.isMonumentsDirty) this.showMonuments()
    editor.stats.value = this.scene.stats
    this.stick()
    const spot = this.isOver || this.press ? this.pickSpot() : null
    const tool = editor.tool.value
    const isBrush = tool === 'sculpt' || tool === 'paint' || (tool === 'place' && editor.place.isScatter)
    this.overlay.brush(isBrush && spot ? [spot[0], spot[2]] : null, editor.brush, this.stroke || this.isPainting ? PICKED : '#ffffff')
    if (spot) {
      // The numbers in the page don't have to be new in every frame.
      const now = performance.now()
      const isNews = !editor.spot.value || (now - this.spotShown > SPOT_TIME && distance(spot, editor.spot.value.position) > 0.01)
      if (isNews) this.spotShown = now
      if (isNews) editor.spot.value = { position: spot, slope: (Math.acos(document.normalAt(spot[0], spot[2])[1]) * 180) / Math.PI }
      this.work(spot, seconds)
      this.lastSpot = spot
    }
    this.showGhost(spot)
    this.ground?.update()
    this.objects?.update()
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

  // ---------- Walking ----------

  private doors: Doors | null = null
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
      if (path && isDoorPath(path)) doors.push({ key: object.key, path, position: object.position, matrix: () => matrixOf(prefabs.shown(object)) })
    }
    this.doors = new Doors(doors, scene, client, (keys) => objects.lift(keys), shapes, this.events.onAim)
  }

  private showZones() {
    const { zones, zoneRange } = this.editor.view
    this.objects?.setZonesShown(zones && !this.isWalking, zoneRange >= FAR_ZONES ? Infinity : zoneRange)
  }

  private readonly onWalk = (isOn: boolean) => {
    this.isOver = this.wasLocked = false
    this.editor.spot.value = null
    this.doors?.dispose()
    this.doors = null
    // On foot the map looks the way it does in the game, without names and what only helps editing.
    this.scene.setMarkersEnabled(this.editor.view.labels && !isOn)
    this.showZones()
    const { boxes, routes, sketch, wires, objects } = this
    for (const group of [boxes.group, routes.group, sketch.group, wires.group, objects?.markers]) if (group) group.visible = !isOn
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
    const field = this.scene.field!
    this.raycaster.setFromCamera(this.pointer, this.scene.camera)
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
        const half = field.size[0] / 2
        return Math.abs(x) > half || Math.abs(z) > half ? null : [x, isSea ? 0 : field.heightAt(x, z), z]
      }
      if (direction.y >= 0 && height > 600) return null
      last = t
      t += Math.max(0.4, height * 0.5)
    }
    return null
  }

  /** Where something would be placed: on whatever is under the pointer, also on top of other things. */
  private pickSpot(): Vec3 | null {
    const ground = this.pickGround()
    const { editor, scene } = this
    if (editor.tool.value !== 'place' || editor.place.isScatter || !this.ghost) return ground
    const point = this.probe.surfaceAt(this.pointer)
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
    return Math.abs(y - this.scene.field!.heightAt(x, z)) < 1e-3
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

  /** Alt and a click takes the paint from the ground. */
  private pickUp(event: PointerEvent) {
    if (this.editor.tool.value !== 'paint' || !this.document) return
    this.aim(event)
    const spot = this.pickGround()
    if (spot) this.pickLayer(spot)
  }

  /** Letters fly now, and don't pick tools. */
  get isFlying() {
    return this.navigation.isFlying
  }

  /** The key flew, and is only let go of later than the mouse. */
  isHeld(code: string) {
    return this.navigation.isHeld(code)
  }

  private readonly onCtrl = (event: KeyboardEvent) => {
    this.isCtrl = event.ctrlKey || event.metaKey
  }

  private aim(event: PointerEvent | MouseEvent) {
    this.isCtrl = event.ctrlKey || event.metaKey
    const rect = this.scene.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === 'touch' || !this.document || this.scene.walking) return
    this.aim(event)
    // It only knows what is under the pointer once that has moved.
    if (this.gizmo.object) this.gizmo.pointerHover(this.pointer as unknown as PointerEvent)
    if (this.gizmo.object && this.gizmo.axis) {
      // It lies over the points it moves. Ctrl and Shift still pick those, and one pulled by its middle stays on the ground.
      const isPicking = (event.ctrlKey || event.metaKey || event.shiftKey || this.gizmo.axis === 'XYZ') && this.nodeHere() >= 0
      if (!isPicking) return
      event.stopImmediatePropagation()
    }
    this.scene.renderer.domElement.setPointerCapture(event.pointerId)
    this.press = { x: event.clientX, y: event.clientY, isDrag: false, keys: { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey } }
    const spot = this.pickGround()
    const { editor, document } = this
    const tool = editor.tool.value
    if (tool === 'sculpt' && spot) {
      if (editor.sculpt.mode === 'ramp') this.rampStart = [spot[0], spot[2]]
      else {
        document.begin('Sculpt')
        const opposite: Record<string, 'raise' | 'lower' | 'smooth'> = { raise: 'lower', lower: 'raise' }
        const mode = event.shiftKey ? 'smooth' : event.ctrlKey || event.metaKey ? opposite[editor.sculpt.mode] ?? editor.sculpt.mode : editor.sculpt.mode
        this.stroke = new SculptStroke(document, mode, editor.brush, editor.limits, editor.sculpt.height, spot[0], spot[2])
        this.noteHeights()
      }
    } else if (tool === 'paint' && spot) {
      document.begin('Paint')
      this.isPainting = true
    } else if (tool === 'place' && editor.place.isScatter && spot) {
      document.begin('Scatter')
      this.isPainting = true
    } else if ((tool === 'paths' || tool === 'logic') && !this.zones.down(spot)) this.grab()
  }

  private readonly onMove = (event: PointerEvent) => {
    if (this.scene.walking) return
    this.aim(event)
    this.isOver = true
    const { press } = this
    if (!press) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK) press.isDrag = true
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

  private readonly onUp = (event: PointerEvent) => {
    const { press, document } = this
    if (event.button !== 0 || !press || !document) return
    this.aim(event)
    this.press = null
    this.frame.hidden = true
    if (this.stroke) {
      this.stroke = null
      if (this.editor.sculpt.movesObjects) this.moveWithGround()
      document.commit()
      return
    }
    if (this.isPainting) {
      this.isPainting = false
      return document.commit()
    }
    if (this.rampStart) {
      const from = this.rampStart
      this.rampStart = null
      const spot = this.pickGround()
      if (spot) document.edit('Ramp', () => {
        this.noteHeights()
        buildRamp(document, this.editor.brush, from, [spot[0], spot[2]])
        const reach = this.editor.brush.radius
        this.touchedArea = { x0: Math.min(from[0], spot[0]) - reach, x1: Math.max(from[0], spot[0]) + reach, z0: Math.min(from[1], spot[2]) - reach, z1: Math.max(from[1], spot[2]) + reach }
        if (this.editor.sculpt.movesObjects) this.moveWithGround()
      })
      return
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
    if (!press.isDrag) this.click(mode)
  }

  private click(mode: 'set' | 'add' | 'toggle') {
    const { editor } = this
    const tool = editor.tool.value
    const spot = this.pickSpot()
    if (tool === 'select') void this.pickObject().then((key) => (key === null ? mode === 'set' && editor.select([]) : editor.select([key], mode)))
    else if (tool === 'place' && !editor.place.isScatter && spot) this.placeAt(spot)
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

  private async pickObject() {
    if (!this.objects) return null
    this.raycaster.setFromCamera(this.pointer, this.scene.camera)
    const flip = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.y, -v.z)
    const ray = new THREE.Ray(flip(this.raycaster.ray.origin), flip(this.raycaster.ray.direction))
    // Lines and handles don't write any depth, so they aren't in the way.
    const point = this.probe.at(this.pointer)
    return this.objects.pick(ray, point && flip(point), NONE)
  }

  private selectBox(from: { x: number; y: number }, to: { clientX: number; clientY: number }, mode: 'set' | 'add' | 'toggle') {
    const isInside = this.boxOf(from, to)
    const keys: number[] = []
    for (const object of this.document!.objects.values()) if (isInside(object.position)) keys.push(object.key)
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
    return (position: Vec3) => {
      const at = this.onScreen(position)
      return !!at && at.x >= x0 && at.x <= x1 && at.y >= y0 && at.y <= y1 && at.far < far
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

  private work(spot: Vec3, seconds: number) {
    const { editor, document } = this
    if (this.stroke) {
      this.stroke.dab(spot[0], spot[2], seconds)
      const { radius } = editor.brush
      const area = { x0: spot[0] - radius, z0: spot[2] - radius, x1: spot[0] + radius, z1: spot[2] + radius }
      const all = this.touchedArea
      this.touchedArea = all ? { x0: Math.min(all.x0, area.x0), z0: Math.min(all.z0, area.z0), x1: Math.max(all.x1, area.x1), z1: Math.max(all.z1, area.z1) } : area
    } else if (this.isPainting && editor.tool.value === 'paint') {
      const { layer, splat, biome, topology, isErasing, waterLevel } = editor.paint
      const paint: Paint = { layer, value: layer === 'splat' ? splat : layer === 'biome' ? biome : topology, isErasing: isErasing !== !!this.press?.keys.ctrl, level: waterLevel }
      // Fast strokes leave no gaps.
      const from = this.lastSpot ?? spot
      const steps = this.press?.isDrag ? Math.min(12, Math.max(1, Math.ceil(flatDistance(from, spot) / (editor.brush.radius * 0.35)))) : 1
      for (let i = 1; i <= steps; i++) paintDab(document!, paint, editor.brush, editor.limits, from[0] + ((spot[0] - from[0]) * i) / steps, from[2] + ((spot[2] - from[2]) * i) / steps, seconds / steps)
    } else if (this.isPainting) this.scatter(spot, seconds)
  }

  /** How high the ground is under every object, to move them along with it. */
  private noteHeights() {
    const { objects } = this.document!
    this.touchedArea = null
    this.before = new Float32Array(objects.size)
    let i = 0
    for (const { position } of objects.values()) this.before[i++] = this.document!.heightAt(position[0], position[2])
  }

  private moveWithGround() {
    const { before, touchedArea: area, document } = this
    this.before = null
    if (!before || !area) return
    const moved: MapObject[] = []
    let i = 0
    for (const object of document!.objects.values()) {
      const [x, y, z] = object.position
      const height = before[i++]
      // What hangs in the air or is deep under the ground wasn't standing on it.
      if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1 || Math.abs(y - height) > 6) continue
      const by = document!.heightAt(x, z) - height
      if (Math.abs(by) > 0.02) moved.push({ ...object, position: [x, y + by, z] })
    }
    if (moved.length) document!.change('objects', moved)
  }

  private pickLayer(spot: Vec3) {
    const { paint } = this.editor
    if (paint.layer === 'splat' || paint.layer === 'biome') paint[paint.layer] = sample(this.document!, paint.layer, spot[0], spot[2])
    else if (paint.layer === 'topology') paint.topology = sample(this.document!, 'topology', spot[0], spot[2]) || paint.topology
    else if (paint.layer === 'water') paint.waterLevel = Math.round(sample(this.document!, 'water', spot[0], spot[2]) * 10) / 10
  }

  private owed = 0

  private scatter(spot: Vec3, seconds: number) {
    const { editor, document } = this
    const { brush, place, limits } = editor
    if (!place.path && !place.custom) return
    this.owed += seconds * (4 + place.density * 60)
    const added: MapObject[] = []
    const logic: LogicItem[] = []
    const gap = Math.max(0.3, place.spacing)
    while (this.owed > 1) {
      this.owed--
      const angle = Math.random() * Math.PI * 2
      const far = Math.sqrt(Math.random()) * brush.radius
      const x = spot[0] + Math.cos(angle) * far
      const z = spot[2] + Math.sin(angle) * far
      if (Math.random() > weightAt(brush, (x - spot[0]) / brush.radius, (z - spot[2]) / brush.radius)) continue
      const height = document!.heightAt(x, z)
      const slope = (Math.acos(document!.normalAt(x, z)[1]) * 180) / Math.PI
      if (limits.isOn && (height < limits.minHeight || height > limits.maxHeight || slope < limits.minSlope || slope > limits.maxSlope)) continue
      if (this.scattered.some((p) => Math.hypot(p[0] - x, p[1] - z) < gap)) continue
      this.scattered.push([x, z])
      const objects = editor.objectsAt([x, height, z], place.randomTurn ? Math.random() * 360 : place.turn, this.randomSize())
      added.push(...objects)
      logic.push(...editor.logicAt(objects))
    }
    if (!added.length) return
    document!.change('objects', added)
    document!.change('logic', logic)
  }

  /** Where the scatter brush put something since the tool was picked. */
  private scattered: [number, number][] = []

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
    const { place, seat } = this.editor
    return place.shapes && !place.isScatter && !place.custom && seat.value?.path === place.path ? seat.value : null
  }

  /** What a click there would place: a monument with land of its own stands upright, as high as in the game. */
  private aimAt(spot: Vec3): [position: Vec3, turn: number, scale: number, isOnGround: boolean] {
    const [x, y, z] = this.snapped(spot)
    const turn = this.turn + this.editor.place.turn
    const seat = this.shapingSeat
    return seat ? [[x, seatHeight(this.document!, seat, x, z, turn), z], turn, seat.stamp ? 1 : this.size, false] : [[x, y, z], turn, this.size, this.isOnGround(spot)]
  }

  private placeAt(spot: Vec3) {
    const { editor, document } = this
    const objects = editor.objectsAt(...this.aimAt(spot))
    if (!objects.length) return []
    const put = () => {
      document!.change('objects', objects)
      document!.change('logic', editor.logicAt(objects))
    }
    const stamp = this.shapingSeat?.stamp
    if (stamp) {
      void document!.editSlowly('Place', function* () {
        put()
        yield* shaping(document!, [{ object: objects[0], stamp }])
      })
    } else document!.edit('Place', put)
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
    const spot = this.isOver && this.document ? this.pickSpot() : null
    return spot ? this.placeAt(spot) : []
  }

  private snapped(spot: Vec3): Vec3 {
    const { isOn, move } = this.editor.snap
    if (!isOn) return spot
    const x = Math.round(spot[0] / move) * move
    const z = Math.round(spot[2] / move) * move
    return [x, this.isOnGround(spot) ? this.document!.heightAt(x, z) : spot[1], z]
  }

  private async hold(path: string) {
    const shape = await this.shapes?.hold(path).catch(() => undefined)
    // The rest is for what can't be seen anyway, not for what couldn't be read.
    const zones = this.objects?.zones
    if (shape === null) return (await zones?.hold(path)) ?? null
    // Its volumes go along.
    const own = shape && this.editor.view.zones && zones?.has(path) ? await zones.hold(path) : null
    if (!shape || !own) return shape ?? null
    shape.object.add(own.object)
    return { object: shape.object, release: () => (own.release(), shape.release()) }
  }

  /** Reads what is about to be placed, so it can be seen before it is. */
  private async loadGhost() {
    const { place, tool } = this.editor
    this.scattered = []
    this.owed = 0
    const isWanted = tool.value === 'place' && !place.isScatter && !!this.shapes
    const parts = !isWanted ? [] : place.custom ? place.custom.objects : place.path ? [{ prefab: 0, position: [0, 0, 0] as Vec3, rotation: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 }] : []
    const id = parts.length ? place.custom?.id ?? place.path : ''
    if (id === this.ghostId && (this.ghost || !id)) return
    this.ghostId = id
    this.ghost?.release()
    this.ghost = null
    this.roll()
    if (!id) return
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
    if (!ghost) return
    ghost.group.visible = !!spot
    if (!spot) return
    // One object with the place and turn a click would give it.
    const [object] = spot ? new GhostPlace(editor, this.document!).at(...this.aimAt(spot)) : []
    if (object) matrixOf(object, ghost.group.matrix)
    ghost.group.matrixWorldNeedsUpdate = true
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
      this.boxes.set(editor.tool.value === 'select' || editor.tool.value === 'place' ? this.boxLines(selected, null) : [])
      return
    }
    const middle = middleOf(selected)
    this.handle.position.set(middle[0], middle[1], -middle[2])
    this.handle.quaternion.identity()
    this.handle.scale.set(1, 1, 1)
    if (selected.length === 1) {
      this.handle.position.set(selected[0].position[0], selected[0].position[1], -selected[0].position[2])
      mirrored(matrixOf({ ...selected[0], scale: [1, 1, 1] })).decompose(new THREE.Vector3(), this.handle.quaternion, new THREE.Vector3())
    }
    this.gizmo.attach(this.handle)
    this.gizmo.setMode(editor.gizmo.value === 'move' ? 'translate' : editor.gizmo.value === 'turn' ? 'rotate' : 'scale')
    this.gizmo.setSpace(editor.snap.isLocal || editor.gizmo.value === 'scale' ? 'local' : 'world')
    this.boxes.set(this.boxLines(selected, null))
    void this.readBoxes(selected)
    // Before any of them is made larger or smaller.
    void this.learnSizes(selected, true)
  }

  /** Boxes fit once the shape of each prefab is known. */
  private async readBoxes(selected: MapObject[]) {
    const { shapes } = this
    if (!shapes) return
    const paths = new Set(selected.slice(0, MOST_BOXES).map((x) => this.editor.prefabs.pathOf(x.prefab)).filter((x): x is string => !!x && !shapes.peek(x)))
    if (!paths.size) return
    await Promise.all([...paths].map((x) => shapes.of(x)))
    if (!this.isDisposed && !this.moving && this.editor.tool.value === 'select') this.boxes.set(this.boxLines(this.editor.selected.value, null))
  }

  private boxLines(objects: MapObject[], matrices: THREE.Matrix4[] | null): Line[] {
    const at = new THREE.Vector3()
    return objects.slice(0, MOST_BOXES).flatMap((object, i) => {
      const matrix = matrices?.[i] ?? matrixOf(this.editor.prefabs.shown(object))
      const path = this.editor.prefabs.pathOf(object.prefab)
      const half = object.category === 'Monument' ? 4 : 1.1
      const box = (path && (this.shapes?.peek(path)?.box ?? this.objects?.zones?.boxOf(path))) || new THREE.Box3(new THREE.Vector3(-half, 0, -half), new THREE.Vector3(half, half * 2.4, half))
      const corner = (x: number, y: number, z: number) => at.set(x ? box.max.x : box.min.x, y ? box.max.y : box.min.y, z ? box.max.z : box.min.z).applyMatrix4(matrix).toArray() as Vec3
      const color = PICKED
      return [
        ...[0, 1].map((y) => ({ points: [corner(0, y, 0), corner(1, y, 0), corner(1, y, 1), corner(0, y, 1)], isClosed: true, color })),
        ...[[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, z]) => ({ points: [corner(x, 0, z), corner(x, 1, z)], color })),
      ]
    })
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
    this.boxes.clear()
  }

  private startMove() {
    if (this.editor.nodes.value.size) return this.startBend()
    const { value: objects } = this.editor.selected
    const matrices = objects.map((x) => matrixOf(this.editor.prefabs.shown(x)))
    this.handle.updateMatrix()
    const heights = objects.map(({ position: [x, y, z] }) => y - this.document!.heightAt(x, z))
    const moving: NonNullable<EditorView['moving']> = { objects, matrices, start: this.handle.matrix.clone(), heights, held: new Map<number, Held>(), now: matrices, from: this.pointer.clone(), sticksAt: null, wait: Infinity, isEnding: false }
    this.moving = moving
    if (objects.length > MOST_HELD || !this.shapes) return
    const { shapes } = this
    void Promise.all(objects.map(async (object, i) => {
      const path = this.editor.prefabs.pathOf(object.prefab)
      const held = path ? await this.hold(path) : null
      if (held) moving.held.set(i, held)
    })).then(() => {
      if (this.moving !== moving) return moving.held.forEach((x) => x.release())
      moving.held.forEach(({ object }) => this.scene.root.add(object))
      this.showHeld()
      return this.objects!.lift([...moving.held.keys()].map((i) => objects[i].key))
    }).catch(() => {}).then(() => {
      // They are gone from the picture a frame later.
      moving.wait = 2
    })
  }

  /** With Ctrl, what is held by its middle goes to the surface under the pointer. */
  private stick() {
    const { moving } = this
    if (!moving) return
    if (!moving.isEnding) moving.sticksAt = this.isSticking ? this.pointer : null
    const { sticksAt } = moving
    const isLooking = moving.objects.length <= MOST_HELD && !!this.shapes
    if (isLooking && moving.wait > 0) moving.wait--
    if (!sticksAt || (isLooking && moving.wait > 0)) return
    if (Math.abs(sticksAt.x) <= 1 && Math.abs(sticksAt.y) <= 1) {
      const ground = isLooking ? null : this.pickGround()
      const spot = isLooking ? this.probe.surfaceAt(sticksAt) : ground && new THREE.Vector3(ground[0], ground[1], -ground[2])
      if (spot) {
        this.handle.position.copy(spot)
        this.follow()
      }
    }
    if (moving.isEnding) this.endMove()
  }

  private get isSticking() {
    return this.isCtrl && this.gizmo.axis === 'XYZ' && this.gizmo.mode === 'translate'
  }

  private move() {
    if (this.bending) {
      this.handle.updateMatrix()
      const axis = this.gizmo.axis ?? ''
      const isFlat = this.gizmo.mode === 'translate' ? !axis.includes('Y') : this.gizmo.mode === 'rotate' ? axis === 'Y' : axis !== 'Y'
      return this.bend(mirrored(new THREE.Matrix4().multiplyMatrices(this.handle.matrix, this.bending.start.clone().invert())), isFlat && this.editor.snap.followsGround)
    }
    if (this.gizmo.mode === 'scale') this.grow()
    // Goes to the surface with the next frame.
    if (!this.isSticking) this.follow()
  }

  /** The controls go by how far from the middle the pointer took hold, so close to it sizes explode. This goes by how far it moved. */
  private grow() {
    const { handle, moving } = this
    const gizmo = this.gizmo as TransformControls & { pointStart: THREE.Vector3; pointEnd: THREE.Vector3 }
    const { isOn, scale: step } = this.editor.snap
    const { camera, renderer } = this.scene
    const axis = gizmo.axis ?? ''
    if (!moving) return
    const sized = (by: number) => Math.max(isOn ? step : 0.01, isOn ? Math.round(by / step) * step : by)
    if (axis === 'XYZ') {
      const { clientWidth, clientHeight } = renderer.domElement
      const pixels = ((this.pointer.x - moving.from.x) * clientWidth + (this.pointer.y - moving.from.y) * clientHeight) / 2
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

  /** What is held goes where the handle is. */
  private follow() {
    const { moving } = this
    if (!moving) return
    this.handle.updateMatrix()
    // What the handle did, in the map's own space.
    const step = mirrored(new THREE.Matrix4().multiplyMatrices(this.handle.matrix, moving.start.clone().invert()))
    const { snap, gizmo } = this.editor
    moving.now = moving.matrices.map((matrix, i) => {
      const next = gizmo.value === 'scale' ? this.scaled(moving.objects[i], moving.start) : new THREE.Matrix4().multiplyMatrices(step, matrix)
      // Dragged along the ground, things keep standing on it.
      if (gizmo.value === 'move' && snap.followsGround && !moving.sticksAt && !this.gizmo.axis?.includes('Y')) {
        const { elements } = next
        elements[13] = this.document!.heightAt(elements[12], elements[14]) + moving.heights[i]
      }
      return next
    })
    this.boxes.set(this.boxLines(moving.objects, moving.now))
    this.showHeld()
  }

  /** Each object grows along its own sides, so none gets skewed. Several also move apart. */
  private scaled(object: MapObject, start: THREE.Matrix4) {
    return matrixOf({ ...object, ...this.grown(object, start, this.moving!.objects.length === 1) })
  }

  private grown(object: MapObject, start: THREE.Matrix4, isOne: boolean) {
    const { scale } = this.handle
    const origin = new THREE.Vector3().setFromMatrixPosition(start)
    const even = Math.cbrt(Math.abs(scale.x * scale.y * scale.z)) || 1
    const by = isOne ? [scale.x, scale.y, scale.z] : [even, even, even]
    const from = [origin.x, origin.y, -origin.z]
    const position = object.position.map((v, i) => from[i] + (v - from[i]) * by[i]) as Vec3
    const size = this.editor.prefabs.shown(object).scale
    return { position: isOne ? object.position : position, scale: size.map((v, i) => Number((v * by[i]).toFixed(5))) as Vec3, isScaled: true }
  }

  private showHeld() {
    this.moving?.held.forEach(({ object }, i) => {
      object.matrix.copy(this.moving!.now[i])
      object.matrixWorldNeedsUpdate = true
    })
  }

  private endMove() {
    if (this.bending) return this.endBend({ translate: 'Move', rotate: 'Turn', scale: 'Scale' }[this.gizmo.mode])
    const { moving, document } = this
    if (!moving) return
    if (this.isSticking && !moving.isEnding) {
      // The last bit of the way, or a click too short to have shown anything yet.
      moving.isEnding = true
      moving.sticksAt = this.pointer.clone()
      return
    }
    this.moving = null
    const names = { move: 'Move', turn: 'Turn', scale: 'Scale' }
    const { value: mode } = this.editor.gizmo
    const changed = moving.now === moving.matrices ? [] : moving.objects.map((object, i) => {
      if (mode === 'scale') return { ...object, ...this.grown(object, moving.start, moving.objects.length === 1) }
      const { position, rotation } = placeOfMatrix(moving.now[i])
      // Only what was meant to change, so nothing drifts from being worked out again and again.
      return { ...object, position, rotation: mode === 'turn' ? rotation : object.rotation }
    })
    if (changed.length) document!.edit(names[mode], () => document!.change('objects', changed))
    void this.objects!.lift([]).then(() => moving.held.forEach((x) => x.release()))
    this.showSelection()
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
    if (item?.kind !== 'cargo' && item?.kind !== 'bradley') return null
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
    return this.editor.logic.tab === 'cargo' ? ('cargo' as const) : ('bradley' as const)
  }

  /** The line through the points clicked so far. */
  private lineOf(points: Vec3[]): Vec3[] {
    const { route, logic } = this.editor
    if (points.length < 2) return points
    if (logic.isDrawing && logic.tab === 'zones') return [...points, points[0]]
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
      } else {
        const count = [...document.logic.values()].filter((x) => x.kind === 'bradley').length
        document.edit('Draw patrol', () => document.change('logic', [{ key, kind: 'bradley', name: `Bradley ${count + 1}`, nodes, isLoop: true, respawnMinutes: 0 } satisfies BradleyPath]))
      }
      logic.key = key
    }
    this.cancelDrawing()
  }

  private cancelDrawing() {
    this.editor.route.isDrawing = this.editor.logic.isDrawing = false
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
    return this.nearestLine([...this.document!.logic.values()].filter((x) => x.kind === this.editor.logic.tab) as BradleyPath[])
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
        if (item.kind !== 'cargo' && item.kind !== 'bradley') continue
        const isChosen = item.key === editor.logic.key
        lines.push({ points: item.nodes.map(lifted), isClosed: item.kind === 'cargo' || item.isLoop, color: isChosen ? PICKED : item.kind === 'cargo' ? '#7fd0ee' : '#e8c93f', width: isChosen ? 4 : 2.5, opacity: isChosen ? 1 : 0.75 })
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
    const ramp = this.rampStart
    const state = this.bending ? `g${this.bends}` : isDrawing ? `d${this.points.length}|${spot}` : ramp ? `r${spot}` : ''
    if (state === this.sketched) return
    const wasDrawing = this.sketched !== ''
    this.sketched = state
    if (!state) {
      this.sketch.clear()
      if (wasDrawing) this.isRoutesDirty = true
      return
    }
    if (ramp) return this.sketch.set(spot ? [{ points: [[ramp[0], this.document!.heightAt(...ramp) + 0.5, ramp[1]], lifted(spot)], color: PICKED, width: 3 }] : [])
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
      if (this.isShowingWires) this.boxes.clear()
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
    this.boxes.set(object ? this.boxLines([object], null) : [])
  }

  private isShowingWires = false

  private async socket(object: MapObject, side: 'inputs' | 'outputs', index: number): Promise<Vec3> {
    const path = this.editor.prefabs.pathOf(object.prefab)
    const facts = path ? await this.editor.factsOf(path) : null
    return this.editor.socketPosition(object, facts?.[side]?.[index]?.position ?? [0, 0.5, 0])
  }

  dispose() {
    document.removeEventListener('pointerlockchange', this.onLock)
    window.removeEventListener('keydown', this.onCtrl)
    window.removeEventListener('keyup', this.onCtrl)
    this.doors?.dispose()
    this.navigation.dispose()
    this.isDisposed = true
    this.scope.stop()
    this.stopListening()
    this.ghost?.release()
    this.moving?.held.forEach((x) => x.release())
    this.objects?.dispose()
    this.shapes?.dispose()
    this.gizmo.detach()
    this.gizmo.dispose()
    for (const lines of [this.boxes, this.routes, this.sketch, this.wires]) lines.clear()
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
/** Whether an object can have its name on the map: monuments and the markers map makers place. */
const isLabelled = (object: MapObject | null) => !!object && !/^(Decor|River \d+|Road \d+|Powerline \d+|Rail \d+|Dungeon|DungeonBase)$/.test(object.category)
