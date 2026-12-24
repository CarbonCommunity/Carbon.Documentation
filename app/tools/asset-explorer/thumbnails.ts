import type { AssetClient } from '../rust-files/client'
import { isNormalMap, PictureRenderer } from '../rust-files/render/picture-renderer'
import { PrefabView } from '../rust-files/render/prefab-view'
import { FontPainter } from './font-painter'
import type { Section } from './kinds'
import { KeptPictures } from './kept-pictures'

const PICTURE_SIZE = 256
const MODEL_SIZE: [number, number] = [320, 240]
/** Whole monuments would hold up everything behind them. */
const MAX_MESHES = 160
const KEPT = 1500
/** How many are made at the same time. Most of it is waiting for files. */
const LIMITS: Record<Lane, number> = { pictures: 4, models: 8 }
const STILL = [0, 0, 0] as [number, number, number]

type Lane = 'pictures' | 'models'

interface Job {
  run: () => Promise<Blob | null>
  lane: Lane
  users: number
  url: Promise<string | null>
  finish: (url: string | null) => void
}

const laneOf = (section: Section): Lane | null =>
  ['cui', 'sprite', 'texture', 'skin', 'font'].includes(section) ? 'pictures' : ['prefab', 'model', 'material'].includes(section) ? 'models' : null

/** Small pictures of assets, made for the cards that are on screen. Those of models are kept between visits. */
export class Thumbnails {
  private readonly done = new Map<string, string | null>()
  private readonly jobs = new Map<string, Job>()
  private readonly waiting: Record<Lane, string[]> = { pictures: [], models: [] }
  private readonly running: Record<Lane, number> = { pictures: 0, models: 0 }
  private readonly pictures = new PictureRenderer()
  private view: PrefabView | null = null
  private readonly kept: KeptPictures
  private isPaused = false
  private isDisposed = false

  constructor(private readonly client: AssetClient) {
    this.kept = new KeptPictures(client.fingerprint())
  }

  /** The picture if it was made before: undefined when it wasn't, null when there is nothing to show. */
  known(section: Section, path: string) {
    return laneOf(section) ? this.done.get(keyOf(section, path)) : null
  }

  /** Call `cancel` when the card is gone: what nobody waits for isn't made. `isNext` goes before everything that waits. */
  ask(section: Section, path: string, isNext = false): { url: Promise<string | null>; cancel: () => void } {
    const lane = laneOf(section)
    const key = keyOf(section, path)
    const known = this.done.get(key)
    if (!lane || known !== undefined) {
      return { url: Promise.resolve(known ?? null), cancel: () => {} }
    }
    let job = this.jobs.get(key)
    if (!job) {
      let finish!: Job['finish']
      const url = new Promise<string | null>((resolve) => (finish = resolve))
      job = { run: () => (section === 'font' ? this.font(path) : lane === 'pictures' ? this.picture(section, path) : this.model(section, path)), lane, users: 0, url, finish }
      this.jobs.set(key, job)
      if (lane === 'models') void this.findKept(key, isNext)
      else this.wait(lane, key, isNext)
    }
    job.users++
    let isGone = false
    return {
      url: job.url,
      cancel: () => {
        if (isGone) return
        isGone = true
        job.users--
      },
    }
  }

  private async findKept(key: string, isNext: boolean) {
    const blob = await this.kept.get(key)
    if (this.isDisposed) return
    if (blob === undefined) return this.wait('models', key, isNext)
    this.settle(key, blob)
  }

  private wait(lane: Lane, key: string, isNext: boolean) {
    if (isNext) this.waiting[lane].unshift(key)
    else this.waiting[lane].push(key)
    // Whoever asked is counted by then.
    queueMicrotask(() => this.next(lane))
  }

  private settle(key: string, blob: Blob | null) {
    const job = this.jobs.get(key)!
    this.jobs.delete(key)
    const url = blob && URL.createObjectURL(blob)
    this.keep(key, url)
    job.finish(url)
  }

  /** Models share a worker with the one that is being looked at, which goes first. */
  pause(isPaused: boolean) {
    this.isPaused = isPaused
    this.next('models')
  }

  private next(lane: Lane) {
    while (!this.isDisposed && this.running[lane] < LIMITS[lane] && !(lane === 'models' && this.isPaused)) {
      const key = this.waiting[lane].shift()
      if (key === undefined) return
      const job = this.jobs.get(key)!
      if (job.users === 0) {
        this.jobs.delete(key)
        job.finish(null)
        continue
      }
      this.running[lane]++
      void job
        .run()
        .then((blob) => {
          if (lane === 'models' && !this.isDisposed && this.client.isReliable) this.kept.set(key, blob)
          return blob
        })
        .catch(() => null)
        .then((blob) => {
          this.running[lane]--
          if (this.isDisposed) return job.finish(null)
          this.settle(key, blob)
          this.next(lane)
        })
    }
  }

  private keep(key: string, url: string | null) {
    this.done.set(key, url)
    if (this.done.size > KEPT) {
      const [oldest, old] = this.done.entries().next().value!
      this.done.delete(oldest)
      if (old) URL.revokeObjectURL(old)
    }
  }

  private async font(path: string): Promise<Blob | null> {
    const painter = await FontPainter.open(this.client, path)
    if (!painter) return null
    const canvas = document.createElement('canvas')
    const [width, height] = MODEL_SIZE
    painter.paint(canvas, painter.sample.short, { size: 110, width, height, color: [237, 232, 226], isCentered: true, isInkCentered: true })
    painter.dispose()
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
  }

  private async picture(section: Section, path: string): Promise<Blob | null> {
    const picture = await this.client.picture(path, PICTURE_SIZE)
    if (!picture || this.isDisposed) return null
    const canvas = this.pictures.draw(picture, { hasAlpha: section !== 'texture', isNormal: isNormalMap(path) })
    return canvas && new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
  }

  private async model(section: Section, path: string): Promise<Blob | null> {
    const view = (this.view ??= new PrefabView(document.createElement('canvas'), this.client, { size: MODEL_SIZE, textureSize: 256, maxMeshes: MAX_MESHES }))
    if (section !== 'material') {
      const effect = section === 'prefab' ? this.client.effect(path).catch(() => null) : null
      return view.photograph([{ paths: [path], position: STILL, rotation: STILL }], { effect })
    }
    const key = await this.client.materialKey(path)
    return key ? view.photographMaterial(key) : null
  }

  dispose() {
    this.isDisposed = true
    this.kept.dispose()
    this.pictures.dispose()
    this.view?.dispose()
    for (const url of this.done.values()) {
      if (url) URL.revokeObjectURL(url)
    }
    for (const job of this.jobs.values()) job.finish(null)
  }
}

/** A texture is drawn without holes and a sprite with them, so the same file can have two. */
const keyOf = (section: Section, path: string) => `${section === 'cui' || section === 'skin' ? 'sprite' : section}|${path}`
