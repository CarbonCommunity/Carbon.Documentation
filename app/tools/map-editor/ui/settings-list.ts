import { FLY_SPEEDS, FLYING } from '../../control-panel/map3d/render/fly-motion'
import { asksForCalm, FRAME_GOALS, isQuality, type MapSettings, QUALITY, walkingDefaults } from '../../control-panel/map3d/settings'
import { soundSettings } from '../../sound'
import type { Workspace } from './workspace'

interface Named {
  label: string
  title?: string
  /** What else people may look for it with. */
  words?: string
  isOff?: () => boolean
}
export interface RangeSetting extends Named {
  kind: 'range'
  min: number
  max: number
  step?: number
  scale?: number
  unit?: string
  get: () => number
  set: (value: number) => void
}
export interface SwitchSetting extends Named {
  kind: 'switch'
  get: () => boolean
  set: (value: boolean) => void
}
export interface ListSetting extends Named {
  kind: 'list'
  options: { name: string; value: number }[]
  get: () => number
  set: (value: number) => void
}
/** Next to each other, with one of them on. The label is only for the search and for screen readers. */
export interface ChoiceSetting extends Named {
  kind: 'choice'
  options: { name: string; title?: string; isOn: () => boolean; run: () => void }[]
}
export type Setting = RangeSetting | SwitchSetting | ListSetting | ChoiceSetting

export interface SettingSection {
  title?: string
  settings: Setting[]
  note?: () => string
}
export interface SettingGroup {
  title: string
  sections: SettingSection[]
  reset?: { name: string; isOff: () => boolean; run: () => void }
}

type Kept<T, V> = { [K in keyof T]: T[K] extends V ? K : never }[keyof T]

const range = <T, K extends Kept<T, number>>(of: T, key: K, label: string, more: Omit<RangeSetting, 'kind' | 'label' | 'get' | 'set'>): RangeSetting => ({ kind: 'range', label, get: () => of[key] as number, set: (value) => (of[key] = value as T[K]), ...more })
const toggle = <T, K extends Kept<T, boolean>>(of: T, key: K, label: string, more: Partial<Named> = {}): SwitchSetting => ({ kind: 'switch', label, get: () => of[key] as boolean, set: (value) => (of[key] = value as T[K]), ...more })
const PERCENT = { step: 0.05, scale: 100, unit: '%' }

function reset(graphics: MapSettings, name: string, defaults: () => Partial<MapSettings>) {
  const isOff = () => Object.entries(defaults()).every(([key, value]) => graphics[key as keyof MapSettings] === value)
  return { name, isOff, run: () => void Object.assign(graphics, defaults()) }
}

export const flying = (graphics: MapSettings): SettingGroup => ({
  title: 'Flying',
  reset: reset(graphics, 'Reset flying', () => FLYING),
  sections: [
    { title: 'Speed', settings: [
      range(graphics, 'flySpeed', 'Speed', { title: 'The wheel changes it too, while you hold the right button', words: 'camera', min: FLY_SPEEDS.min, max: FLY_SPEEDS.max, unit: 'm/s' }),
      range(graphics, 'flyBoost', 'With Shift', { title: 'This many times as fast', words: 'camera boost sprint', min: 1, max: 20, step: 0.5, unit: '× as fast' }),
      range(graphics, 'flyEase', 'Ease', { title: 'How long it takes to get to its speed and to stop. At 0 it does both at once', words: 'camera smooth acceleration', min: 0, max: 1.5, step: 0.05, unit: 's' }),
    ] },
    { title: 'The longer you fly', settings: [
      range(graphics, 'flyGrowth', 'Speeds up', { title: 'How much faster it gets each second, until you let go of the keys', words: 'camera acceleration', min: 0, max: 2, step: 0.05, scale: 100, unit: '% a second' }),
      range(graphics, 'flyGrowthMost', 'At most', { title: 'It gets no faster than this many times your speed', words: 'camera limit', isOff: () => !graphics.flyGrowth, min: 2, max: 50, unit: '× as fast' }),
    ] },
    { title: 'Mouse', settings: [
      range(graphics, 'flyLook', 'Mouse speed', { words: 'camera sensitivity', min: 0.1, max: 3, ...PERCENT }),
      range(graphics, 'zoomSpeed', 'Zoom speed', { words: 'camera wheel scroll', min: 0.1, max: 3, ...PERCENT }),
      toggle(graphics, 'flyInvert', 'Invert up and down', { words: 'camera y axis' }),
    ] },
    { title: 'View', settings: [range(graphics, 'flyFov', 'Field of view', { words: 'camera fov', min: 30, max: 100, unit: '°' })] },
  ],
})

