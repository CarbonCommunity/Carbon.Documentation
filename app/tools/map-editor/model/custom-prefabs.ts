import { shallowRef } from 'vue'
import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { type CarriedLogic, readLogic } from './carried-logic'
import { keep, kept } from './storage'

/** Objects that were put together once, to be placed again as one. */
export interface CustomPrefab {
  id: string
  name: string
  /** Around the middle of its base, which is at 0. */
  objects: { prefab: number; category: string; position: Vec3; rotation: Vec3; scale: Vec3; isScaled?: boolean }[]
  /** Wires between them, and their settings. */
  logic?: CarriedLogic
  /** The land it was saved from, for the generator. */
  land?: PrefabStamp
}

const KEY = 'custom-prefabs'
export const customPrefabs = shallowRef<CustomPrefab[]>([])
let isRead = false

export async function readCustomPrefabs() {
  if (isRead) return
  isRead = true
  customPrefabs.value = (await kept<CustomPrefab[]>(KEY).catch(() => null)) ?? []
}

function set(list: CustomPrefab[]) {
  customPrefabs.value = list.sort((a, b) => a.name.localeCompare(b.name))
  void keep(KEY, list).catch(() => {})
}

export const addCustomPrefab = (prefab: Omit<CustomPrefab, 'id'>) => set([...customPrefabs.value, { ...prefab, id: crypto.randomUUID() }])
export const removeCustomPrefab = (id: string) => set(customPrefabs.value.filter((x) => x.id !== id))
export const renameCustomPrefab = (id: string, name: string) => set(customPrefabs.value.map((x) => (x.id === id ? { ...x, name } : x)))

export const exportCustomPrefab = ({ name, objects, logic, land }: CustomPrefab) => JSON.stringify({ type: 'carbon-map-prefab', version: 1, name, objects, logic: logic?.length ? logic : undefined, land: land && landToFile(land) }, null, 1)

const isVec = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v))

const PICTURES = ['height', 'splat0', 'splat1', 'biome', 'topology', 'alpha'] as const

const toBase64 = (bytes: Uint8Array) => {
  let text = ''
  // All at once is too much for a call.
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const landToFile = (land: PrefabStamp) => ({ ...land, ...Object.fromEntries(PICTURES.flatMap((x) => (land[x] ? [[x, { ...land[x], pixels: toBase64(land[x].pixels) }]] : []))) })

/** Undefined when it isn't land the way it is saved here. */
function landFromFile(value: unknown): PrefabStamp | undefined {
  const x = value as Record<string, any> | undefined
  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  if (!x || typeof x !== 'object' || ![x.size, x.extents, x.offset].every(isVec) || ![x.radius, x.fade, x.splatMask, x.biomeMask, x.topologyMask].every(isNumber) || !(x.size[0] > 0 && x.size[2] > 0)) return undefined
  const land: PrefabStamp = { size: x.size, extents: x.extents, offset: x.offset, radius: x.radius, fade: x.fade, splatMask: x.splatMask, biomeMask: x.biomeMask, topologyMask: x.topologyMask, removesTopology: x.removesTopology === true, cliffSplat: x.cliffSplat === true, cliffTopology: x.cliffTopology === true }
  for (const name of PICTURES) {
    const picture = x[name]
    if (!picture || typeof picture.pixels !== 'string') continue
    let pixels: Uint8Array
    try {
      pixels = Uint8Array.from(atob(picture.pixels), (c) => c.charCodeAt(0))
    } catch {
      return undefined
    }
    const { width, height } = picture as StampPicture
    if (!(width >= 4 && height >= 4 && width * height * 4 === pixels.length)) return undefined
    land[name] = { width, height, pixels }
  }
  return land.height ? land : undefined
}

export function importCustomPrefab(text: string) {
  let file: Partial<Omit<CustomPrefab, 'land'>> & { type?: string; land?: unknown }
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('This file isn’t a custom prefab.')
  }
  const isFine = file.type === 'carbon-map-prefab' && Array.isArray(file.objects) && file.objects.every((x) => Number.isInteger(x.prefab) && isVec(x.position) && isVec(x.rotation) && isVec(x.scale))
  if (!isFine) throw new Error('This file isn’t a custom prefab.')
  addCustomPrefab({ name: String(file.name || 'Prefab').slice(0, 60), objects: file.objects!.map(({ prefab, category, position, rotation, scale, isScaled }) => ({ prefab, category: String(category ?? 'Decor'), position, rotation, scale, isScaled: isScaled === true || undefined })), logic: readLogic(file.logic, file.objects!.length), land: landFromFile(file.land) })
}
