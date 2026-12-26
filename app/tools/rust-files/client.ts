import type { FigureRequest } from './figure'
import { fingerprintOf } from './prepared'
import type { AssetReply, AssetRequest, AssetResults, BundleFile, ContentFolder } from './protocol'
import type { Skin } from './skin'
import type { MergeRequest } from './render/static-merge'
import { frameProfiler } from './render/frame-profiler'

type Pending = {
  resolve: (value: any) => void
  reject: (error: Error) => void
  onProgress?: (done: number, total: number) => void
}

/** One asset worker and the requests waiting on it. */
class AssetChannel {
  readonly pending = new Map<number, Pending>()

  constructor(readonly worker: Worker, private readonly onCrash: () => void) {
    this.worker.onmessage = (event: MessageEvent<AssetReply>) => {
      // Timed for the frame profiler: reading event.data is where the reply is deserialized.
      const start = performance.now()
      this.receive(event.data)
      frameProfiler.message(performance.now() - start)
    }
    this.worker.onerror = (event) => {
      this.onCrash()
      const error = new Error(event.message || 'Asset worker crashed')
      for (const pending of this.pending.values()) {
        pending.reject(error)
      }
      this.pending.clear()
    }
  }

  private receive(message: AssetReply) {
    const pending = this.pending.get(message.id)
    if (!pending) {
      return
    }
    if (message.kind === 'progress') {
      pending.onProgress?.(message.done, message.total)
      return
    }
    this.pending.delete(message.id)
    if (message.kind === 'result') {
      pending.resolve(message.result)
    } else {
      pending.reject(new Error(message.error))
    }
  }

  dispose() {
    this.worker.terminate()
    for (const pending of this.pending.values()) {
      pending.reject(new Error('Asset worker stopped'))
    }
    this.pending.clear()
  }
}

/** With this many waiting for the geometry worker, others come to help. */
const HELP_FROM = 12

/** With this many waiting for a merge, a second worker merges too. */
const MERGES_EACH = 6

/** How many. Each holds lists and pages of the game's files, a few hundred MB. */
function helpersFor() {
  const { deviceMemory = 8, hardwareConcurrency = 4 } = navigator as Navigator & { deviceMemory?: number }
  return deviceMemory < 8 ? 0 : Math.min(deviceMemory < 16 ? 1 : 2, hardwareConcurrency >> 2)
}

/**
 * Main-thread side of the asset workers: every bundle read and decode happens off the render thread.
 * Several workers each open the game's folder (only the lists of what is in it are read to open): one decodes
 * what makes objects appear (prefabs, meshes, materials), one decodes textures, and for the map one
 * bakes monuments into merged meshes, so neither big merges nor texture queues hold back geometry.
 * With a lot of geometry to read at once, a few more share it.
 */
