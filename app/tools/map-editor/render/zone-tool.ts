import * as THREE from 'three'
import './zone-tool.css'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { areaOf, isIn, LEAST, type MapZone, middleOfOutline, movedTo, newZone, outlineOf, reshaped, turned, zonesIn } from '../model/zones'
import { Dots, type Line, Lines } from './lines'

/** Pixels around a handle that count as on it. */
const GRAB = 12
/** Handles closer together than this on screen leave the later one out. */
const APART = 20
const PICKED = '#ffd54a'
/** The most points a line over the ground has. */
const MOST_POINTS = 360

/** What the tool needs of the view it is part of. */
interface Stage {
  root: THREE.Object3D
  camera: THREE.Camera
  container: HTMLElement
  editor: Editor
  document: () => MapDocument | null
  onScreen: (at: Vec3) => { x: number; y: number } | null
  /** Where the pointer is, in CSS pixels. */
  pointer: () => { x: number; y: number }
  /** Aimed from the camera through the pointer. */
  aim: () => THREE.Raycaster
}

interface Handle {
  /** Its place in the list of all handles of the zone. */
  id: number
  at: Vec3
  name: string
  cursor: string
  /** The zone once the pointer is here. */
  drag: (zone: MapZone, spot: Vec3) => MapZone
  text: (zone: MapZone) => string
  isUpright?: boolean
}

type Grip = Omit<Handle, 'id'>

interface Shown {
  zone: MapZone
  group: THREE.Group
  mesh: THREE.Mesh
  label: THREE.Sprite
}

const meters = (x: number) => `${Math.round(x * 10) / 10} m`

