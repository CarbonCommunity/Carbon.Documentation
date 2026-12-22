import { reactive } from 'vue'
import type { ViewerSettings } from './render/map-scene'

const KEY = 'carbon-map-viewer-settings'

export interface MapSettings extends ViewerSettings {
  /** Monument names on the map. */
  labels: boolean
  followServerTime: boolean
  hour: number
}

type Quality = Pick<ViewerSettings, 'shadows' | 'grass' | 'detail' | 'textureSize' | 'viewDistance' | 'postProcessing' | 'volumetricFog'>

export const QUALITY: { name: string; values: Quality }[] = [
  { name: 'Low', values: { shadows: false, grass: false, detail: 0.6, textureSize: 256, viewDistance: 1500, postProcessing: false, volumetricFog: false } },
  { name: 'Medium', values: { shadows: true, grass: true, detail: 0.8, textureSize: 512, viewDistance: 2500, postProcessing: true, volumetricFog: false } },
  { name: 'High', values: { shadows: true, grass: true, detail: 1, textureSize: 512, viewDistance: 4000, postProcessing: true, volumetricFog: true } },
  { name: 'Max', values: { shadows: true, grass: true, detail: 1.8, textureSize: 1024, viewDistance: 8000, postProcessing: true, volumetricFog: true } },
]

export const isQuality = (settings: MapSettings, values: Quality) => (Object.keys(values) as (keyof Quality)[]).every((key) => settings[key] === values[key])

/** The saved settings, or defaults that fit the device. Phones start on Low. */
export function loadSettings(): MapSettings {
  const quality = QUALITY[matchMedia('(pointer: coarse)').matches ? 0 : 2].values
  const settings: MapSettings = { ...quality, fog: 0.5, labels: true, followServerTime: true, hour: 12 }
  let saved: Record<string, unknown> = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    // Unreadable or blocked storage counts as nothing saved.
  }
  for (const [key, value] of Object.entries(settings)) {
    if (typeof saved[key] === typeof value) Object.assign(settings, { [key]: saved[key] })
  }
  return reactive(settings)
}

export function saveSettings(settings: MapSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Private windows can refuse storage. The settings then last until the page closes.
  }
}

export const viewerSettings = ({ shadows, grass, detail, textureSize, viewDistance, postProcessing, volumetricFog, fog }: MapSettings): ViewerSettings => ({
  shadows,
  grass,
  detail,
  textureSize,
  viewDistance,
  postProcessing,
  volumetricFog,
  fog,
})
