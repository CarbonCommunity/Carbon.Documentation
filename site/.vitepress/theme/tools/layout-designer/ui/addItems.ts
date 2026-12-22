import { Clock, FormInput, LayoutPanelTop, RectangleHorizontal, Rows3, Square, Type, WrapText } from '@lucide/vue'
import type { ElementType } from '../model/types'
import { addElement, addTextWithBackground } from '../state/edit'
import type { MenuItem } from './menu'

export const TYPE_ICONS = { panel: Square, text: Type, button: RectangleHorizontal, input: FormInput, countdown: Clock, container: Rows3, tabs: LayoutPanelTop } satisfies Record<ElementType, unknown>

const TYPES: { type: ElementType; label: string; hint: string }[] = [
  { type: 'panel', label: 'Panel', hint: 'color or image' },
  { type: 'text', label: 'Text', hint: '' },
  { type: 'button', label: 'Button', hint: 'runs a command' },
  { type: 'input', label: 'Input', hint: 'players type' },
  { type: 'countdown', label: 'Countdown', hint: 'ticks by itself' },
  { type: 'container', label: 'Container', hint: 'lines things up' },
  { type: 'tabs', label: 'Tab view', hint: 'pages' },
]

/** What can be added inside a parent, or on the screen itself. */
export const addItems = (parentId: string | null): MenuItem[] => [
  ...TYPES.slice(0, 2).map((x) => ({ ...x, icon: TYPE_ICONS[x.type], run: () => void addElement(x.type, parentId) })),
  { label: 'Text on a panel', icon: WrapText, run: () => void addTextWithBackground(parentId) },
  ...TYPES.slice(2).map((x) => ({ ...x, icon: TYPE_ICONS[x.type], run: () => void addElement(x.type, parentId) })),
]