/** Draws the zones of a map, and lets the mouse make and change them. */
export class ZoneTool {
  private readonly group = new THREE.Group()
  private readonly lines = new Lines()
  /** Apart from the others, as it's made anew with every frame while it's dragged. */
  private readonly liveLines = new Lines()
  private liveKey: number | null = null
  private readonly dots = new Dots()
  private readonly readout = document.createElement('div')
  private readonly shown = new Map<number, Shown>()
  private readonly walls = [0.55, 1].map((opacity) => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }))
  private readonly labels = new Map<string, ReturnType<typeof labelOf>>()
  private handles: Handle[] = []
  private hovered: Handle | null = null
  private drag: { handle: Handle; zone: MapZone; now: MapZone; offset: Vec3; isMoving: boolean } | null = null
  /** The corner or middle of a zone that is being drawn, and what there is of it so far. */
  private drawing: { from: Vec3; zone: MapZone | null } | null = null
  private last = ''
  isDirty = true

  constructor(private readonly stage: Stage) {
    this.group.add(this.lines.group, this.liveLines.group, this.dots.points)
    this.dots.points.renderOrder = 53
    this.dots.points.visible = false
    stage.root.add(this.group)
    this.readout.className = 'zone-readout'
    this.readout.hidden = true
    stage.container.append(this.readout)
  }

  set isVisible(value: boolean) {
    this.group.visible = value
  }

  get isActive() {
    const { tool, logic } = this.stage.editor
    return tool.value === 'logic' && logic.tab === 'zones'
  }

  /** A zone has the mouse. */
  get isBusy() {
    return !!this.drag || !!this.drawing
  }

  private get zones() {
    const document = this.stage.document()
    return document ? zonesIn(document.logic.values()) : []
  }

  private get picked() {
    const { logic } = this.stage.editor
    const item = this.isActive && logic.key !== null ? this.stage.document()?.logic.get(logic.key) : null
    return item?.kind === 'zone' ? item : null
  }

  private readonly heightAt = (x: number, z: number) => this.stage.document()!.heightAt(x, z)

  // ---------- The mouse ----------

  /** Whether the press is for a zone and not for the rest of the editor. */
  down(spot: Vec3 | null) {
    const { editor } = this.stage
    if (!this.isActive) return false
    if (editor.logic.isDrawing) {
      if (editor.zones.shape === 'outline') return false
      if (spot) this.drawing = { from: this.snapped(spot), zone: null }
      return true
    }
    const zone = this.picked
    const handle = this.handleHere()
    if (!handle || !zone) return false
    const { at, isUpright } = handle
    const start = isUpright ? this.above(at) : spot
    // The pointer is rarely right on the middle of a handle, and it shouldn't jump there.
    this.drag = { handle, zone, now: zone, offset: start ? [at[0] - start[0], at[1] - start[1], at[2] - start[2]] : [0, 0, 0], isMoving: false }
    return true
  }

  /** Whether the press was for a zone. */
  up(isDrag: boolean) {
    const { drag, drawing } = this
    const document = this.stage.document()
    this.drag = this.drawing = null
    this.isDirty = true
    if (!drag && !drawing) return false
    if (drag?.isMoving) document!.edit(`${drag.handle.name} zone`, () => document!.change('logic', [drag.now]))
    if (drawing?.zone && isDrag) this.add(drawing.zone)
    return true
  }

  /** Lets go of what is being dragged or drawn, with nothing changed. */
  cancel() {
    this.drag = this.drawing = null
    this.isDirty = true
  }

  /** The zone under the pointer: the one whose name it is, or on whose ground it is. Of several in one place the smallest, and with every click the next larger one. */
  pick(spot: Vec3 | null) {
    const { logic } = this.stage.editor
    const aim = this.stage.aim()
    const shown = [...this.shown.values()]
    const named = nearest(shown, (x) => aim.intersectObject(x.label)[0]?.distance)
    if (named) return void (logic.key = named.zone.key)
    const here = !spot ? [] : this.zones.flatMap((zone) => {
      const outline = outlineOf(zone)
      return isIn(outline, spot[0], spot[2]) ? [{ key: zone.key, area: areaOf(outline) }] : []
    }).sort((a, b) => a.area - b.area)
    if (here.length) logic.key = here[(here.findIndex((x) => x.key === logic.key) + 1) % here.length].key
    // Its walls stand in front of ground that isn't part of it. Next to the zone that is open, a click closes it.
    else logic.key = logic.key === null ? nearest(shown, (x) => aim.intersectObject(x.mesh)[0]?.distance)?.zone.key ?? null : null
  }

  /** Makes a zone of the points that were clicked. */
  finish(points: Vec3[]) {
    if (points.length < 3) return
    const [x, z] = middleOfOutline(points.map((p) => [p[0], p[2]]))
    this.add(this.make({ shape: 'outline', nodes: points, position: [x, this.heightAt(x, z), z] }))
  }

  private make(shape: Pick<MapZone, 'shape' | 'position'> & Partial<MapZone>) {
    return newZone(-1, this.zones, this.stage.editor.zones.preset, shape, this.heightAt)
  }

  private add(made: MapZone) {
    const { editor } = this.stage
    const document = this.stage.document()!
    const zone = { ...made, key: document.nextKey() }
    // The second of two teleporters leads to the first, which then leads back.
    const waiting = editor.zones.preset === 'portal' ? this.zones.filter((x) => x.name === zone.target && !x.target) : []
    document.edit('Draw zone', () => document.change('logic', [zone, ...waiting.map((x) => ({ ...x, target: zone.name }))]))
    editor.logic.isDrawing = false
    editor.logic.key = zone.key
  }

  private snapped([x, y, z]: Vec3): Vec3 {
    const { isOn, move } = this.stage.editor.snap
    return isOn ? [Math.round(x / move) * move, y, Math.round(z / move) * move] : [x, y, z]
  }

  private length(value: number) {
    const { isOn, move } = this.stage.editor.snap
    const step = isOn ? move : 0.1
    return Math.max(LEAST, Number((Math.round(value / step) * step).toFixed(3)))
  }

  private handleHere() {
    const here = this.stage.pointer()
    let best = GRAB
    let found: Handle | null = null
    for (const handle of this.handles) {
      const at = this.stage.onScreen(handle.at)
      const far = at ? Math.hypot(at.x - here.x, at.y - here.y) : Infinity
      if (far < best) {
        best = far
        found = handle
      }
    }
    return found
  }

  /** The place under the pointer straight over or under another one. */
  private above([x, y, z]: Vec3): Vec3 {
    const { ray } = this.stage.aim()
    // Upright, and as much toward the camera as that allows.
    const normal = new THREE.Vector3(ray.direction.x, 0, ray.direction.z).normalize()
    const hit = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(x, y, -z)), new THREE.Vector3())
    return [x, hit?.y ?? y, z]
  }

  // ---------- Handles ----------

  private handlesOf(zone: MapZone): Grip[] {
    const { shape, position: [x, y, z], radius, size: [width, depth], turn, top } = zone
    const { heightAt } = this
    const { snap } = this.stage.editor
    const ground = (px: number, pz: number): Vec3 => [px, heightAt(px, pz) + 0.3, pz]
    const move: Grip = {
      at: shape === 'sphere' ? [x, y, z] : ground(x, z),
      name: 'Move',
      cursor: 'move',
      drag: (from, spot) => {
        const [sx, , sz] = this.snapped(spot)
        return movedTo(from, sx, sz, heightAt)
      },
      text: ({ position }) => `${Math.round(position[0])}, ${Math.round(position[2])}`,
    }
    if (shape === 'sphere') {
      const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]]
      const lift: Grip = {
        at: [x, y + radius, z],
        name: 'Raise',
        cursor: 'ns-resize',
        isUpright: true,
        drag: (from, spot) => ({ ...from, position: [x, Math.round((spot[1] - radius) * 10) / 10, z] }),
        text: (now) => `${meters(now.position[1] - heightAt(x, z))} over the ground`,
      }
      return [move, lift, ...sides.map(([sx, sz]): Grip => ({
        at: ground(x + sx * radius, z + sz * radius),
        name: 'Resize',
        cursor: 'ew-resize',
        drag: (from, spot) => ({ ...from, radius: this.length(Math.hypot(spot[0] - x, spot[2] - z)) }),
        text: (now) => `Radius ${meters(now.radius)}`,
      }))]
    }
    const up: Grip = {
      at: [x, top, z],
      name: 'Raise',
      cursor: 'ns-resize',
      isUpright: true,
      drag: (from, spot) => ({ ...from, top: Math.max(from.bottom + LEAST, Math.round(spot[1] * 10) / 10) }),
      text: (now) => `${meters(now.top - heightAt(x, z))} over the ground`,
    }
    if (shape === 'outline') return [move, up]
    const at = (a: number, b: number) => {
      const [dx, dz] = turned(turn, a, b)
      return ground(x + dx, z + dz)
    }
    const resize = (a: number, b: number): Grip => ({
      at: at((a * width) / 2, (b * depth) / 2),
      name: 'Resize',
      cursor: a && b ? 'nesw-resize' : 'ew-resize',
      // The side or corner across from it stays where it is.
      drag: (from, spot) => {
        const [fx, fz] = turned(turn, (-a * width) / 2, (-b * depth) / 2)
        const [lx, lz] = turned(-turn, spot[0] - x - fx, spot[2] - z - fz)
        const next: [number, number] = [a ? this.length(lx * a) : width, b ? this.length(lz * b) : depth]
        const [mx, mz] = turned(turn, (a * next[0]) / 2, (b * next[1]) / 2)
        const [px, pz] = [x + fx + mx, z + fz + mz]
        return reshaped(from, { size: next, position: [px, heightAt(px, pz), pz] }, heightAt)
      },
      text: (now) => `${meters(now.size[0])} × ${meters(now.size[1])}`,
    })
    const spin: Grip = {
      at: at(0, depth / 2 + Math.max(4, depth * 0.18)),
      name: 'Turn',
      cursor: 'grab',
      drag: (from, spot) => {
        const degrees = (Math.atan2(spot[0] - x, spot[2] - z) * 180) / Math.PI
        const step = snap.isOn ? snap.turn : 1
        return reshaped(from, { turn: ((Math.round(degrees / step) * step) % 360 + 360) % 360 }, heightAt)
      },
      text: (now) => `${Math.round(now.turn)}°`,
    }
    return [move, ...[[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => resize(a, b)), up, spin, resize(1, 0), resize(0, 1), resize(-1, 0), resize(0, -1)]
  }

  // ---------- Every frame ----------

  /** `spot` is the ground under the pointer. */
  update(spot: Vec3 | null, isOver: boolean, isDrag: boolean) {
    const { editor } = this.stage
    const document = this.stage.document()
    if (!document) return
    if (this.drag && isDrag) this.pull(spot)
    else if (this.drawing && isDrag && spot) this.draw(spot)
    const live = this.drag?.isMoving ? this.drag.now : this.drawing?.zone ?? null
    if (this.isDirty || live) this.show(live)
    const zone = this.drag?.now ?? this.picked
    // The handles keep their size on screen, so which of them fit depends on where the camera is.
    this.placeHandles(zone)
    const hovered = this.drag?.handle ?? (isOver && this.isActive && !editor.logic.isDrawing ? this.handleHere() : null)
    const text = hovered && zone ? (this.drag?.isMoving ? hovered.text(zone) : hovered.name) : this.drawing?.zone ? sizeText(this.drawing.zone) : ''
    this.tell(text, hovered)
  }

  private pull(spot: Vec3 | null) {
    const { drag } = this
    if (!drag) return
    const at = drag.handle.isUpright ? this.above(drag.handle.at) : spot
    if (!at) return
    drag.now = drag.handle.drag(drag.zone, [at[0] + drag.offset[0], at[1] + drag.offset[1], at[2] + drag.offset[2]])
    drag.isMoving = true
  }

  private draw(spot: Vec3) {
    const { from } = this.drawing!
    const to = this.snapped(spot)
    const [dx, dz] = [to[0] - from[0], to[2] - from[2]]
    if (this.stage.editor.zones.shape === 'sphere') this.drawing!.zone = this.make({ shape: 'sphere', position: from, radius: this.length(Math.hypot(dx, dz)) })
    else {
      const [x, z] = [from[0] + dx / 2, from[2] + dz / 2]
      this.drawing!.zone = this.make({ shape: 'box', position: [x, this.heightAt(x, z), z], size: [this.length(Math.abs(dx)), this.length(Math.abs(dz))] })
    }
  }

  private placeHandles(zone: MapZone | null) {
    const { camera } = this.stage
    const { x, y, z } = camera.position
    const id = zone ? `${this.hovered?.id}|${x.toFixed(1)}|${y.toFixed(1)}|${z.toFixed(1)}|${camera.quaternion.x.toFixed(3)}|${camera.quaternion.y.toFixed(3)}` : ''
    if (id === this.last && !this.drag && !this.isDirty) return
    this.isDirty = false
    this.last = id
    if (!zone) this.handles = []
    // While one is dragged, all of them go along.
    else if (this.drag) this.handles = this.handlesOf(zone).map((grip, id) => ({ ...grip, id })).filter((x) => this.handles.some((old) => old.id === x.id))
    else {
      const places: { x: number; y: number }[] = []
      this.handles = this.handlesOf(zone).map((grip, id) => ({ ...grip, id })).filter(({ at }) => {
        const place = this.stage.onScreen(at)
        if (!place || places.some((x) => Math.hypot(x.x - place.x, x.y - place.y) < APART)) return false
        places.push(place)
        return true
      })
    }
    this.dots.set(this.handles.map((x) => ({ at: x.at, color: x.id === this.hovered?.id ? PICKED : '#ffffff' })))
  }

  private tell(text: string, hovered: Handle | null) {
    if (hovered?.id !== this.hovered?.id) {
      this.hovered = hovered
      this.stage.container.style.cursor = hovered?.cursor ?? ''
      this.last = ''
    }
    if (this.readout.hidden !== !text) this.readout.hidden = !text
    if (!text) return
    if (this.readout.textContent !== text) this.readout.textContent = text
    const { x, y } = this.stage.pointer()
    this.readout.style.transform = `translate(${Math.round(x + 16)}px, ${Math.round(y + 14)}px)`
  }

  // ---------- Drawing ----------

  /** `live` is a zone the way it is while it's dragged or drawn. */
  show(live: MapZone | null = null) {
    const { editor } = this.stage
    const { isActive } = this
    const isShown = isActive || editor.view.zones
    const zones = isShown ? this.zones.map((x) => (x.key === live?.key ? live : x)) : []
    if (live && !zones.includes(live)) zones.push(live)
    const keys = new Set(zones.map((x) => x.key))
    for (const [key, shown] of this.shown) if (!keys.has(key)) this.take(key, shown)
    const lines: Line[] = []
    const liveLines: Line[] = []
    // The rest only changes once, when one is taken hold of.
    const isSame = !!live && !this.isDirty && live.key === this.liveKey
    this.liveKey = live?.key ?? null
    for (const zone of zones) {
      if (isSame && zone !== live) continue
      const isPicked = zone === live || (isActive && zone.key === editor.logic.key)
      let shown = this.shown.get(zone.key)
      if (shown?.zone !== zone) {
        if (shown) this.take(zone.key, shown)
        shown = this.build(zone)
        this.shown.set(zone.key, shown)
      }
      shown.mesh.material = this.walls[isPicked ? 1 : 0]
      shown.label.visible = isActive
      const own = zone === live ? liveLines : lines
      own.push(...this.linesOf(zone, isPicked, isActive))
      const to = isActive && zone.target ? zones.find((x) => x.name === zone.target) : null
      if (to && to !== zone) own.push({ points: bow(zone.position, to.position), color: isPicked ? PICKED : zone.color, width: 2, opacity: isPicked ? 1 : 0.6 })
    }
    if (!isSame) this.lines.set(lines)
    this.liveLines.set(liveLines)
  }

  private build(zone: MapZone): Shown {
    const group = new THREE.Group()
    const mesh = new THREE.Mesh(zone.shape === 'sphere' ? ball(zone) : wall(zone), this.walls[0])
    mesh.renderOrder = 5
    // It stays the same while a zone is dragged, when all else is made anew with every frame.
    const id = `${zone.color}${zone.name}`
    const { texture, width, height } = this.labels.get(id) ?? labelOf(zone.name, zone.color)
    this.labels.set(id, { texture, width, height })
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, sizeAttenuation: false, depthTest: false, depthWrite: false, fog: false, toneMapped: false }))
    label.scale.set(width * 0.0008, height * 0.0008, 1)
    label.center.set(0.5, -0.5)
    label.renderOrder = 52
    const [x, y, z] = zone.position
    label.position.set(x, zone.shape === 'sphere' ? y + zone.radius : zone.top, z)
    group.add(mesh, label)
    this.group.add(group)
    return { zone, group, mesh, label }
  }

  private take(key: number, { group, mesh, label }: Shown) {
    this.shown.delete(key)
    group.removeFromParent()
    mesh.geometry.dispose()
    label.material.dispose()
  }

  /** Where it meets the ground, and its upper edge. */
  private linesOf(zone: MapZone, isPicked: boolean, isActive: boolean): Line[] {
    const outline = outlineOf(zone)
    const color = isPicked ? PICKED : zone.color
    const look = { color, isClosed: true, opacity: isActive ? 1 : 0.45 }
    const lines: Line[] = [{ ...look, points: this.draped(outline), width: isPicked ? 3.5 : isActive ? 2.5 : 1.5 }]
    if (isPicked && zone.shape !== 'sphere') {
      lines.push({ ...look, points: outline.map(([x, z]) => [x, zone.top, z]), width: 1.5, opacity: 0.7 })
      const [x, , z] = zone.position
      lines.push({ ...look, isClosed: false, points: [[x, this.heightAt(x, z), z], [x, zone.top, z]], width: 1.5, opacity: 0.7 })
    }
    return lines
  }

  private draped(outline: [number, number][]): Vec3[] {
    let around = 0
    outline.forEach(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length]
      around += Math.hypot(nx - x, nz - z)
    })
    const step = Math.max(3, around / MOST_POINTS)
    return outline.flatMap(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length]
      const count = Math.max(1, Math.round(Math.hypot(nx - x, nz - z) / step))
      return Array.from({ length: count }, (_, k): Vec3 => {
        const [px, pz] = [x + ((nx - x) * k) / count, z + ((nz - z) * k) / count]
        return [px, this.heightAt(px, pz) + 0.3, pz]
      })
    })
  }

  dispose() {
    for (const [key, shown] of this.shown) this.take(key, shown)
    this.labels.forEach((x) => x.texture.dispose())
    this.lines.clear()
    this.liveLines.clear()
    this.dots.dispose()
    this.walls.forEach((x) => x.dispose())
    this.readout.remove()
    this.group.removeFromParent()
  }
}