export class AssetClient {
  // Vite needs each Worker constructor's options to be literal.
  private readonly geometry = new AssetChannel(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'rust-assets' }), () => (this.hasCrashed = true))
  private readonly textures = new AssetChannel(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'rust-textures' }), () => (this.hasCrashed = true))
  /** Only the map merges, so these start with the first request that needs them. */
  private readonly mergers: { channel: AssetChannel; isOpen: Promise<unknown> }[] = []
  private helpers: AssetChannel[] | null = null
  /** Those of the helpers that opened the folder. */
  private ready: AssetChannel[] = []
  /** Helpers that come later need them too. */
  private readonly skins: Skin[] = []
  private source: { files: BundleFile[]; store?: ContentFolder } = { files: [] }
  private isDisposed = false
  /** What was read since may be missing parts. */
  private hasCrashed = false
  private nextId = 1

  private request<K extends AssetRequest['type']>(
    channel: AssetChannel,
    request: Extract<AssetRequest, { type: K }>,
    onProgress?: (done: number, total: number) => void
  ): Promise<AssetResults[K]> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      channel.pending.set(id, { resolve, reject, onProgress })
      channel.worker.postMessage({ id, ...request })
    })
  }

  async open({ files, store }: { files: BundleFile[]; store?: ContentFolder }, onProgress?: (done: number, total: number) => void) {
    this.source = { files, store }
    // Both read only headers to open; the texture worker reports no progress of its own.
    const [info] = await Promise.all([
      this.request(this.geometry, { type: 'open', ...this.source }, onProgress),
      this.request(this.textures, { type: 'open', ...this.source }),
    ])
    return info
  }

  get isReliable() {
    return !this.isDisposed && !this.hasCrashed
  }

  /** Whoever still waited for something gets an error, which is none to tell people about. */
  get isStopped() {
    return this.isDisposed
  }

  /** Different for every version of the game. */
  async fingerprint() {
    return fingerprintOf(this.source.files)
  }

  /** The worker with the least to do, for what any of them can read. */
  private leastBusy(own: AssetChannel) {
    if (!this.helpers && own.pending.size >= HELP_FROM) this.callHelpers()
    return this.ready.reduce((best, x) => (x.pending.size < best.pending.size ? x : best), own)
  }

  private get anyGeometry() {
    return this.leastBusy(this.geometry)
  }

  private callHelpers() {
    this.helpers = Array.from({ length: helpersFor() }, () => {
      const leave = () => {
        this.hasCrashed = true
        this.ready = this.ready.filter((x) => x !== channel)
      }
      const channel: AssetChannel = new AssetChannel(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'rust-helper' }), leave)
      const open = async () => {
        await this.request(channel, { type: 'open', ...this.source })
        // More may come while these go in.
        for (let i = 0; i < this.skins.length; i++) await this.request(channel, { type: 'skin', skin: this.skins[i]! })
        this.ready.push(channel)
      }
      // Without them it only takes longer.
      open().catch(() => {})
      return channel
    })
  }

  private async tellSkin(skin: Skin) {
    this.skins.push(skin)
    await Promise.all(this.ready.map((x) => this.request(x, { type: 'skin', skin }).catch(() => {})))
  }

  /** `withSkinned` keeps the skeletons of what has one, to move it. Otherwise it stands still. */
  prefab(path: string, withSkinned = false) {
    return this.request(this.anyGeometry, { type: 'prefab', path, withSkinned })
  }

  /** From here on what is asked for with this skin has it. */
  async addSkin(skin: Skin) {
    await Promise.all([this.request(this.geometry, { type: 'skin', skin }), this.request(this.textures, { type: 'skin', skin }), this.tellSkin(skin)])
  }

  /** The kinds of skins a prefab can have, by the names skins use. */
  skinTypes(path: string) {
    return this.request(this.geometry, { type: 'skinTypes', path })
  }

  /** Adds a skin that comes with the game and tells what it goes on. The worker that listed everything finds it the fastest. */
  async gameSkin(id: string) {
    const found = await this.request(this.textures, { type: 'gameSkin', skinId: id })
    if (found) {
      await Promise.all([this.request(this.geometry, { type: 'skin', skin: found.skin }), this.tellSkin(found.skin)])
    }
    return found
  }

  level(name: string) {
    return this.request(this.geometry, { type: 'level', name })
  }

  mesh(key: string) {
    return this.request(this.anyGeometry, { type: 'mesh', key })
  }

  material(key: string) {
    return this.request(this.anyGeometry, { type: 'material', key })
  }

  texture(key: string, maxSize: number) {
    return this.request(this.leastBusy(this.textures), { type: 'texture', key, maxSize })
  }

  /** Everything there is. The worker that made this list finds pictures and sounds the fastest. */
  catalog() {
    return this.request(this.textures, { type: 'catalog' })
  }

  picture(path: string, maxSize: number) {
    return this.request(this.textures, { type: 'picture', path, maxSize })
  }

  /** Only for a Ferrite client: Rust has these as files of their own. */
  itemIcon(shortName: string) {
    return this.request(this.textures, { type: 'itemIcon', shortName })
  }

  sound(path: string) {
    return this.request(this.textures, { type: 'sound', path })
  }

  /** What a font can write and how. The picture of one without a file is under the same path. */
  font(path: string) {
    return this.request(this.textures, { type: 'font', path })
  }

  materialKey(path: string) {
    return this.request(this.geometry, { type: 'materialKey', path })
  }

  prefabFacts(path: string) {
    return this.request(this.geometry, { type: 'prefabFacts', path })
  }

  /** The triggers, invisible walls and volumes of a prefab. */
  zones(path: string, isWhole = false) {
    return this.request(this.textures, { type: 'zones', path, isWhole })
  }

  /** The prefabs a monument, or anything else, was put together from. */
  parts(path: string) {
    return this.request(this.textures, { type: 'parts', path })
  }

  /** What the island sounds like, by place and time of day. */
  ambience() {
    return this.request(this.textures, { type: 'ambience' })
  }

  /** What steps sound like on each kind of ground, in these shoes. */
  footsteps(shoes: string) {
    return this.request(this.textures, { type: 'footsteps', shoes })
  }

  /** Those of these prefabs that players always see at full size, whatever size a map gives them. */
  fixedSize(paths: string[]) {
    return this.request(this.textures, { type: 'fixedSize', paths })
  }

  /** The settings of the game's own map generator, and what it knows about the prefabs it places. */
  worldRules() {
    return this.request(this.geometry, { type: 'worldRules' })
  }

  /** The land that comes with a monument. */
  stamp(path: string) {
    return this.request(this.textures, { type: 'stamp', path })
  }

  /** What a prefab's own scripts say about where it stands. */
  placed(path: string) {
    return this.request(this.textures, { type: 'placed', path })
  }

  /** Where the game lets trees, ore and animals come up. */
  spawnRules() {
    return this.request(this.textures, { type: 'spawnRules' })
  }

  /** The trees, bushes and wood a server grows by itself. */
  growth() {
    return this.request(this.textures, { type: 'growth' })
  }

  /** The ore, barrels, junk piles and all else it spreads over the land. */
  spread() {
    return this.request(this.textures, { type: 'spread' })
  }

  /** The particles and sounds a prefab starts by itself. */
  effect(path: string) {
    return this.request(this.geometry, { type: 'effect', path })
  }

  /** How a door, gate or hatch opens and closes. Null for what doesn't. */
  door(path: string) {
    return this.request(this.textures, { type: 'door', path })
  }

  /** What a prefab's animators can play, or the clips in a file. */
  animations(path: string) {
    return this.request(this.textures, { type: 'animations', path })
  }

  clip(key: string) {
    return this.request(this.textures, { type: 'clip', key })
  }

  /** The first of these paths that has something the clip can move. */
  modelFor(clip: string, candidates: string[]) {
    return this.request(this.geometry, { type: 'modelFor', clip, candidates })
  }

  /** A sound by its key, for what has no path of it. */
  soundOf(key: string) {
    return this.request(this.textures, { type: 'soundOf', key })
  }

  terrainTextures(bundle: string, albedo: string[], normal: string[], maxSize: number) {
    return this.request(this.textures, { type: 'terrainTextures', bundle, albedo, normal, maxSize })
  }

  /** Bakes one-off content into merged world-space buffers (see StaticMerge). */
  async merge(request: MergeRequest) {
    if (this.isDisposed) {
      throw new Error('Asset worker stopped')
    }
    // The next one only comes when all have enough to do, and only where helpers have room as well.
    const most = helpersFor() > 1 ? 2 : 1
    if (!this.mergers.length || (this.mergers.length < most && this.mergers.every((x) => x.channel.pending.size >= MERGES_EACH))) {
      const channel = new AssetChannel(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'rust-merge' }), () => {})
      this.mergers.push({ channel, isOpen: this.request(channel, { type: 'open', ...this.source }) })
    }
    const { channel, isOpen } = this.mergers.reduce((best, x) => (x.channel.pending.size < best.channel.pending.size ? x : best))
    await isOpen
    return this.request(channel, { type: 'merge', request })
  }

  /** A player as the game would draw them: skeleton, body, clothes and the idle animation. */
  figure(request: FigureRequest) {
    return this.request(this.geometry, { type: 'figure', request })
  }

  /** The clips that move a figure on foot, by name. */
  moves() {
    return this.request(this.textures, { type: 'moves' })
  }

  /** Everything players can put on. */
  wardrobe() {
    return this.request(this.geometry, { type: 'wardrobe' })
  }

  /** What the game calls the things players put down, by the path of their prefab. */
  placedNames() {
    return this.request(this.geometry, { type: 'placedNames' })
  }

  /** Road / rail mesh generators and grass rules from the procedural map scene. */
  procedural() {
    return this.request(this.geometry, { type: 'procedural' })
  }

  dispose() {
    this.isDisposed = true
    this.geometry.dispose()
    this.textures.dispose()
    this.helpers?.forEach((x) => x.dispose())
    this.ready = []
    this.mergers.forEach((x) => x.channel.dispose())
  }
}
