/// <reference lib="webworker" />
import type { Picture } from './catalog'
import { FigureReader } from './figure'
import { storeOf } from './content-store'
import type { AssetLibrary } from './library'
import { openLibrary } from './open-library'
import type { AssetMessage, AssetReply } from './protocol'
import { PreparedStore } from './prepared'
import { splitSkin } from './skin'
import { SkinReader } from './skin-reader'
import { BlobSource, failedReads } from './unity/source'
import { type MeshData, packColors } from './unity/mesh'
import { expandToRgba, type TextureData } from './unity/texture'
import { mergeStatic, mergeTransferables } from './render/static-merge'

declare const self: DedicatedWorkerGlobalScope

let library: AssetLibrary | null = null
let figures: FigureReader | null = null
let skins: SkinReader | null = null

/** What was read before. Not while developing, when the code that reads changes without a new name. */
let prepared: Promise<PreparedStore | null> = Promise.resolve(null)
const CODE = import.meta.env.DEV ? '' : self.location.pathname.split('/').pop()!

/** What takes long to gather and is small. The rest is in the game's files nearly as it is needed. */
const KEPT = new Set<AssetMessage['type']>(['prefab', 'level', 'material', 'zones', 'parts', 'procedural', 'placedNames', 'wardrobe', 'catalog', 'worldRules', 'placed', 'spawnRules', 'growth', 'spread', 'effect', 'door', 'animations', 'fixedSize', 'ambience', 'footsteps', 'materialKey', 'prefabFacts'])

/** What a request is kept under, or null when it isn't. Skins come and go, and aren't part of the game's files. */
function keptAs({ id: _, ...request }: AssetMessage) {
  if (!KEPT.has(request.type)) return null
  const name = 'path' in request ? request.path : 'key' in request ? request.key : ''
  return splitSkin(name).id ? null : JSON.stringify(request)
}

async function answer(message: AssetMessage): Promise<{ result: unknown; transfer: Transferable[] }> {
  const key = keptAs(message)
  const store = key && (await prepared)
  if (!store) return handle(message)
  const known = await store.get(key)
  if (known !== undefined) return { result: known, transfer: [] }
  const failed = failedReads.count
  const answered = await handle(message)
  // Something may be missing in it when a read failed meanwhile, as while Steam updates the game.
  if (answered.result !== null && !answered.transfer.length && failedReads.count === failed) store.put(key, answered.result)
  return answered
}

/** Typed arrays that view a bigger buffer (e.g. a preloaded file) are copied, so transferring never detaches shared data. */
function owned<T extends ArrayBufferView>(array: T): T {
  if (array.byteOffset === 0 && array.byteLength === array.buffer.byteLength && array.buffer instanceof ArrayBuffer) {
    return array
  }
  return (array as any).slice() as T
}

function prepareMesh(mesh: MeshData | null, transfer: Transferable[]) {
  if (!mesh) {
    return
  }
  // Done here so the render thread never loops over vertices.
  mesh.colors8 = packColors(mesh)
  transfer.push(mesh.colors8.buffer as ArrayBuffer)
  // Nothing draws with these two, and they are half of a mesh's bytes.
  mesh.tangents = null
  mesh.colors = null
  for (const field of ['positions', 'normals', 'uv0', 'uv1', 'indices'] as const) {
    const value = mesh[field]
    if (value) {
      const own = owned(value)
      ;(mesh as any)[field] = own
      transfer.push(own.buffer as ArrayBuffer)
    }
  }
  if (mesh.skin) {
    transfer.push(mesh.skin.bindPoses.buffer as ArrayBuffer, mesh.skin.indices.buffer as ArrayBuffer, mesh.skin.weights.buffer as ArrayBuffer)
    if (mesh.skin.uv2) {
      transfer.push(mesh.skin.uv2.buffer as ArrayBuffer)
    }
  }
}

function prepareTexture(texture: TextureData | null, transfer: Transferable[]) {
  if (!texture) {
    return
  }
  expandToRgba(texture)
  texture.mips = texture.mips.map((mip) => {
    const own = owned(mip)
    if (!transfer.includes(own.buffer as ArrayBuffer)) {
      transfer.push(own.buffer as ArrayBuffer)
    }
    return own
  })
}

function expandPicture(picture: Picture) {
  const data = expandToRgba({ ...picture, name: '', srgb: false, depth: 1, mips: [picture.pixels], wrapU: 0, wrapV: 0 })
  picture.format = data.format
  picture.pixels = owned(data.mips[0])
}

function reply(message: AssetReply, transfer: Transferable[] = []) {
  self.postMessage(message, transfer)
}

/** The parts of a monument come in one by one and share most of their meshes, so the last ones used stay decoded. */
const MERGE_CACHE_BYTES = 192 * 1024 * 1024
const mergeCache = new Map<string, Promise<MeshData | null>>()
const mergeSizes = new Map<string, number>()
let mergeCacheBytes = 0

function mergeMesh(from: NonNullable<typeof library>, key: string) {
  let pending = mergeCache.get(key)
  if (pending) {
    mergeCache.delete(key)
  } else {
    pending = from.mesh(key).catch(() => null)
    pending.then((mesh) => {
      const bytes = mesh ? [mesh.positions, mesh.normals, mesh.colors, mesh.uv0, mesh.uv1, mesh.indices].reduce((sum, array) => sum + (array?.byteLength ?? 0), 0) : 0
      mergeSizes.set(key, bytes)
      mergeCacheBytes += bytes
      for (const oldest of mergeCache.keys()) {
        if (mergeCacheBytes <= MERGE_CACHE_BYTES || oldest === key) break
        // Still being read: its size isn't counted yet.
        if (!mergeSizes.has(oldest)) continue
        mergeCacheBytes -= mergeSizes.get(oldest)!
        mergeSizes.delete(oldest)
        mergeCache.delete(oldest)
      }
    })
  }
  mergeCache.set(key, pending)
  return pending
}

