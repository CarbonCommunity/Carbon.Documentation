import { Brush, Cable, MousePointer2, Package, Route, Ruler, Shovel } from '@lucide/vue'
import type { Component } from 'vue'
import type { ToolId } from '../editor'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { desktopApp } from '../model/desktop'
import LogicPanel from './LogicPanel.vue'
import MeasurePanel from './MeasurePanel.vue'
import PaintPanel from './PaintPanel.vue'
import PathsPanel from './PathsPanel.vue'
import PlacePanel from './PlacePanel.vue'
import SculptPanel from './SculptPanel.vue'
import SelectPanel from './SelectPanel.vue'
import type { WindowId } from './workspace'

export interface Tool {
  id: ToolId
  name: string
  key: string
  about: string
  icon: Component
  /** Its settings. */
  panel: Component
}

export const TOOLS: Tool[] = [
  { id: 'select', name: 'Select', key: 'V', about: 'Select, move, turn and scale things', icon: MousePointer2, panel: SelectPanel },
  { id: 'place', name: 'Place', key: 'P', about: 'Put prefabs on the map', icon: Package, panel: PlacePanel },
  { id: 'sculpt', name: 'Shape', key: 'T', about: 'Raise, lower and smooth the land', icon: Shovel, panel: SculptPanel },
  { id: 'paint', name: 'Paint', key: 'B', about: 'Paint ground, biomes, topology and water', icon: Brush, panel: PaintPanel },
  { id: 'paths', name: 'Roads', key: 'L', about: 'Draw roads, rivers and train tracks', icon: Route, panel: PathsPanel },
  { id: 'logic', name: 'Logic', key: 'I', about: 'Ship and Bradley routes, wires, loot, shops, zones and rules', icon: Cable, panel: LogicPanel },
  { id: 'measure', name: 'Measure', key: 'D', about: 'Measure how far, how much higher and how steep', icon: Ruler, panel: MeasurePanel },
]

/** The panels, as the menu and the search name them. */
export const PANELS: { id: WindowId; name: string; key?: string }[] = [
  { id: 'objects', name: 'Hierarchy', key: 'H' },
  { id: 'prefabs', name: 'Prefabs', key: 'O' },
  { id: 'tool', name: 'Tool and selection', key: 'K' },
  { id: 'clothes', name: 'Clothes', key: 'C' },
  { id: 'check', name: 'Map check' },
  ...(HAS_NEXT_CARBON ? [{ id: 'reports' as const, name: 'Reports' }] : []),
  { id: 'map', name: 'Map settings', key: 'Shift M' },
  { id: 'graphics', name: 'Settings', key: ',' },
  { id: 'keys', name: 'Keys', key: '?' },
  { id: 'share', name: 'Share' },
  ...(desktopApp() ? [{ id: 'test' as const, name: 'Test in game' }] : []),
]
