import { stored } from './storage'

/** The parts of the toolbar that can be turned off. Everything is on unless it is stored as false. */
export const TOOLBAR_PARTS = [
  { key: 'history', label: 'Undo and redo' },
  { key: 'zoom', label: 'Zoom' },
  { key: 'aspect', label: 'Screen shape' },
  { key: 'layer', label: 'Layer' },
  { key: 'root', label: 'Root name' },
  { key: 'grid', label: 'Grid' },
  { key: 'bounds', label: 'Keep inside' },
] as const

type Part = (typeof TOOLBAR_PARTS)[number]['key']

/** The ones most people never touch start hidden for someone who hasn't chosen yet. */
const parts = stored<Partial<Record<Part, boolean>>>('carbon-layout-designer:workspace:toolbar', { layer: false, root: false, grid: false, bounds: false })

export const isPartShown = (part: Part) => parts.value[part] !== false
export const togglePart = (part: Part) => (parts.value = { ...parts.value, [part]: !isPartShown(part) })