function nearest<T>(items: T[], distanceOf: (item: T) => number | undefined) {
  let best = Infinity
  let found: T | null = null
  for (const item of items) {
    const distance = distanceOf(item) ?? Infinity
    if (distance < best) (best = distance), (found = item)
  }
  return found
}

const sizeText = ({ shape, radius, size }: MapZone) => (shape === 'sphere' ? `Radius ${meters(radius)}` : `${meters(size[0])} × ${meters(size[1])}`)

/** From where players are sent to where they arrive. */
function bow(from: Vec3, to: Vec3): Vec3[] {
  const rise = Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.15
  return Array.from({ length: 33 }, (_, i): Vec3 => {
    const part = i / 32
    const [x, y, z] = from.map((v, k) => v + (to[k] - v) * part)
    return [x, y + rise * 4 * part * (1 - part), z]
  })
}

function ball({ position, radius, color }: MapZone) {
  const geometry = new THREE.SphereGeometry(radius, 48, 24).translate(...position)
  const { r, g, b } = new THREE.Color(color)
  const colors = new Float32Array(geometry.attributes.position.count * 4)
  for (let i = 0; i < colors.length; i += 4) colors.set([r, g, b, 0.2], i)
  return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4))
}

/** Walls that fade out toward the top, so what is behind them can still be seen. */
function wall(zone: MapZone) {
  const outline = outlineOf(zone)
  const { bottom, top } = zone
  const { r, g, b } = new THREE.Color(zone.color)
  const positions: number[] = []
  const colors: number[] = []
  outline.forEach(([x, z], i) => {
    const [nx, nz] = outline[(i + 1) % outline.length]
    const corners = [[x, bottom, z, 0.42], [nx, bottom, nz, 0.42], [nx, top, nz, 0.06], [x, bottom, z, 0.42], [nx, top, nz, 0.06], [x, top, z, 0.06]]
    for (const [px, py, pz, alpha] of corners) {
      positions.push(px, py, pz)
      colors.push(r, g, b, alpha)
    }
  })
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
}

function labelOf(name: string, color: string) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = '600 26px system-ui, sans-serif'
  context.font = font
  canvas.width = Math.ceil(context.measureText(name).width) + 46
  canvas.height = 42
  context.font = font
  context.fillStyle = '#1b1c18'
  context.roundRect(0, 0, canvas.width, canvas.height, 7)
  context.fill()
  context.fillStyle = color
  context.beginPath()
  context.arc(20, 21, 7, 0, 7)
  context.fill()
  context.fillStyle = '#e9e8e1'
  context.textBaseline = 'middle'
  context.fillText(name, 34, 22)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { texture, width: canvas.width, height: canvas.height }
}
