import { watchEffect } from 'vue'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { BIOMES, GROUNDS, TOPOLOGIES } from '../model/layers'
import type { Brush, Limits } from '../terrain/brush'
import { type Area, carryObjects, heightBefore } from '../terrain/carry'
import { moveCoast } from '../terrain/coast'
import { limitsOfLook, LOOKS, lookDab } from '../terrain/looks'
import { noiseTile } from '../terrain/noise-tile'
import { type Paint, paintDab, softenDab } from '../terrain/paint'
import { applyPatch, copyLand, dress, fillLake, type LandPatch, rampPatch, type StampPlace, stampPatch } from '../terrain/patch'
import { type SculptMode, SculptStroke } from '../terrain/sculpt'
import { STAMP } from '../terrain/landforms'
import { BrushGauge } from './brush-gauge'
import type { GroundLayer } from './ground-layer'
import type { GroundOverlay } from './overlay'

/** What the ring looks like by what the brush does. */
const COLORS: Record<SculptMode | 'ramp' | 'stamp', string> = {
  raise: '#8ff06a', lower: '#ff7d5e', smooth: '#66c2ff', sharpen: '#ffb14a', flatten: '#ffe066', height: '#ffe066', noise: '#d7a6ff', terrace: '#ffc46b', shore: '#ffe9a8', erode: '#c9a27c', rain: '#7fb6ff', ramp: '#ffe066', stamp: '#8ff06a',
}
const NAMES: Record<SculptMode | 'ramp', string> = {
  raise: 'Raise land', lower: 'Lower land', smooth: 'Smooth land', sharpen: 'Sharpen land', flatten: 'Flatten land', height: 'Set height', noise: 'Roughen land', terrace: 'Terraces', shore: 'Shore', erode: 'Let land slide', rain: 'Rain', ramp: 'Ramp',
}
const LAYERS = { splat: 'Paint ground', biome: 'Paint biome', topology: 'Paint topology', alpha: 'Paint holes', water: 'Paint water', look: 'Paint place' }
/** What Ctrl turns a brush into. */
const OPPOSITE: Partial<Record<string, SculptMode>> = { raise: 'lower', lower: 'raise', smooth: 'sharpen', sharpen: 'smooth' }
const ERASE = '#ff6b5e'
/** A quick click does as much as holding the button this long (s), however fast the screen is. */
const LEAST = 0.06
/** Moving on by the brush's radius does as much as staying this long (s). */
const PASSING = 0.06
/** Pixels the pointer may move and still count as a click. */
const CLICK = 4
const MOST_SIZE = 400
const MOST_STAMP = 700

interface Point {
  x: number
  z: number
  /** 0 to 1: how hard a pen is pressed. */
  pressure: number
}

type Work = { kind: 'sculpt'; stroke: SculptStroke } | { kind: 'paint' } | { kind: 'ramp' | 'stamp' | 'copy'; from: Vec3; isDrag: boolean; startX: number; startY: number; lastY: number; steep: number }

export interface BrushHost {
  document: () => MapDocument | null
  ground: () => GroundLayer | null
  /** The place on the ground under a point of the page. */
  pick: (x: number, y: number) => Vec3 | null
  /** Whether the pointer is over the map, and nothing else has it. */
  isFree: () => boolean
}

const heightFor = (radius: number, steep: number) => Math.round(Math.min(500, Math.max(1, radius * steep)) * 10) / 10

/** Shaping and painting the land with the pointer. */
export class BrushTool {
  readonly gauge: BrushGauge
  private work: Work | null = null
  private readonly path: Point[] = []
  /** Where the brush is, and where the pointer is. A steady brush trails behind. */
  private at: Point = { x: 0, z: 0, pressure: 1 }
  private seconds = 0
  private lastDone = ''
  private area: Area | null = null
  private isShift = false
  private isCtrl = false
  private pointer = { x: 0, y: 0 }
  /** Changing the size and strength by moving the mouse, with S held. */
  private sizing: { x: number; y: number; radius: number; amount: number; at: Vec3 | null } | null = null
  /** Says something for a moment. */
  private note = { text: '', until: 0 }
  private shown = ''
  private shownAt = 0
  private cost = 0
  private readonly canvas: HTMLCanvasElement

