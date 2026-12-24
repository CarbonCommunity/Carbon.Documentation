import * as THREE from 'three'
import type { AssetClient } from '../client'
import type { MaterialData } from '../unity/material'
import type { MeshData } from '../unity/mesh'
import { createTexture, detectCaps, type GpuCaps } from './gpu-textures'
import { createTerrainSharedUniforms, MaterialFactory } from './material-factory'

/** Enough for one model that fills a panel. */
export const TEXTURE_SIZE = 1024

/** Stands in for submeshes that aren't drawn. */
export const HIDDEN = new THREE.MeshBasicMaterial({ visible: false })

export interface LoadedMesh {
  geometry: THREE.BufferGeometry
  data: MeshData
}

/** What a model draws with, by key. */
export interface UsedAssets {
  materials: Set<string>
  meshes: Set<string>
}

/** Meshes, materials and textures for a viewer that shows one model at a time. */
export class ModelAssets {
  private readonly caps: GpuCaps
  private readonly materials: MaterialFactory
  private readonly textures = new Map<string, { uses: number; loaded: Promise<THREE.Texture | null> }>()
  private readonly meshes = new Map<string, Promise<LoadedMesh | null>>()

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly client: AssetClient,
    private readonly textureSize = TEXTURE_SIZE
  ) {
    this.caps = detectCaps(renderer)
    this.materials = new MaterialFactory((key, linear) => this.texture(key, linear), createTerrainSharedUniforms(), true, this.caps.maxTextures)
  }

  mesh(key: string) {
    let pending = this.meshes.get(key)
    if (!pending) {
      pending = this.client.mesh(key).then(
        (data) => data && { geometry: toGeometry(data), data },
        () => null
      )
      this.meshes.set(key, pending)
    }
    return pending
  }

  /** Null for what isn't drawn. Its textures start loading. */
  material(id: string, data: MaterialData | null) {
    return this.materials.get(id, data)?.material ?? null
  }

  /** Every texture asked for so far. */
  get loadingTextures() {
    return [...this.textures.values()].map((x) => x.loaded)
  }

  /** The textures of these materials. */
  texturesOf(materials: Iterable<string>) {
    const ids = new Set([...materials].flatMap((x) => this.materials.texturesOf(x).map(([key, linear]) => `${key}|${linear}`)))
    return [...ids].flatMap((x) => this.textures.get(x)?.loaded ?? [])
  }

  private texture(key: string, linear: boolean) {
    const id = `${key}|${linear}`
    let entry = this.textures.get(id)
    if (!entry) {
      const loaded = this.client.texture(key, this.textureSize).then(
        (data) => data && createTexture(data, this.caps, { linear }),
        () => null
      )
      entry = { uses: 0, loaded }
      this.textures.set(id, entry)
    }
    entry.uses++
    return entry.loaded
  }

  /** A texture for whoever asks, who also has to dispose it. */
  loose(key: string, linear: boolean): Promise<THREE.Texture | null> {
    return this.client.texture(key, this.textureSize).then(
      (data) => data && createTexture(data, this.caps, { linear }),
      () => null
    )
  }

  /** Lets go of what none of these models use. */
  keepOnly(used: UsedAssets[]) {
    for (const key of this.materials.keys()) {
      if (used.some((x) => x.materials.has(key))) {
        continue
      }
      for (const [texture, linear] of this.materials.release(key)) {
        const id = `${texture}|${linear}`
        const entry = this.textures.get(id)
        if (entry && --entry.uses === 0) {
          this.textures.delete(id)
          void entry.loaded.then((x) => x?.dispose())
        }
      }
    }
    for (const [key, pending] of this.meshes) {
      if (!used.some((x) => x.meshes.has(key))) {
        this.meshes.delete(key)
        void pending.then((x) => x?.geometry.dispose())
      }
    }
  }

  dispose() {
    this.materials.dispose()
    for (const { loaded } of this.textures.values()) {
      void loaded.then((x) => x?.dispose())
    }
    for (const pending of this.meshes.values()) {
      void pending.then((x) => x?.geometry.dispose())
    }
  }
}

function toGeometry(mesh: MeshData) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  if (mesh.normals) {
    geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
  } else {
    geometry.computeVertexNormals()
  }
  if (mesh.uv0) {
    geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uv0, 2))
  }
  if (mesh.uv1) {
    geometry.setAttribute('uv1', new THREE.BufferAttribute(mesh.uv1, 2))
  }
  if (mesh.colors8) {
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors8, 4, true))
  }
  if (mesh.skin) {
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(mesh.skin.indices, 4))
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(mesh.skin.weights, 4))
    if (mesh.skin.uv2) {
      geometry.setAttribute('uv2', new THREE.BufferAttribute(mesh.skin.uv2, 2))
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
  mesh.submeshes.forEach((x, i) => geometry.addGroup(x.start, x.count, i))
  return geometry
}
