import type { Commands } from './commands'

/**
 * The list in the Keys panel. Commands with a key are added to it by themselves (see commands.ts),
 * so this only has what isn't one: the mouse, and keys the editor handles in its own way.
 */
export interface KeyGroup {
  name: string
  keys: [key: string, what: string][]
  note?: string
}

/** The keys of commands go to the group of what they are about, after the ones that are always there. */
export function withCommands(commands: Commands): KeyGroup[] {
  const out = new Map(KEY_GROUPS.map((x) => [x.name, { ...x, keys: [...x.keys] }]))
  for (const { key, kind, name, about } of commands.all.value) {
    if (!key) continue
    const group = kind === 'Tool' ? 'Tools' : kind
    if (!out.has(group)) out.set(group, { name: group, keys: [] })
    out.get(group)!.keys.push([key, about ? `${name}. ${about}` : name])
  }
  return [...out.values()]
}

export const KEY_GROUPS: KeyGroup[] = [
  { name: 'Looking around', keys: [
    ['Right button', 'Look around'], ['… and W A S D, Q E', 'Fly, down and up. Shift is faster, Ctrl much slower, the wheel sets the speed'], ['Alt + left button', 'Go around the selection'], ['Middle button, or Ctrl + Alt + left button', 'Move the view'], ['Wheel, Alt + right button', 'Zoom'], ['Arrow keys', 'Move over the map'], ['F', 'Look at the selection'], ['Home', 'See the whole map'], ['Ctrl Shift 1 to 9', 'Keep this view under a number'], ['Shift 1 to 9', 'Go back to that view'],
  ] },
  { name: 'Selecting and moving', keys: [
    ['W E R', 'Move, turn, scale'], ['Z', 'Handles at the origin or in the middle'], ['X', 'Handles along the map, along the object or on a grid'], ['Shift, Ctrl and click', 'Add to the selection, or take out of it'], ['Ctrl + drag the middle', 'Put it on the surface under the pointer'], ['Ctrl + drag a handle', 'Ten times slower, with a tenth of the steps of Snap'], ['Shift + drag the arrows', 'Pull out a copy'], ['Numbers while dragging', 'Exactly that far, or that many degrees. Esc puts it back'], ['Click again', 'What is behind it'], ['Shift + right click', 'A list of all that is under the pointer, to pick from'], ['Right click', 'What can be done here'], ['Ctrl + arrows, Page up and down', 'Move it a little'], ['J', 'Snap to the sides of other things'], ['Shift or Ctrl + wheel', 'Turn or size what you place'], ['N', 'Snap'], ['Ctrl C, X, V, D', 'Copy, cut, paste, duplicate'], ['Ctrl A', 'Select all'], ['Shift A', 'Select all like it'], ['Ctrl I', 'Select the others instead'], ['Shift P', 'Find a prefab and place it'], ['Alt H, Alt I, Alt L', 'Hide it, hide everything else, lock it. With Shift, show or unlock everything'], ['Ctrl G, Ctrl Shift G', 'Group, ungroup'], ['Ctrl B', 'Break a monument into its prefabs'], ['Del', 'Delete'], ['End', 'Drop to the ground'], ['Esc', 'Stop, or deselect'],
  ] },
  { name: 'Brushes and lines', keys: [
    ['[ ], Shift + wheel', 'Smaller and larger brush'], ['Ctrl + wheel', 'Strength of the brush, or height of a stamp'], ['S and move', 'Size to the sides, strength up and down'], ['Alt + wheel, R', 'Turn a stamp'], ['Ctrl', 'The brush does the opposite'], ['Shift', 'Smooth, with every brush for the land'], ['Alt + click', 'Pick up the ground under the pointer'], ['R', 'Turn what is about to be placed'], ['Enter, double click', 'Finish a road or route'], ['Backspace', 'Take its last point back'],
  ] },
  { name: 'The map file', keys: [['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Ctrl S', 'Save'], ['Ctrl Shift S', 'Save as'], ['Ctrl O', 'New or open']] },
  { name: 'Walking', keys: [
    ['G', 'Start and stop. The body stays there, to compare heights with'], ['W A S D', 'Walk. Shift runs, Space jumps, C crouches'], ['E', 'Open doors'], ['M', 'The map'], ['L', 'Light'], ['O', 'Fly through anything'], ['Tab', 'Change clothes'],
  ] },
  { name: 'Showing things', keys: [
    ['Tab', 'Hide the panels and bring them back, with the pointer on the map'], ['F6', 'Go on to the next panel with the keyboard'], ['F11', 'Fullscreen. Ctrl W can’t close the page then, and holding Esc leaves'], ['Ctrl K, F1', 'Search everything'], ['M', 'The whole map, as in the game. Click a place to go there'], ['Shift S', 'Map squares'], ['Shift H', 'Height lines'], ['Shift N', 'Monument names'], ['Shift W', 'Water'], ['Shift V', 'Volumes and triggers'], ['Shift D', 'Dark tunnels and rooms, or bright ones to work in'], ['H O , C', 'Hierarchy, prefabs, settings, clothes'], ['Shift M', 'Map settings'], ['K', 'The tool’s panel'], ['U', 'What is selected, below the tool’s settings'],
  ] },
]
