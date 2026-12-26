import { BookOpen, Brush, Cable, GraduationCap, MonitorCog, Mountain, PaintBucket, Route, SlidersHorizontal } from '@lucide/vue'
import { isQuality, QUALITY } from '../../control-panel/map3d/settings'
import { soundSettings } from '../../sound'
import type { Editor, LogicTab } from '../editor'
import type { Guide } from '../guide/guide'
import { LESSONS } from '../guide/lessons'
import { BIOMES, GROUNDS, TOPOLOGIES } from '../model/layers'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { ROUTES } from '../model/routes'
import { LANDFORMS } from '../terrain/landforms'
import { LOOKS } from '../terrain/looks'
import type { Command } from './commands'

const SHAPING: [mode: Editor['sculpt']['mode'], name: string, words: string][] = [
  ['raise', 'Raise land', 'up hill mountain'], ['lower', 'Lower land', 'down dig hole valley'], ['smooth', 'Smooth land', 'soften even'], ['flatten', 'Flatten land', 'flat plateau level'],
  ['height', 'Set land to a height', 'level exact'], ['noise', 'Roughen land', 'noise bumps'], ['sharpen', 'Sharpen land', 'ridges pinch'], ['terrace', 'Cut terraces', 'steps layers'], ['shore', 'Lay a beach along the coast', 'shore sand'], ['rain', 'Let rain wash land out', 'erosion hydraulic water gullies'], ['erode', 'Let loose ground slide', 'erosion thermal slope'], ['ramp', 'Build a ramp', 'slope between'],
]
const TABS: [tab: LogicTab, name: string, words: string][] = [
  ['cargo', 'Cargo ship route', 'boat'], ['bradley', 'Bradley patrols', 'tank apc'], ['wires', 'Wires', 'electricity connect power'], ['loot', 'Loot of crates', 'items barrels'], ['shops', 'Shops', 'vending machine sell'], ['npcs', 'NPCs', 'scientist guard health outfit weapon route patrol'], ['zones', 'Zones', 'area no building pvp radiation'], ['rules', 'Rules', 'respawn damage'],
]
const SWITCHES = [
  ['shadows', 'Shadows'], ['grass', 'Grass'], ['postProcessing', 'Glow and color grading'], ['temporalSmoothing', 'Extra smooth edges'], ['clouds', 'Volumetric clouds'], ['volumetricFog', 'Light through fog'],
] as const
const PAGES: [name: string, link: string, words: string][] = [
  ['Put your map on a server', '/owners/custom-maps', 'custom levelurl upload host'], ['Install Carbon', '/owners/install', 'server'], ['Find what causes lag', '/owners/performance', 'fps slow'], ['Fix a problem with a server', '/owners/troubleshooting', 'error help'],
]

/** What the search knows besides the menus. */
export function addActions(editor: Editor, guide: Guide) {
  const paint = (layer: Editor['paint']['layer'], value?: Partial<Editor['paint']>) => {
    Object.assign(editor.paint, { layer }, value)
    editor.tool.value = 'paint'
  }
  const list: Command[] = [
    ...SHAPING.map(([mode, name, words]): Command => ({ id: `shape-${mode}`, name, kind: 'Brush', words, icon: Mountain, run: () => ((editor.sculpt.mode = mode), (editor.tool.value = 'sculpt')) })),
    ...LANDFORMS.map((x): Command => ({ id: `stamp-${x.id}`, name: `Stamp: ${x.name.toLowerCase()}`, kind: 'Brush', words: 'landform terrain shape', icon: Mountain, run: () => {
      editor.tool.value = 'sculpt'
      editor.sculpt.mode = 'stamp'
      void editor.stamp.pick(x)
    } })),
    ...LOOKS.map((x): Command => ({ id: `look-${x.id}`, name: `Paint ${x.name.toLowerCase()}`, kind: 'Place', about: x.about, words: 'ground biome topology look', icon: Brush, run: () => paint('look', { look: x.id }) })),
    ...GROUNDS.map((x): Command => ({ id: `ground-${x.name}`, name: `Paint ${x.name.toLowerCase()}`, kind: 'Ground', words: 'splat texture', icon: Brush, run: () => paint('splat', { splat: x.index }) })),
    ...BIOMES.map((x): Command => ({ id: `biome-${x.name}`, name: `Paint ${x.name.toLowerCase()} biome`, kind: 'Biome', words: 'climate', icon: Brush, run: () => paint('biome', { biome: x.index }) })),
    ...TOPOLOGIES.map((x): Command => ({ id: `topology-${x.name}`, name: `Paint ${x.name} topology`, kind: 'Topology', about: x.about, icon: Brush, run: () => paint('topology', { topology: 1 << x.index }) })),
    { id: 'paint-alpha', name: 'Cut holes into the ground', kind: 'Brush', words: 'alpha cave tunnel', icon: PaintBucket, run: () => paint('alpha') },
    { id: 'paint-water', name: 'Paint water', kind: 'Brush', words: 'lake river height', icon: PaintBucket, run: () => paint('water') },
    ...Object.entries(ROUTES).map(([kind, x]): Command => ({ id: `draw-${kind}`, name: `Draw a ${x.label.toLowerCase()}`, kind: 'Roads', about: x.about, words: 'path line street tracks', icon: Route, run: () => {
      editor.tool.value = 'paths'
      Object.assign(editor.route, { kind, key: null, isDrawing: true })
    } })),
    ...TABS.filter(([tab]) => HAS_NEXT_CARBON || (tab !== 'npcs' && tab !== 'zones')).map(([tab, name, words]): Command => ({ id: `logic-${tab}`, name, kind: 'Logic', words, icon: Cable, run: () => ((editor.tool.value = 'logic'), Object.assign(editor.logic, { tab, key: null })) })),
    ...QUALITY.map(({ name, values }): Command => ({ id: `quality-${name}`, name: `${name} graphics`, kind: 'Setting', words: 'quality fps lag', icon: MonitorCog, isOn: () => isQuality(editor.graphics, values), run: () => Object.assign(editor.graphics, values) })),
    ...SWITCHES.map(([key, name]): Command => ({ id: `setting-${key}`, name, kind: 'Setting', words: 'graphics', icon: SlidersHorizontal, isOn: () => editor.graphics[key], run: () => (editor.graphics[key] = !editor.graphics[key]) })),
    { id: 'setting-fog', name: 'Fog', kind: 'Setting', words: 'graphics haze weather', icon: SlidersHorizontal, isOn: () => editor.view.fog, run: () => (editor.view.fog = !editor.view.fog) },
    { id: 'setting-sound', name: 'Sounds while you walk', kind: 'Setting', words: 'audio mute volume', icon: SlidersHorizontal, isOn: () => soundSettings.isOn, run: () => (soundSettings.isOn = !soundSettings.isOn) },
    ...LESSONS.map((x): Command => ({ id: `lesson-${x.id}`, name: x.id === 'first' ? 'Tutorial: first steps' : `Show me: ${x.name.toLowerCase()}`, kind: 'Lesson', about: x.about, words: 'lesson learn how to help tour', icon: GraduationCap, run: () => guide.start(x.id) })),
    ...PAGES.map(([name, href, words]): Command => ({ id: `page-${href}`, name, kind: 'Guide', words, icon: BookOpen, href })),
  ]
  editor.commands.add(...list)
}
