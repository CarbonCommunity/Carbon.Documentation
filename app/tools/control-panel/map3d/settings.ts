import { reactive } from 'vue'
import { FLYING, type FlySettings } from './render/fly-motion'
import type { ViewerSettings, WalkSettings } from './render/map-scene'

const KEY = 'carbon-map-viewer-settings'

export interface MapSettings extends Omit<ViewerSettings, 'fog'>, WalkSettings, FlySettings {
  /** All of it, as in the game, or none. */
  fog: boolean
  /** Monument names on the map. */
  labels: boolean
  /** The squares of the map, and height lines. */
  grid: boolean
  contours: boolean
  /** Triggers, invisible walls and volumes. */
  zones: boolean
  /** How far away those are drawn (m). */
  zoneRange: number
  followServerTime: boolean
  hour: number
}

type Quality = Pick<ViewerSettings, 'shadows' | 'grass' | 'detail' | 'textureSize' | 'viewDistance' | 'postProcessing' | 'volumetricFog' | 'temporalSmoothing' | 'clouds'>

export const QUALITY: { name: string; values: Quality }[] = [
  { name: 'Low', values: { shadows: false, grass: false, detail: 0.6, textureSize: 256, viewDistance: 1500, postProcessing: false, volumetricFog: false, temporalSmoothing: false, clouds: false } },
  { name: 'Medium', values: { shadows: true, grass: true, detail: 0.8, textureSize: 512, viewDistance: 2500, postProcessing: true, volumetricFog: false, temporalSmoothing: true, clouds: true } },
  { name: 'High', values: { shadows: true, grass: true, detail: 1, textureSize: 512, viewDistance: 4000, postProcessing: true, volumetricFog: true, temporalSmoothing: true, clouds: true } },
  { name: 'Max', values: { shadows: true, grass: true, detail: 1.8, textureSize: 1024, viewDistance: 8000, postProcessing: true, volumetricFog: true, temporalSmoothing: true, clouds: true } },
]

/** Frames a second. The last one is more than any screen shows, which means all it can. */
export const FRAME_GOALS = [
  { value: 0, name: 'Off' },
  { value: 60, name: '60' },
  { value: 120, name: '120' },
  { value: 1000, name: 'Screen' },
]

export const isQuality = (settings: MapSettings, values: Quality) => (Object.keys(values) as (keyof Quality)[]).every((key) => settings[key] === values[key])

/** People can tell their system that things moving on the screen bother them. */
export const asksForCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** On foot, as in the game. */
export const walkingDefaults = (): WalkSettings => ({ headMotion: asksForCalm() ? 0 : 1, walkFov: 70, lookSpeed: 1, walkInvert: false, walkSpeed: 1, noclipSpeed: 10 })

/** The saved settings, or defaults that fit the device. Phones start on Low. */
export function loadSettings(): MapSettings {
  const quality = QUALITY[matchMedia('(pointer: coarse)').matches ? 0 : 2].values
  const settings: MapSettings = { ...quality, frameGoal: 120, environmentVolumes: true, fog: true, labels: true, grid: false, contours: false, zones: false, zoneRange: 600, followServerTime: true, hour: 12, ...walkingDefaults(), ...FLYING }
  let saved: Record<string, unknown> = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    // Unreadable or blocked storage counts as nothing saved.
  }
  // Saved before there were such clouds: where the rest is off they stay off too.
  saved.clouds ??= saved.postProcessing
  saved.temporalSmoothing ??= saved.postProcessing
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

export const walkSettings = ({ headMotion, walkFov, lookSpeed, walkInvert, walkSpeed, noclipSpeed }: MapSettings): WalkSettings => ({ headMotion, walkFov, lookSpeed, walkInvert, walkSpeed, noclipSpeed })

export const flySettings = ({ flySpeed, flyBoost, flyGrowth, flyGrowthMost, flyEase, flyLook, flyInvert, flyFov, zoomSpeed }: MapSettings): FlySettings => ({ flySpeed, flyBoost, flyGrowth, flyGrowthMost, flyEase, flyLook, flyInvert, flyFov, zoomSpeed })

export const viewerSettings = ({ shadows, grass, detail, textureSize, viewDistance, postProcessing, volumetricFog, temporalSmoothing, clouds, environmentVolumes, fog, frameGoal }: MapSettings): ViewerSettings => ({
  shadows,
  grass,
  detail,
  textureSize,
  viewDistance,
  postProcessing,
  volumetricFog,
  temporalSmoothing,
  clouds,
  environmentVolumes,
  fog: fog ? 1 : 0,
  frameGoal,
})
