import type { AssetReply, AssetRequest, AssetResults, BundleFile } from './AssetProtocol'
import type { MergeRequest } from '../render/StaticMerge'
import { frameProfiler } from '../render/FrameProfiler'

type Pending = {
  resolve: (value: any) => void
  reject: (error: Error) => void
  onProgress?: (done: number, total: number) => void
}

/** One asset worker and the requests waiting on it. */
class AssetChannel {
  readonly pending = new Map<number, Pending>()

  constructor(readonly worker: Worker) {
    this.worker.onmessage = (event: MessageEvent<AssetReply>) => {
      // Timed for the frame profiler: reading event.data is where the reply is deserialized.
      const start = performance.now()
      this.receive(event.data)
      frameProfiler.message(performance.now() - start)
    }
    this.worker.onerror = (event) => {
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

/**
 * Main-thread side of the asset workers: every bundle read and decode happens off the render thread.
 * Three workers each open the Bundles folder (only bundle headers are read to open): one decodes
 * what makes objects appear (prefabs, meshes, materials), one bakes monuments into merged meshes,
 * one decodes textures, so neither big merges nor texture queues hold back geometry.
 */
export class AssetClient {
  // Vite needs each Worker constructor's options to be literal.
  private readonly geometry = new AssetChannel(new Worker(new URL('./AssetWorker.ts', import.meta.url), { type: 'module', name: 'rust-assets' }))
  private readonly textures = new AssetChannel(new Worker(new URL('./AssetWorker.ts', import.meta.url), { type: 'module', name: 'rust-textures' }))
  private readonly merger = new AssetChannel(new Worker(new URL('./AssetWorker.ts', import.meta.url), { type: 'module', name: 'rust-merge' }))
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

  async open(files: BundleFile[], onProgress?: (done: number, total: number) => void) {
    // Both read only bundle headers to open; the texture worker reports no progress of its own.
    const [info] = await Promise.all([
      this.request(this.geometry, { type: 'open', files }, onProgress),
      this.request(this.textures, { type: 'open', files }),
      this.request(this.merger, { type: 'open', files }),
    ])
    return info
  }

  prefab(path: string) {
    return this.request(this.geometry, { type: 'prefab', path })
  }

  level(name: string) {
    return this.request(this.geometry, { type: 'level', name })
  }

  mesh(key: string) {
    return this.request(this.geometry, { type: 'mesh', key })
  }

  material(key: string) {
    return this.request(this.geometry, { type: 'material', key })
  }

  texture(key: string, maxSize: number) {
    return this.request(this.textures, { type: 'texture', key, maxSize })
  }

  terrainTextures(bundle: string, albedo: string[], normal: string[], maxSize: number) {
    return this.request(this.textures, { type: 'terrainTextures', bundle, albedo, normal, maxSize })
  }

  /** Bakes one-off content into merged world-space buffers (see StaticMerge). */
  merge(request: MergeRequest) {
    return this.request(this.merger, { type: 'merge', request })
  }

  /** Road / rail mesh generators and grass rules from the procedural map scene. */
  procedural() {
    return this.request(this.geometry, { type: 'procedural' })
  }

  dispose() {
    this.geometry.dispose()
    this.textures.dispose()
    this.merger.dispose()
  }
}
