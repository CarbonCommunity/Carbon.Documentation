import { shallowRef } from 'vue'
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

export const exportCustomPrefab = ({ name, objects, logic }: CustomPrefab) => JSON.stringify({ type: 'carbon-map-prefab', version: 1, name, objects, logic: logic?.length ? logic : undefined }, null, 1)

const isVec = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v))

export function importCustomPrefab(text: string) {
  let file: Partial<CustomPrefab> & { type?: string }
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('This file isn’t a custom prefab.')
  }
  const isFine = file.type === 'carbon-map-prefab' && Array.isArray(file.objects) && file.objects.every((x) => Number.isInteger(x.prefab) && isVec(x.position) && isVec(x.rotation) && isVec(x.scale))
  if (!isFine) throw new Error('This file isn’t a custom prefab.')
  addCustomPrefab({ name: String(file.name || 'Prefab').slice(0, 60), objects: file.objects!.map(({ prefab, category, position, rotation, scale, isScaled }) => ({ prefab, category: String(category ?? 'Decor'), position, rotation, scale, isScaled: isScaled === true || undefined })), logic: readLogic(file.logic, file.objects!.length) })
}
