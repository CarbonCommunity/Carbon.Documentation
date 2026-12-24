import type { Editor, MixItem } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { noteUsed } from '../model/favourites'
import { kindOf } from '../model/kinds'
import type { LogicItem } from '../model/logic'
import type { Near } from '../model/near'
import type { MapObject } from '../model/objects'
import { sample, weightAt } from '../terrain/brush'

/** The map takes in what was put down this often (ms). Every time costs, however little it is. */
const EVERY = 70
const CELL = 16
/** How much of their width things keep free. The crowns of trees grow into each other, as in the game's own forests. */
const SNUG = 0.8
const SNUG_TREES = 0.35
const snugOf = (path: string) => (kindOf(path).name === 'Trees and plants' ? SNUG_TREES : SNUG)

/** Puts prefabs down under the brush, each with room around it, and takes them away again. */
export class Scatter {
  private owed = 0
  private last = 0
  private added: MapObject[] = []
  private logic: LogicItem[] = []
  /** What the brush met or put down so far, by where it is: place and room. */
  private readonly taken = new Map<string, [number, number, number][]>()
  private isErasing = false

  constructor(private readonly editor: Editor) {}

  begin(document: MapDocument, near: Near, isErasing: boolean) {
    this.isErasing = isErasing
    this.owed = this.last = 0
    document.begin(isErasing ? 'Erase' : 'Scatter')
    if (isErasing) return
    this.taken.clear()
    this.widest = 0
    this.near = near
    this.ids = this.idsOf()
    this.seen.clear()
    for (const { path } of this.mix()) noteUsed(path)
  }

  private near: Near | null = null
  private ids = new Set<number>()
  private readonly seen = new Set<string>()

  end(document: MapDocument) {
    this.give(document)
    document.commit()
  }

  private mix(): MixItem[] {
    const { place } = this.editor
    return place.mix.length ? [...place.mix] : place.path || place.custom ? [{ path: place.path, custom: place.custom, category: place.category, weight: 1 }] : []
  }

  /** Which prefabs the mix is made of. */
  private idsOf() {
    return new Set(this.mix().flatMap((x) => (x.custom ? x.custom.objects.map((o) => o.prefab) : [this.editor.idOf(x.path)])))
  }

  work(document: MapDocument, near: Near, spot: Vec3, seconds: number) {
    if (this.isErasing) return this.erase(document, near, spot)
    const { brush, limits } = this.editor
    const { density, spacing, spacesBySize, randomTurn, turn, minScale, maxScale, grounds, biomes } = this.editor.place
    // Plain values: reading the settings anew for each try would take longer than all else here.
    const { radius, hardness, isSquare, strength } = brush
    const { isOn, minHeight, maxHeight, minSlope, maxSlope } = limits
    const shape = { radius, hardness, isSquare, strength }
    const mix = this.mix()
    if (!mix.length) return
    const total = mix.reduce((sum, x) => sum + x.weight, 0)
    const half = document.size / 2
    this.owed = Math.min(400, this.owed + seconds * (4 + density * 60) * Math.max(1, (radius / 50) ** 1.5))
    while (this.owed > 1) {
      this.owed--
      const angle = Math.random() * Math.PI * 2
      const far = Math.sqrt(Math.random()) * radius * (isSquare ? Math.SQRT2 : 1)
      const [dx, dz] = [Math.cos(angle) * far, Math.sin(angle) * far]
      if (Math.random() > weightAt(shape, dx / radius, dz / radius)) continue
      const [x, z] = [spot[0] + dx, spot[2] + dz]
      if (Math.abs(x) > half || Math.abs(z) > half) continue
      const height = document.heightAt(x, z)
      if (isOn) {
        const slope = (Math.acos(document.normalAt(x, z)[1]) * 180) / Math.PI
        if (height < minHeight || height > maxHeight || slope < minSlope || slope > maxSlope) continue
      }
      if (grounds && !(grounds & (1 << sample(document, 'splat', x, z)))) continue
      if (biomes && !(biomes & (1 << sample(document, 'biome', x, z)))) continue
      let at = Math.random() * total
      const item = mix.find((one) => (at -= one.weight) < 0) ?? mix[0]
      const size = Math.round((minScale + Math.random() * Math.max(0, maxScale - minScale)) * 1000) / 1000
      const room = Math.max(0.3, spacing, spacesBySize ? this.editor.reachOf(item) * size * snugOf(item.path) : 0) / 2
      if (this.isTaken(x, z, room)) continue
      this.take(x, z, room)
      const objects = this.editor.objectsAt([x, height, z], randomTurn ? Math.random() * 360 : turn, size, true, item)
      this.added.push(...objects)
      this.logic.push(...this.editor.logicAt(objects, item))
    }
    if (performance.now() - this.last > EVERY) this.give(document)
  }

  private give(document: MapDocument) {
    this.last = performance.now()
    if (!this.added.length) return
    document.change('objects', this.added)
    if (this.logic.length) document.change('logic', this.logic)
    this.added = []
    this.logic = []
  }

  private erase(document: MapDocument, near: Near, spot: Vec3) {
    const { brush, place, untouchable } = this.editor
    const { radius, isSquare } = brush
    const { value: safe } = untouchable
    const ids = place.erasesAll ? null : this.idsOf()
    const gone = near.around(spot[0], spot[2], radius * (isSquare ? Math.SQRT2 : 1)).filter(({ key, prefab, position }) => {
      if (safe.has(key) || (ids && !ids.has(prefab))) return false
      return !isSquare || Math.max(Math.abs(position[0] - spot[0]), Math.abs(position[2] - spot[2])) <= radius
    })
    if (gone.length) document.change('objects', [], gone.map((x) => x.key))
  }

  private cellOf(x: number, z: number) {
    return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`
  }

  /** The same kind of thing that was there before keeps its distance too. */
  private learn(x: number, z: number) {
    const cell = this.cellOf(x, z)
    if (this.seen.has(cell)) return
    this.seen.add(cell)
    const { editor } = this
    const { spacing, spacesBySize } = editor.place
    const middle = (v: number) => (Math.floor(v / CELL) + 0.5) * CELL
    for (const object of this.near?.around(middle(x), middle(z), CELL * 0.71) ?? []) {
      const { prefab, position } = object
      if (!this.ids.has(prefab) || this.cellOf(position[0], position[2]) !== cell) continue
      const path = editor.prefabs.pathOf(prefab) ?? ''
      const wide = spacesBySize ? editor.reachOf({ path, custom: null, category: '' }) * Math.abs(editor.prefabs.shown(object).scale[0]) * snugOf(path) : 0
      this.take(position[0], position[2], Math.max(0.3, spacing, wide) / 2)
    }
  }

  private isTaken(x: number, z: number, room: number) {
    const reach = Math.ceil((room + this.widest) / CELL)
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        this.learn(x + i * CELL, z + j * CELL)
        for (const [px, pz, own] of this.taken.get(this.cellOf(x + i * CELL, z + j * CELL)) ?? []) if (Math.hypot(px - x, pz - z) < room + own) return true
      }
    }
    return false
  }

  private widest = 0

  private take(x: number, z: number, room: number) {
    const cell = this.cellOf(x, z)
    this.widest = Math.max(this.widest, room)
    const list = this.taken.get(cell)
    if (list) list.push([x, z, room])
    else this.taken.set(cell, [[x, z, room]])
  }
}