export const walking = (graphics: MapSettings): SettingGroup => ({
  title: 'Walking',
  reset: reset(graphics, 'Reset walking', walkingDefaults),
  sections: [
    { title: 'Speed', settings: [
      range(graphics, 'walkSpeed', 'Walk and run', { title: '100% is as fast as in Rust', min: 0.5, max: 3, ...PERCENT }),
      range(graphics, 'noclipSpeed', 'Noclip', { title: 'Flying through anything with O. Shift is 5 times as fast', min: 1, max: 100, unit: 'm/s' }),
    ] },
    { title: 'Mouse', settings: [
      range(graphics, 'lookSpeed', 'Mouse speed', { words: 'camera sensitivity', min: 0.1, max: 3, ...PERCENT }),
      toggle(graphics, 'walkInvert', 'Invert up and down', { words: 'camera y axis' }),
    ] },
    { title: 'View', note: () => (asksForCalm() && !graphics.headMotion ? 'Your computer asks for less motion, so this starts at 0%.' : ''), settings: [
      range(graphics, 'walkFov', 'Field of view', { words: 'camera fov', min: 60, max: 90, unit: '°' }),
      range(graphics, 'headMotion', 'Head movement', { title: '100% is as much as in Rust', words: 'camera bob', min: 0, max: 2, ...PERCENT }),
    ] },
  ],
})

/** All there is to set, in the order it is shown. `other` is the map that goes by the same settings. The fog is each one's own. */
export const settingGroups = ({ graphics, view }: { graphics: MapSettings; view: { fog: number } }, workspace: Workspace, other: string): SettingGroup[] => [
  { title: 'Graphics', sections: [
    { note: () => `Lower it if the map stutters. ${other} uses the same settings for graphics, sound and the camera, except for the fog.`, settings: [
      { kind: 'choice', label: 'Quality', words: `lag stutter fps performance ${QUALITY.map((x) => x.name).join(' ')}`, options: QUALITY.map(({ name, values }) => ({ name, isOn: () => isQuality(graphics, values), run: () => void Object.assign(graphics, values) })) },
    ] },
    { title: 'Effects', settings: [
      toggle(graphics, 'shadows', 'Shadows'),
      toggle(graphics, 'grass', 'Grass'),
      toggle(graphics, 'postProcessing', 'Glow and color grading', { words: 'bloom post processing' }),
      toggle(graphics, 'temporalSmoothing', 'Extra smooth edges', { words: 'taa anti aliasing antialiasing' }),
      toggle(graphics, 'clouds', 'Volumetric clouds', { words: 'sky' }),
      toggle(graphics, 'volumetricFog', 'Light through fog', { words: 'volumetric god rays' }),
      toggle(graphics, 'environmentVolumes', 'Dark tunnels and rooms', { words: 'caves light' }),
    ] },
    { title: 'Detail', settings: [
      range(view, 'fog', 'Fog', { words: 'haze', min: 0, max: 2, ...PERCENT }),
      range(graphics, 'detail', 'Object detail', { words: 'lod', min: 0.4, max: 2.5, step: 0.1, scale: 100, unit: '%' }),
      range(graphics, 'viewDistance', 'Objects up to', { words: 'draw view distance far', min: 500, max: 8000, step: 250, scale: 0.001, unit: 'km' }),
      { kind: 'list', label: 'Texture size', words: 'sharp resolution', options: [256, 512, 1024, 2048].map((value) => ({ name: `${value} px`, value })), get: () => graphics.textureSize, set: (value) => (graphics.textureSize = value) },
    ] },
  ] },
  { title: 'Keep it smooth', sections: [
    { note: () => 'When your computer can’t keep up, what only shows a few pixels far away goes first, then small things, or the 3D picture gets a little less sharp, for as long as it takes.', settings: [
      { kind: 'choice', label: 'Frames a second', words: 'fps frame rate performance lag stutter limit', options: FRAME_GOALS.map((x) => ({ name: x.name, title: x.value === 0 ? 'Always as sharp as it can be' : x.value > 200 ? 'As many frames a second as your screen shows' : `At least ${x.value} frames a second, if the graphics card can`, isOn: () => graphics.frameGoal === x.value, run: () => void (graphics.frameGoal = x.value) })) },
    ] },
    { settings: [
      { kind: 'switch', label: 'Fit between the panels', title: 'The map ends where the panels begin, instead of going on below them. There is less to draw', words: 'viewport visible area transparent blur performance fps', get: () => workspace.isFitted.value, set: (value) => (workspace.isFitted.value = value) },
    ] },
  ] },
  flying(graphics),
  walking(graphics),
  { title: 'Sound', sections: [{ settings: [
    toggle(soundSettings, 'isOn', 'Sounds while you walk', { words: 'audio mute footsteps' }),
    range(soundSettings, 'volume', 'Volume', { words: 'audio loud', min: 0, max: 1, ...PERCENT }),
  ] }] },
]

/** Those with all of the words, in what they are called, what they are about or what they belong to. */
export function findSettings(groups: SettingGroup[], query: string): SettingGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return groups
  return groups.flatMap((group) => {
    const sections = group.sections.flatMap((section) => {
      const settings = section.settings.filter((x) => {
        const text = [group.title, section.title, x.label, x.title, x.words].join(' ').toLowerCase()
        return words.every((word) => text.includes(word))
      })
      return settings.length ? [{ title: section.title, settings }] : []
    })
    return sections.length ? [{ title: group.title, sections }] : []
  })
}