async function handle(message: AssetMessage): Promise<{ result: unknown; transfer: Transferable[] }> {
  const transfer: Transferable[] = []
  if (message.type === 'open') {
    if (CODE && !message.store) prepared = PreparedStore.open(message.files, CODE)
    const sources = message.files.map((f) => new BlobSource(f.path, f.file))
    library = await openLibrary(sources, storeOf(message.store), (done, total) => reply({ id: message.id, kind: 'progress', done, total }))
    figures = null
    skins = new SkinReader(library)
    return { result: library.info, transfer }
  }
  if (!library || !skins) {
    throw new Error('No game folder is open')
  }
  switch (message.type) {
    case 'prefab':
      return { result: await skins.prefab(message.path, message.withSkinned), transfer }
    case 'skin':
      skins.add(message.skin)
      return { result: null, transfer }
    case 'skinTypes':
      return { result: await skins.typesFor(message.path), transfer }
    case 'gameSkin':
      return { result: await skins.fromGame(message.skinId), transfer }
    case 'level':
      return { result: await library.level(message.name), transfer }
    case 'mesh': {
      const mesh = await library.mesh(message.key)
      prepareMesh(mesh, transfer)
      return { result: mesh, transfer }
    }
    case 'material':
      return { result: await skins.material(message.key), transfer }
    case 'texture': {
      const texture = await skins.texture(message.key, message.maxSize)
      prepareTexture(texture, transfer)
      return { result: texture, transfer }
    }
    case 'terrainTextures': {
      const set = await library.terrainTextures(message.bundle, message.albedo, message.normal, message.maxSize)
      prepareTexture(set.albedo, transfer)
      prepareTexture(set.normal, transfer)
      return { result: set, transfer }
    }
    case 'procedural':
      return { result: await library.procedural(), transfer }
    case 'figure':
      figures ??= new FigureReader(library)
      return { result: await figures.read(message.request), transfer }
    case 'moves':
      figures ??= new FigureReader(library)
      return { result: await figures.moves(), transfer }
    case 'wardrobe':
      figures ??= new FigureReader(library)
      return { result: await figures.wardrobe(), transfer }
    case 'placedNames':
      figures ??= new FigureReader(library)
      return { result: await figures.placedNames(), transfer }
    case 'catalog':
      return { result: await library.catalog(), transfer }
    case 'itemIcon':
    case 'picture': {
      const picture = await (message.type === 'picture' ? library.picture(message.path, message.maxSize) : library.itemIcon(message.shortName))
      if (picture) {
        expandPicture(picture)
        transfer.push(picture.pixels.buffer as ArrayBuffer)
      }
      return { result: picture, transfer }
    }
    case 'materialKey':
      return { result: await library.materialKey(message.path), transfer }
    case 'effect':
      return { result: await library.effect(message.path), transfer }
    case 'door':
      return { result: await library.door(message.path), transfer }
    case 'animations':
      return { result: await library.animations(message.path), transfer }
    case 'clip':
      return { result: await library.clip(message.key), transfer }
    case 'modelFor':
      return { result: await library.modelFor(message.clip, message.candidates), transfer }
    case 'soundOf':
    case 'sound': {
      const sound = await (message.type === 'sound' ? library.sound(message.path) : library.soundOf(message.key))
      if (sound) {
        sound.bytes = owned(sound.bytes)
        transfer.push(sound.bytes.buffer as ArrayBuffer)
      }
      return { result: sound, transfer }
    }
    case 'font': {
      const font = await library.font(message.path)
      if (font?.file) transfer.push(font.file.buffer as ArrayBuffer)
      return { result: font, transfer }
    }
    case 'prefabFacts':
      return { result: await library.prefabFacts(message.path), transfer }
    case 'fixedSize':
      return { result: await library.fixedSize(message.paths), transfer }
    case 'ambience':
      return { result: await library.ambience(), transfer }
    case 'footsteps':
      return { result: await library.footsteps(message.shoes), transfer }
    case 'zones':
      return { result: await library.zones(message.path, message.isWhole), transfer }
    case 'parts':
      return { result: await library.parts(message.path), transfer }
    case 'worldRules':
      return { result: await library.worldRules(), transfer }
    case 'placed':
      return { result: await library.placed(message.path), transfer }
    case 'spawnRules':
      return { result: await library.spawnRules(), transfer }
    case 'growth':
      return { result: await library.growth(), transfer }
    case 'spread':
      return { result: await library.spread(), transfer }
    case 'stamp': {
      const stamp = await library.stamp(message.path)
      for (const x of stamp ? Object.values(stamp) : []) if (x?.pixels) transfer.push(x.pixels.buffer as ArrayBuffer)
      return { result: stamp, transfer }
    }
    case 'merge': {
      // Monument content is decoded and baked here, so its meshes never pass through the render thread.
      const { meshKeys, ...rest } = message.request
      const meshes = await Promise.all(meshKeys.map((k) => mergeMesh(library!, k)))
      const groups = mergeStatic({ ...rest, meshes })
      const radii = meshes.map((m) => (m ? Math.max(0.05, Math.hypot(...m.boundsExtent)) : -1))
      return { result: { groups, radii }, transfer: mergeTransferables(groups) }
    }
  }
}

self.onmessage = async (event: MessageEvent<AssetMessage>) => {
  const message = event.data
  try {
    const { result, transfer } = await answer(message)
    reply({ id: message.id, kind: 'result', result }, transfer)
  } catch (ex) {
    reply({ id: message.id, kind: 'error', error: ex instanceof Error ? ex.message : String(ex) })
  }
}