  constructor(
    scene: MapScene,
    container: HTMLElement,
    private readonly editor: Editor,
    private readonly overlay: GroundOverlay,
    private readonly host: BrushHost
  ) {
    this.gauge = new BrushGauge(container)
    scene.root.add(this.gauge.group)
    this.canvas = scene.renderer.domElement
    this.canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKey)
    window.addEventListener('blur', this.onBlur)
    // Made before the first stroke needs it.
    setTimeout(noiseTile, 1500)
    watchEffect(() => {
      const { limits } = this
      this.overlay.showLimits(this.isBrush && limits.isOn && editor.limits.isShown ? limits : null)
    })
  }

  get isWorking() {
    return !!this.work
  }

  /** Heights are read from the map and not from the picture as long as something is only shown. */
  get isStamping() {
    const { tool, sculpt } = this.editor
    return tool.value === 'sculpt' && (sculpt.mode === 'stamp' || sculpt.mode === 'ramp')
  }

  private get isBrush() {
    const { tool, place } = this.editor
    return tool.value === 'sculpt' || tool.value === 'paint' || (tool.value === 'place' && place.isScatter)
  }

  /** Where the brush may work. A kind of place can bring its own heights and slopes. */
  private get limits(): Limits {
    const { tool, paint, limits } = this.editor
    const look = tool.value === 'paint' && paint.layer === 'look' && paint.looksFit && LOOKS.find((x) => x.id === paint.look)
    return look ? limitsOfLook(look) : { ...limits }
  }

  /** What the brush does right now, with the keys that are held. */
  private get mode(): SculptMode | 'ramp' | 'stamp' {
    const { mode } = this.editor.sculpt
    if (mode === 'ramp' || mode === 'stamp') return mode
    if (this.isShift) return 'smooth'
    return (this.isCtrl && OPPOSITE[mode]) || mode
  }

  private get isErasing() {
    return this.editor.paint.isErasing !== this.isCtrl
  }

  private get color() {
    const { tool, paint } = this.editor
    if (tool.value === 'sculpt') return COLORS[this.mode]
    // Scattering takes things away with Ctrl.
    if (tool.value !== 'paint') return this.isCtrl ? '#ff6a5a' : '#ffffff'
    if (this.isShift && (paint.layer === 'splat' || paint.layer === 'biome')) return COLORS.smooth
    if (paint.layer === 'look') return LOOKS.find((x) => x.id === paint.look)?.color ?? '#ffffff'
    if (this.isErasing) return ERASE
    if (paint.layer === 'splat') return GROUNDS[paint.splat]?.color ?? '#ffffff'
    if (paint.layer === 'biome') return BIOMES[paint.biome]?.color ?? '#ffffff'
    if (paint.layer === 'topology') return TOPOLOGIES.find((x) => 1 << x.index === paint.topology)?.color ?? '#ffd54a'
    return paint.layer === 'water' ? '#4aa8e8' : '#ffffff'
  }

  // ---------- The mouse ----------

  /** Gives whether the press was for a brush. */
  down(event: PointerEvent, spot: Vec3 | null) {
    const { editor } = this
    const document = this.host.document()
    const ground = this.host.ground()
    const tool = editor.tool.value
    if (!document || !ground || !spot || (tool !== 'sculpt' && tool !== 'paint') || this.sizing) return false
    this.keys(event)
    this.area = null
    this.path.length = 0
    this.seconds = 0
    this.lastDone = ''
    this.at = { x: spot[0], z: spot[2], pressure: this.pressureOf(event) }
    const { mode } = this
    if (tool === 'sculpt' && (mode === 'stamp' || mode === 'ramp')) {
      const kind = mode === 'stamp' && editor.stamp.isCopying ? 'copy' : mode
      this.work = { kind, from: spot, isDrag: false, startX: event.clientX, startY: event.clientY, lastY: event.clientY, steep: editor.stamp.height / editor.stamp.radius }
      return true
    }
    // What is still being caught up with has to be there first.
    ground.settle()
    if (tool === 'sculpt') {
      document.begin(NAMES[mode as SculptMode])
      const { sculpt } = editor
      const settings = { brush: this.plainBrush(), limits: this.limits, target: sculpt.height, followsSlope: sculpt.followsSlope, fill: sculpt.fill, step: sculpt.step, beach: sculpt.beach }
      this.work = { kind: 'sculpt', stroke: new SculptStroke(document, ground.land, ground.changedLand, settings, mode as SculptMode, spot[0], spot[2]) }
    } else {
      document.begin(LAYERS[editor.paint.layer])
      this.work = { kind: 'paint' }
    }
    return true
  }

  /** Every place the pointer went through since the last frame, not only where it is now. */
  move(event: PointerEvent) {
    this.pointer.x = event.clientX
    this.pointer.y = event.clientY
    this.keys(event)
    const { work, sizing } = this
    if (sizing) return this.resize(event)
    if (!work) return
    if (work.kind === 'sculpt' || work.kind === 'paint') {
      const all = event.getCoalescedEvents?.() ?? []
      const events = all.length ? all : [event]
      // A fast mouse tells of more places than anyone can see.
      const step = Math.max(1, Math.ceil(events.length / 8))
      for (let i = (events.length - 1) % step; i < events.length; i += step) {
        const spot = this.host.pick(events[i].clientX, events[i].clientY)
        if (spot) this.follow(spot, this.pressureOf(events[i]))
      }
      return
    }
    if (!work.isDrag && Math.hypot(event.clientX - work.startX, event.clientY - work.startY) > CLICK) work.isDrag = true
    if (work.kind !== 'stamp' || !work.isDrag) return
    const { stamp } = this.editor
    const up = work.lastY - event.clientY
    work.lastY = event.clientY
    if (this.isCtrl || this.isShift) {
      stamp.height = Math.round(Math.max(1, stamp.height + up * Math.max(0.2, stamp.radius / 300)) * 10) / 10
      work.steep = stamp.height / stamp.radius
      return
    }
    const spot = this.host.pick(event.clientX, event.clientY)
    if (!spot) return
    const dx = spot[0] - work.from[0]
    const dz = spot[2] - work.from[2]
    stamp.radius = Math.round(Math.min(MOST_STAMP, Math.max(4, Math.hypot(dx, dz))))
    // Else a small mountain would be a needle.
    stamp.height = heightFor(stamp.radius, work.steep)
    stamp.turn = Math.round((Math.atan2(dz, dx) * 180) / Math.PI + 360) % 360
  }

  /** A steady brush is pulled along on a string, so a shaking hand still draws a smooth line. */
  private follow([x, , z]: Vec3, pressure: number) {
    const { brush } = this.editor
    const last = this.path.at(-1) ?? this.at
    const slack = brush.steadiness * brush.radius
    let [dx, dz] = [x - last.x, z - last.z]
    if (slack) {
      const far = Math.hypot(dx, dz)
      if (far <= slack) return
      dx *= 1 - slack / far
      dz *= 1 - slack / far
    }
    this.path.push({ x: last.x + dx, z: last.z + dz, pressure })
  }

  /** Gives whether a brush had the press. */
  up(event: PointerEvent) {
    const { work } = this
    const document = this.host.document()
    if (!work || !document) return false
    this.keys(event)
    if (work.kind === 'sculpt' || work.kind === 'paint') {
      if (document.isOpen) {
        this.run(0)
        if (this.seconds < LEAST) this.run(LEAST - this.seconds)
        this.finish(document)
      }
    } else if (event.type !== 'pointercancel') this.put(work, document, this.host.pick(event.clientX, event.clientY))
    this.work = null
    return true
  }

  /** Takes back what is being done. Gives whether there was anything. */
  cancel() {
    const { work } = this
    if (!work) {
      if (this.editor.tool.value !== 'sculpt' || !this.editor.stamp.isCopying) return false
      this.editor.stamp.isCopying = false
      return true
    }
    this.work = null
    this.path.length = 0
    this.host.ground()?.preview(null)
    this.shown = ''
    const document = this.host.document()
    if (work.kind === 'sculpt' || work.kind === 'paint') document?.cancel()
    return true
  }

  private finish(document: MapDocument) {
    if (this.work?.kind === 'sculpt') this.bringAlong(document)
    document.commit()
  }

  private pressureOf(event: PointerEvent) {
    if (event.pointerType !== 'pen') return 1
    this.editor.brush.hasPen = true
    return event.pressure || 0.01
  }

  private keys(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
    this.isShift = event.shiftKey
    this.isCtrl = event.ctrlKey || event.metaKey
  }

  private plainBrush(): Brush {
    const { radius, strength, hardness, isSquare, falloff, roughness } = this.editor.brush
    return { radius, strength, hardness, isSquare, falloff, roughness }
  }

  // ---------- Every frame ----------

  /** `spot` is what is under the pointer, or null when it isn't over the map. */
  update(spot: Vec3 | null, seconds: number, onScreen: (at: Vec3) => { x: number; y: number } | null) {
    const { editor, work } = this
    const document = this.host.document()
    const ground = this.host.ground()
    if (!document || !ground) return
    if (work && (work.kind === 'sculpt' || work.kind === 'paint')) {
      // Undone or left for another tool in the middle of it.
      if (!document.isOpen) this.work = null
      else if (editor.tool.value !== work.kind) {
        this.finish(document)
        this.work = null
      } else this.run(seconds)
    }
    this.showPatch(document, ground, spot)
    this.show(document, spot, onScreen)
  }

  /** The path since the last frame, in steps short enough to leave no gaps. What comes out only depends on the path and the time. */
  private run(seconds: number) {
    const { path, at, work, editor } = this
    const document = this.host.document()!
    const { land } = this.host.ground()!
    const { pressure: uses } = editor.brush
    const brush = this.plainBrush()
    const { limits } = this
    let length = 0
    let last = at
    for (const point of path) {
      length += Math.hypot(point.x - last.x, point.z - last.z)
      last = point
    }
    if (!seconds && !length) return
    this.seconds += seconds
    // Even the fastest stroke does something all along its way.
    const time = Math.max(seconds, (length / brush.radius) * PASSING)
    const count = Math.max(1, Math.ceil(length / Math.max(0.5, brush.radius * (0.22 - brush.hardness * 0.12))))
    let from = at
    let i = 0
    let passed = 0
    for (let n = 1; n <= count; n++) {
      const goal = (length * n) / count
      let x = last.x
      let z = last.z
      let pressure = last.pressure
      while (i < path.length) {
        const far = Math.hypot(path[i].x - from.x, path[i].z - from.z)
        if (passed + far >= goal && far > 0) {
          const t = (goal - passed) / far
          x = from.x + (path[i].x - from.x) * t
          z = from.z + (path[i].z - from.z) * t
          pressure = from.pressure + (path[i].pressure - from.pressure) * t
          break
        }
        passed += far
        from = path[i++]
      }
      const strength = brush.strength * (uses === 'strength' ? pressure : 1)
      const radius = uses === 'size' ? Math.max(1, brush.radius * pressure) : brush.radius
      if (work?.kind === 'sculpt') {
        work.stroke.mode = this.mode as SculptMode
        work.stroke.dab(x, z, time / count, strength, radius)
        this.reach(x, z, radius)
      } else this.paint(document, land, { ...brush, radius }, limits, x, z, time / count, strength, length > 0)
    }
    this.at = last
    path.length = 0
  }

  private paint(document: MapDocument, land: GroundLayer['land'], brush: Brush, limits: Limits, x: number, z: number, seconds: number, strength: number, isMoving: boolean) {
    const { layer, splat, biome, topology, waterLevel, look, looksGround, looksBiome, looksTopology, waterFits } = this.editor.paint
    if (layer === 'look') {
      const picked = LOOKS.find((item) => item.id === look)
      if (picked) lookDab(document, land, picked, { ground: looksGround, biome: looksBiome, topology: looksTopology }, brush, limits, x, z, seconds, strength)
      return
    }
    if (this.isShift && (layer === 'splat' || layer === 'biome')) return softenDab(document, land, layer, brush, limits, x, z, seconds, strength)
    const paint: Paint = { layer, value: layer === 'splat' ? splat : layer === 'biome' ? biome : topology, isErasing: this.isErasing, level: waterLevel, fits: waterFits }
    // What is there or not doesn't get more by staying.
    const done = layer === 'splat' || layer === 'biome' ? '' : `${paint.isErasing}|${brush.radius}`
    if (done && !isMoving && done === this.lastDone) return
    this.lastDone = done
    paintDab(document, land, paint, brush, limits, x, z, seconds, strength)
  }

  private reach(x: number, z: number, radius: number) {
    const { area } = this
    if (!area) this.area = { x0: x - radius, z0: z - radius, x1: x + radius, z1: z + radius }
    else {
      area.x0 = Math.min(area.x0, x - radius)
      area.z0 = Math.min(area.z0, z - radius)
      area.x1 = Math.max(area.x1, x + radius)
      area.z1 = Math.max(area.z1, z + radius)
    }
  }

  // ---------- Stamps and ramps ----------

  private placeOf(x: number, z: number): StampPlace {
    const { stamp } = this.editor
    return { x, z, radius: stamp.radius, height: stamp.height * (stamp.isFlipped ? -1 : 1), turn: stamp.turn, mode: stamp.mode, fade: stamp.fade, base: stamp.standsOnSea ? stamp.base : null }
  }

  /** Shows what a click would do, right in the land. */
  private showPatch(document: MapDocument, ground: GroundLayer, spot: Vec3 | null) {
    const { work, editor } = this
    const shape = editor.stamp.shape
    let patch: (() => LandPatch | null) | null = null
    let key = ''
    if (this.isStamping && !editor.stamp.isCopying && (spot || work)) {
      if (editor.sculpt.mode === 'ramp') {
        if (work?.kind === 'ramp' && work.isDrag && spot) {
          const { from } = work
          const brush = this.plainBrush()
          key = `ramp|${from}|${spot[0].toFixed(1)}|${spot[2].toFixed(1)}|${Object.values(brush)}`
          patch = () => rampPatch(document, brush, [from[0], from[2]], [spot[0], spot[2]])
        }
      } else if (shape) {
        const at = work?.kind === 'stamp' ? work.from : spot
        const place = at && this.placeOf(at[0], at[2])
        if (place) {
          key = `${shape.id}|${editor.stamp.version}|${place.x.toFixed(1)}|${place.z.toFixed(1)}|${Object.values(place).slice(2)}`
          patch = () => stampPatch(document, shape, place)
        }
      }
    }
    if (key === this.shown) return
    // Large ones take a while, and the frames in between are for looking around.
    const now = performance.now()
    if (patch && now - this.shownAt < this.cost * 1.5) return
    this.shown = key
    ground.preview(patch ? patch() : null)
    ground.update()
    this.shownAt = performance.now()
    this.cost = this.shownAt - now
  }

  private put(work: Extract<Work, { from: Vec3 }>, document: MapDocument, spot: Vec3 | null) {
    const { editor } = this
    const ground = this.host.ground()!
    const { stamp } = editor
    this.shown = ''
    if (work.kind === 'copy') {
      const radius = work.isDrag && spot ? Math.min(MOST_STAMP, Math.max(4, Math.hypot(spot[0] - work.from[0], spot[2] - work.from[2]))) : stamp.radius
      stamp.isCopying = false
      const copy = copyLand(document, work.from[0], work.from[2], radius, STAMP, 'Copied land')
      return void stamp.add(copy.stamp, { radius: Math.round(radius), height: copy.height, mode: 'replace', fade: 0.35, paints: true })
    }
    ground.settle()
    if (work.kind === 'ramp') {
      const patch = spot && rampPatch(document, this.plainBrush(), [work.from[0], work.from[2]], [spot[0], spot[2]])
      if (!patch) return
      document.begin(NAMES.ramp)
      this.apply(document, ground, patch)
      return this.commit(document)
    }
    const shape = stamp.shape
    if (!shape) return
    const place = this.placeOf(work.from[0], work.from[2])
    const patch = stampPatch(document, shape, place)
    if (!patch) return
    document.begin(`Stamp ${shape.name.toLowerCase()}`)
    // The rim is what the water goes by, so it is looked at before it changes.
    this.apply(document, ground, patch)
    if (shape.id === 'lake' && stamp.isFilled && place.height > 0) fillLake(document, place)
    if (stamp.paints) dress(document, shape, place)
    this.commit(document)
    if (stamp.varies) stamp.again()
  }

  private apply(document: MapDocument, ground: GroundLayer, patch: LandPatch) {
    applyPatch(document, ground.land, patch, ground.changedLand)
    const { size } = document
    const cell = size / (document.grids.height.res - 1)
    const { x0, z0, x1, z1 } = patch.rect
    this.area = { x0: x0 * cell - size / 2, z0: z0 * cell - size / 2, x1: x1 * cell - size / 2, z1: z1 * cell - size / 2 }
  }

  /** What goes with the land that was shaped. */
  private bringAlong(document: MapDocument) {
    const { movesObjects, movesCoast } = this.editor.sculpt
    if (!this.area) return
    if (movesObjects) carryObjects(document, this.area)
    if (movesCoast) moveCoast(document, this.area)
  }

  private commit(document: MapDocument) {
    this.bringAlong(document)
    document.commit()
  }

  // ---------- Size and strength without the panel ----------

  private get isStamp() {
    const { tool, sculpt } = this.editor
    return tool.value === 'sculpt' && sculpt.mode === 'stamp'
  }

  private setSize(radius: number) {
    const { brush, stamp } = this.editor
    const exact = radius < 10 ? Math.round(radius * 2) / 2 : Math.round(radius)
    if (this.isStamp) {
      const steep = stamp.height / stamp.radius
      stamp.radius = Math.min(MOST_STAMP, Math.max(4, exact))
      stamp.height = heightFor(stamp.radius, steep)
    } else brush.radius = Math.min(MOST_SIZE, Math.max(1, exact))
  }

  private setAmount(amount: number) {
    const { brush, stamp } = this.editor
    if (this.isStamp) stamp.height = Math.min(500, Math.max(1, Math.round(amount)))
    else brush.strength = Math.min(1, Math.max(0.01, Math.round(amount * 100) / 100))
  }

  private get settings() {
    const { brush, stamp } = this.editor
    return this.isStamp ? `${stamp.radius} m, ${stamp.height} m high` : `${brush.radius} m, ${Math.round(brush.strength * 100)}%`
  }

  private readonly onWheel = (event: WheelEvent) => {
    if (!this.isBrush || (!this.work && !this.host.isFree()) || (!event.shiftKey && !event.ctrlKey && !event.metaKey && !(event.altKey && this.isStamp))) return
    // Else the browser zooms the page, and the map zooms too.
    event.preventDefault()
    event.stopImmediatePropagation()
    // With Shift some browsers scroll sideways.
    const by = -Math.sign(event.deltaY || event.deltaX)
    const { brush, stamp } = this.editor
    if (event.altKey) stamp.turn = (stamp.turn + by * 5 + 360) % 360
    else if (event.shiftKey) {
      const { radius } = this.isStamp ? stamp : brush
      this.setSize(radius + by * Math.max(0.5, radius * 0.1))
    } else if (this.isStamp) this.setAmount(stamp.height + by * Math.max(1, stamp.height * 0.08))
    else this.setAmount(brush.strength + by * 0.05)
    this.note = { text: this.isStamp ? `${this.settings}, ${stamp.turn}°` : this.settings, until: performance.now() + 900 }
  }

  private resize(event: PointerEvent) {
    const { sizing } = this
    if (!sizing) return
    this.setSize(sizing.radius * Math.exp((event.clientX - sizing.x) / 170))
    const up = sizing.y - event.clientY
    this.setAmount(this.isStamp ? sizing.amount * Math.exp(up / 170) : sizing.amount + up / 300)
  }

  private readonly onKey = (event: KeyboardEvent) => {
    this.keys(event)
    if (event.code !== 'KeyS') return
    if (event.type === 'keyup') return void (this.sizing = null)
    const { target } = event
    const isTyping = target instanceof HTMLElement && (target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !/^(range|checkbox)$/.test((target as HTMLInputElement).type)))
    if (this.sizing || isTyping || event.repeat || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !this.isBrush || this.work || !this.host.isFree()) return
    const { brush, stamp } = this.editor
    this.sizing = { ...this.pointer, radius: this.isStamp ? stamp.radius : brush.radius, amount: this.isStamp ? stamp.height : brush.strength, at: this.host.pick(this.pointer.x, this.pointer.y) }
  }

  private readonly onBlur = () => {
    this.isShift = this.isCtrl = false
    this.sizing = null
  }

  // ---------- What it looks like ----------

  private show(document: MapDocument, spot: Vec3 | null, onScreen: (at: Vec3) => { x: number; y: number } | null) {
    const { editor, work, gauge, sizing, color } = this
    if (!this.isBrush || (!spot && !work && !sizing)) {
      this.overlay.brush(null)
      return gauge.hide()
    }
    const { brush, sculpt, stamp } = editor
    const isSculpt = editor.tool.value === 'sculpt'
    let radius = this.isStamp ? stamp.radius : brush.radius
    let at: Vec3 | null = spot
    if (sizing?.at) at = sizing.at
    else if (work && 'from' in work) {
      at = work.kind === 'ramp' && spot ? spot : work.from
      if (work.kind === 'copy' && work.isDrag && spot) radius = Math.max(4, Math.hypot(spot[0] - work.from[0], spot[2] - work.from[2]))
    } else if (work && brush.steadiness) at = [this.at.x, document.heightAt(this.at.x, this.at.z), this.at.z]
    if (!at) {
      this.overlay.brush(null)
      return gauge.hide()
    }
    const { shape } = stamp
    this.overlay.brush([at[0], at[2]], { radius, hardness: this.isStamp ? 1 - stamp.fade : brush.hardness, isSquare: this.isStamp ? !!shape?.isSquare : brush.isSquare }, stamp.isCopying && this.isStamp ? '#ffd54a' : color, this.isStamp ? stamp.turn : 0, !!work)

    let text = ''
    let from = at[1]
    let to = at[1]
    let level: number | null = null
    if (isSculpt) {
      const { mode } = this
      if (work?.kind === 'sculpt') {
        from = heightBefore(document, at[0], at[2])
        to = document.heightAt(at[0], at[2])
        const by = to - from
        text = mode === 'height' ? `${to.toFixed(1)} m high` : `${by < 0 ? '−' : '+'}${Math.abs(by).toFixed(1)} m`
        if (mode === 'height' || mode === 'flatten') level = work.stroke.targetAt(at[0], at[2])
      } else if (mode === 'height') {
        level = to = sculpt.height
        text = `${sculpt.height} m`
      } else if (mode === 'ramp' && work?.kind === 'ramp' && work.isDrag && spot) {
        const start = document.heightAt(work.from[0], work.from[2])
        const end = document.heightAt(spot[0], spot[2])
        const length = Math.hypot(spot[0] - work.from[0], spot[2] - work.from[2])
        text = `${Math.round(length)} m long, ${Math.round((Math.atan2(Math.abs(end - start), length) * 180) / Math.PI)}° steep`
      } else if (mode === 'stamp' && work) text = work.kind === 'copy' ? `${Math.round(radius)} m` : `${this.settings}, ${stamp.turn}°`
      else if (mode === 'stamp' && !shape && !stamp.isCopying) text = 'Making it'
    }
    if (sizing) text = this.settings
    else if (!text && performance.now() < this.note.until) text = this.note.text
    const place = sizing ? onScreen(at) : null
    const box = this.canvas.getBoundingClientRect()
    gauge.say(text, place ? place.x : this.pointer.x - box.left, place ? place.y : this.pointer.y - box.top)
    gauge.showShaft(at[0], at[2], from, to, color)
    if (level === null || sizing) gauge.showLevel()
    else gauge.showLevel(at[0], at[2], level, radius, color)
  }

  dispose() {
    this.canvas.removeEventListener('wheel', this.onWheel, true)
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKey)
    window.removeEventListener('blur', this.onBlur)
    this.gauge.dispose()
  }
}
