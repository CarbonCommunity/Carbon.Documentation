import type { KeyGroup } from '../../map-editor/ui/keys'

/** The list in the Keys panel. */
export const MOUSE_KEYS: KeyGroup[] = [
  { name: 'Looking around', keys: [
    ['Drag', 'Move the map'], ['Right button', 'Look around'], ['Alt + drag', 'Go around the middle'], ['Middle button', 'Move the view'], ['Wheel', 'Zoom to the pointer'], ['W A S D', 'Fly. Shift is faster, Ctrl with the right button much slower'], ['E, Q', 'Up and down'], ['Right button + wheel', 'Set how fast that is'], ['Home', 'See the whole map'], ['Ctrl Shift 1 to 9', 'Keep this view under a number'], ['Shift 1 to 9', 'Go back to that view'],
  ] },
  { name: 'Showing things', keys: [
    ['M', 'The whole map, as in the game. Click a place to go there'], ['Shift H', 'Height lines'], ['Shift N', 'Monument names'], ['Shift V', 'Volumes and triggers'], ['H , C ?', 'Monuments, settings, clothes, keys'], ['Tab', 'Hide the panels and bring them back, after a click on the map'], ['F, F11', 'Fill the screen'],
  ] },
  { name: 'Walking', note: 'The keys work after a click on the map. Ctrl and W together close a browser tab, so crouch with C to walk, or fill the screen first.', keys: [
    ['G', 'Start and stop. The body stays there, to compare heights with'], ['W A S D', 'Walk. Shift runs, Space jumps or swims up'], ['C, left Ctrl', 'Crouch'], ['E', 'Open doors'], ['L', 'Light'], ['O', 'Fly through anything'], ['Tab', 'Change clothes'], ['M', 'The map'], ['Esc', 'Let go of the mouse'],
  ] },
]

export const TOUCH_KEYS: KeyGroup[] = [{ name: 'Looking around', keys: [['One finger', 'Move the map'], ['Pinch', 'Zoom'], ['Twist', 'Turn']] }]

/** What the mouse and the keys do right now, for the line at the bottom. */
export function hintsFor(isWalking: boolean, isNoclip: boolean): [string, string][] {
  if (isNoclip) return [['W A S D', 'fly through anything'], ['Shift', 'faster'], ['Space', 'up'], ['C', 'slower'], ['L', 'light'], ['O', 'walk again'], ['G', 'stop walking']]
  if (isWalking) return [['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['C', 'crouch'], ['L', 'light'], ['E', 'open doors'], ['Tab', 'clothes'], ['O', 'noclip'], ['G', 'step out of the body']]
  return [['Drag', 'move the map'], ['Right button', 'look around'], ['W A S D', 'fly'], ['Wheel', 'zoom'], ['M', 'whole map'], ['G', 'walk']]
}
