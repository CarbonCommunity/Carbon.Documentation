import type { Editor, ToolId } from '../editor'
import type { GridName } from '../model/grids'
import type { WindowId, Workspace } from '../ui/workspace'

/** What to do with the mouse and the keys, as a small picture. */
export interface Act {
  mouse?: 'left' | 'right' | 'wheel' | 'move'
  isDrag?: boolean
  keys?: string[]
}

/** What happened since a step began. */
export interface Since {
  /** How far the camera turned (radians), flew and walked (metres). */
  turned: number
  flown: number
  walked: number
  /** Grids a finished stroke changed. */
  grids: Set<GridName>
  /** Seconds a brush was at work, and whether Shift or Alt was down at the last press. */
  brushed: number
  hadShift: boolean
  hadAlt: boolean
  /** Objects, roads and routes that are new or were changed. */
  added: number
  changed: number
  drawn: number
  bent: number
  undone: boolean
  saved: boolean
}

export interface Scene {
  editor: Editor
  workspace: Workspace
  isWalking: boolean
  hasFiles: boolean
  since: Since
  openFiles: () => void
}

/** What to do right now. It is asked for again and again, so a step can say what is still in the way. */
export interface Ask {
  text: string
  act?: Act
  /** What to put a ring around: the first of these selectors that can be seen. */
  at?: string
  /** For when a click here is easier than explaining where to find it. */
  help?: { name: string; run: () => void }
}

export interface Step {
  title: string
  ask: (scene: Scene) => Ask
  /** From 0 to 1, where 1 is done. */
  done: (scene: Scene) => number
  /** Whether this step makes sense here. */
  fits?: (scene: Scene) => boolean
  /** What the button says that leaves it out. */
  skip?: string
}

export interface Lesson {
  id: string
  name: string
  about: string
  /** The tool it is about. */
  tool?: ToolId
  steps: Step[]
}

const yes = (is: unknown) => (is ? 1 : 0)
const button = (id: string) => `[data-guide="${id}"]`
const inWindow = (id: WindowId, selector = '') => `[data-window="${id}"] ${selector}`.trim()

/** The tool first, when another one is on. */
function using({ editor }: Scene, tool: ToolId, name: string, key: string, then: Ask): Ask {
  return editor.tool.value === tool ? then : { text: `Pick ${name} at the left, or press ${key}.`, act: { keys: [key] }, at: button(`tool-${tool}`) }
}

/** The panel first, when it is closed, folded or hidden. */
function showing({ workspace }: Scene, id: WindowId, name: string, then: Ask): Ask {
  return workspace.isSeen(id) ? then : { text: `This needs ${name}, which is closed.`, at: `${button('menu-Windows')}, ${button(id === 'prefabs' ? 'panel-prefabs' : 'menu')}`, help: { name: `Open ${name}`, run: () => workspace.open(id) } }
}

/** Drawing first, when it was stopped halfway. */
const drawing = (x: Scene, isDrawing: boolean, then: Ask): Ask => (isDrawing ? then : showing(x, 'tool', 'the tool’s panel', { text: 'Drawing was stopped. Press the green button to start again.', at: inWindow('tool', '.button.primary') }))

const isHolding = ({ editor }: Scene) => !!editor.place.path || !!editor.place.custom
const hasObjects = ({ editor }: Scene) => !!editor.document.value?.objects.size
const LAYER = inWindow('tool', '[aria-label="What to paint"]')

export const LESSONS: Lesson[] = [
  {
    id: 'first',
    name: 'First steps',
    about: 'Everything you need to make a map, done on yours.',
    steps: [
      { title: 'Look around', ask: () => ({ text: 'Hold the right mouse button on the map and move the mouse.', act: { mouse: 'right', isDrag: true } }), done: ({ since }) => since.turned / 0.9 },
      { title: 'Fly', ask: () => ({ text: 'Keep the right button down and hold W to fly ahead. A, S and D go the other ways, Shift is faster.', act: { mouse: 'right', keys: ['W', 'A', 'S', 'D'] } }), done: ({ since }) => since.flown / 220 },
      {
        title: 'Raise a hill',
        ask: (x) => using(x, 'sculpt', 'Shape', 'T', x.editor.sculpt.mode === 'raise'
          ? { text: 'Hold the left button on the land and draw slowly over it. [ and ] make the brush smaller and larger.', act: { mouse: 'left', isDrag: true } }
          : showing(x, 'tool', 'the tool’s panel', { text: 'Pick Raise.', at: inWindow('tool', '[aria-label="Brush"]') })),
        done: ({ since, editor }) => (since.grids.has('height') && editor.sculpt.mode === 'raise' && since.brushed > 0.4 ? 1 : Math.min(0.8, since.brushed)),
      },
      {
        title: 'Smooth it',
        ask: (x) => using(x, 'sculpt', 'Shape', 'T', { text: 'Hold Shift and draw over your hill. That evens out bumps with every brush here.', act: { mouse: 'left', isDrag: true, keys: ['Shift'] } }),
        done: ({ since, editor }) => yes(since.grids.has('height') && (since.hadShift || editor.sculpt.mode === 'smooth')),
      },
      {
        title: 'Paint the ground',
        ask: (x) => using(x, 'paint', 'Paint', 'B', x.editor.paint.layer === 'splat'
          ? showing(x, 'tool', 'the tool’s panel', { text: 'Pick a ground such as Rock or Snow, then draw on the map.', act: { mouse: 'left', isDrag: true }, at: inWindow('tool', '[aria-label="Ground"]') })
          : showing(x, 'tool', 'the tool’s panel', { text: 'Pick Ground.', at: LAYER })),
        done: ({ since }) => yes(since.grids.has('splat')),
      },
      {
        title: 'Open Rust’s models',
        fits: (x) => !x.hasFiles,
        skip: 'Go on without them',
        ask: (x) => ({ text: 'Monuments, buildings and trees come from the folder Rust is installed in. They are read on this computer and never uploaded.', help: { name: 'Open Rust’s folder', run: x.openFiles } }),
        done: (x) => yes(x.hasFiles),
      },
      {
        title: 'Place something',
        fits: (x) => x.hasFiles,
        ask: (x) => (isHolding(x)
          ? using(x, 'place', 'Place', 'P', { text: 'Now click on the map, as often as you like. R turns it.', act: { mouse: 'left' } })
          : showing(x, 'prefabs', 'the prefabs', { text: 'Click something in Prefabs at the bottom. Search for rock if you can’t decide.', at: inWindow('prefabs') })),
        done: ({ since }) => yes(since.added),
      },
      {
        title: 'Move it',
        fits: hasObjects,
        ask: (x) => {
          if (x.editor.tool.value !== 'select') return { text: 'Pick Select at the left, or press V.', act: { keys: ['V'] }, at: button('tool-select') }
          return x.editor.selection.value.size
            ? { text: 'Drag one of the arrows. E turns it and R makes it larger, both the same way.', act: { mouse: 'left', isDrag: true } }
            : { text: 'Click something on the map to select it.', act: { mouse: 'left' } }
        },
        done: ({ since }) => yes(since.changed),
      },
      { title: 'Take it back', ask: () => ({ text: 'Everything can be undone, hundreds of steps back. Press Ctrl Z, or the arrow at the top.', act: { keys: ['Ctrl', 'Z'] }, at: button('undo') }), done: ({ since }) => yes(since.undone) },
      {
        title: 'Walk around',
        ask: (x) => (x.isWalking ? { text: 'Look with the mouse and walk with W A S D. Shift runs, Space jumps.', act: { keys: ['W', 'A', 'S', 'D'] } } : { text: 'See it the way players will. Press G to stand on the map.', act: { keys: ['G'] }, at: button('walk') }),
        done: ({ since }) => since.walked / 7,
      },
      {
        title: 'Save',
        skip: 'I’ll save later',
        ask: (x) => (x.isWalking ? { text: 'Press G again to get back to the tools.', act: { keys: ['G'] } } : { text: 'This browser keeps your map by itself. Save writes the file your server needs.', act: { keys: ['Ctrl', 'S'] }, at: button('save') }),
        done: ({ since }) => yes(since.saved),
      },
    ],
  },
  {
    id: 'select',
    name: 'Selecting and moving',
    about: 'Handles, copies and going around things.',
    tool: 'select',
    steps: [
      { title: 'Select something', fits: hasObjects, ask: (x) => using(x, 'select', 'Select', 'V', { text: 'Click something on the map. Dragging a box selects several, Shift adds more.', act: { mouse: 'left' } }), done: ({ editor }) => yes(editor.selection.value.size) },
      { title: 'Go to it', fits: hasObjects, ask: () => ({ text: 'Press F to look at it, then hold Alt and drag to go around it.', act: { mouse: 'left', isDrag: true, keys: ['Alt'] } }), done: ({ since }) => (since.hadAlt ? since.turned / 1 : 0) },
      { title: 'Turn it', fits: hasObjects, ask: (x) => ({ text: x.editor.gizmo.value === 'turn' ? 'Drag one of the rings.' : 'Press E for the rings that turn it. W is for moving, R for the size.', act: x.editor.gizmo.value === 'turn' ? { mouse: 'left', isDrag: true } : { keys: ['E'] }, at: x.editor.gizmo.value === 'turn' ? undefined : button('handle-turn') }), done: ({ since, editor }) => yes(since.changed && editor.gizmo.value === 'turn') },
      { title: 'Make a copy', fits: hasObjects, ask: () => ({ text: 'Ctrl D makes a copy in the same place. Drag it away with W.', act: { keys: ['Ctrl', 'D'] } }), done: ({ since }) => yes(since.added) },
    ],
  },
  {
    id: 'place',
    name: 'Placing',
    about: 'One at a time, or many at once.',
    tool: 'place',
    steps: [
      { title: 'Open Rust’s models', fits: (x) => !x.hasFiles, ask: (x) => ({ text: 'What can be placed comes from the folder Rust is installed in.', help: { name: 'Open Rust’s folder', run: x.openFiles } }), done: (x) => yes(x.hasFiles) },
      { title: 'Pick a tree or a rock', fits: (x) => x.hasFiles, ask: (x) => showing(x, 'prefabs', 'the prefabs', { text: 'Click it in Prefabs at the bottom. You can also drag it onto the map right away.', at: inWindow('prefabs') }), done: (x) => yes(isHolding(x)) },
      { title: 'Place it', fits: (x) => x.hasFiles, ask: (x) => (isHolding(x) ? { text: 'Click on the map. R turns it before you do.', act: { mouse: 'left', keys: ['R'] } } : showing(x, 'prefabs', 'the prefabs', { text: 'Pick something in Prefabs first.', at: inWindow('prefabs') })), done: ({ since }) => yes(since.added) },
      {
        title: 'Scatter many',
        fits: (x) => x.hasFiles,
        ask: (x) => {
          if (!isHolding(x)) return showing(x, 'prefabs', 'the prefabs', { text: 'Pick something in Prefabs first.', at: inWindow('prefabs') })
          if (x.editor.place.isScatter) return { text: 'Hold the left button and draw. Least distance and How many decide how close they stand.', act: { mouse: 'left', isDrag: true } }
          return showing(x, 'tool', 'the tool’s panel', { text: 'Pick Scatter.', at: inWindow('tool', '[aria-label="How to place it"]') })
        },
        done: ({ since, editor }) => (editor.place.isScatter ? since.added / 5 : 0),
      },
    ],
  },
  {
    id: 'shape',
    name: 'Shaping the land',
    about: 'Flat places, slopes and rough ground.',
    tool: 'sculpt',
    steps: [
      { title: 'Lower and raise', ask: (x) => using(x, 'sculpt', 'Shape', 'T', { text: 'Hold Ctrl while you draw. The brush then does the opposite, so Raise digs.', act: { mouse: 'left', isDrag: true, keys: ['Ctrl'] } }), done: ({ since }) => yes(since.grids.has('height')) },
      {
        title: 'Make a flat place',
        ask: (x) => using(x, 'sculpt', 'Shape', 'T', x.editor.sculpt.mode === 'flatten' ? { text: 'Press where the height is right, then draw around it.', act: { mouse: 'left', isDrag: true } } : showing(x, 'tool', 'the tool’s panel', { text: 'Pick Flatten.', at: inWindow('tool', '[aria-label="Brush"]') })),
        done: ({ since, editor }) => yes(since.grids.has('height') && editor.sculpt.mode === 'flatten'),
      },
      {
        title: 'Build a ramp',
        ask: (x) => using(x, 'sculpt', 'Shape', 'T', x.editor.sculpt.mode === 'ramp' ? { text: 'Drag from the foot of a hill to its top and let go.', act: { mouse: 'left', isDrag: true } } : showing(x, 'tool', 'the tool’s panel', { text: 'Pick Ramp.', at: inWindow('tool', '[aria-label="Brush"]') })),
        done: ({ since, editor }) => yes(since.grids.has('height') && editor.sculpt.mode === 'ramp'),
      },
    ],
  },
  {
    id: 'paint',
    name: 'Painting',
    about: 'Grounds, topology and painting by rules.',
    tool: 'paint',
    steps: [
      { title: 'Paint a ground', ask: (x) => using(x, 'paint', 'Paint', 'B', x.editor.paint.layer === 'splat' ? showing(x, 'tool', 'the tool’s panel', { text: 'Pick a ground and draw on the map.', act: { mouse: 'left', isDrag: true }, at: inWindow('tool', '[aria-label="Ground"]') }) : showing(x, 'tool', 'the tool’s panel', { text: 'Pick Ground.', at: LAYER })), done: ({ since }) => yes(since.grids.has('splat')) },
      { title: 'Pick up a ground', ask: (x) => using(x, 'paint', 'Paint', 'B', { text: 'Hold Alt and click anywhere on the map. The brush takes what is there.', act: { mouse: 'left', keys: ['Alt'] } }), done: ({ since }) => yes(since.hadAlt) },
      { title: 'See the topology', ask: (x) => using(x, 'paint', 'Paint', 'B', showing(x, 'tool', 'the tool’s panel', { text: 'Pick Topology. It tells the game what a place is: a beach, a forest, a road. What spawns goes by it.', at: LAYER })), done: ({ editor }) => yes(editor.paint.layer === 'topology') },
      { title: 'Paint some', ask: (x) => using(x, 'paint', 'Paint', 'B', showing(x, 'tool', 'the tool’s panel', x.editor.paint.layer === 'topology' ? { text: 'Pick one in the list and draw it on the map. With Ctrl it goes away again.', act: { mouse: 'left', isDrag: true }, at: inWindow('tool', '[aria-label="Topology"]') } : { text: 'Pick Topology.', at: LAYER })), done: ({ since }) => yes(since.grids.has('topology')) },
      { title: 'Keep to some places', ask: (x) => using(x, 'paint', 'Paint', 'B', showing(x, 'tool', 'the tool’s panel', { text: 'Turn on Limit where. The brush then only works at the heights and slopes you set. Further down, Paint by rules does the whole map.', at: inWindow('tool') })), done: ({ editor }) => yes(editor.limits.isOn) },
    ],
  },
  {
    id: 'roads',
    name: 'Roads',
    about: 'Draw one, then change its way.',
    tool: 'paths',
    steps: [
      {
        title: 'Start a road',
        ask: (x) => using(x, 'paths', 'Roads', 'L', showing(x, 'tool', 'the tool’s panel', { text: 'Pick what it should be, then press the green button.', at: inWindow('tool', '.button.primary') })),
        done: ({ editor }) => yes(editor.route.isDrawing),
      },
      { title: 'Click its way', ask: (x) => using(x, 'paths', 'Roads', 'L', drawing(x, x.editor.route.isDrawing, { text: 'Click four places on the land. Backspace takes the last one back.', act: { mouse: 'left' } })), done: ({ editor, since }) => (since.drawn ? 1 : editor.route.points / 4) },
      { title: 'Finish it', ask: (x) => using(x, 'paths', 'Roads', 'L', drawing(x, x.editor.route.isDrawing, { text: 'Press Enter. The land underneath evens out and gets painted.', act: { keys: ['Enter'] } })), done: ({ since }) => yes(since.drawn) },
      { title: 'Bend it', ask: (x) => ({ text: x.editor.route.key === null ? 'Click the road to see its points.' : 'Drag one of its points. The land follows.', act: { mouse: 'left', isDrag: x.editor.route.key !== null } }), done: ({ since }) => yes(since.bent) },
    ],
  },
  {
    id: 'logic',
    name: 'Logic',
    about: 'A route for the cargo ship. The other tabs work alike.',
    tool: 'logic',
    steps: [
      { title: 'Open the ship’s route', ask: (x) => using(x, 'logic', 'Logic', 'I', showing(x, 'tool', 'the tool’s panel', { text: 'Pick Cargo ship. What you set up here needs a server with Carbon, others ignore it.', at: inWindow('tool', '[aria-label="What to set up"]') })), done: ({ editor }) => yes(editor.tool.value === 'logic' && editor.logic.tab === 'cargo') },
      { title: 'Start drawing', ask: (x) => using(x, 'logic', 'Logic', 'I', showing(x, 'tool', 'the tool’s panel', { text: 'Press the green button.', at: inWindow('tool', '.button.primary') })), done: ({ editor }) => yes(editor.logic.isDrawing) },
      { title: 'Click around the island', ask: (x) => using(x, 'logic', 'Logic', 'I', drawing(x, x.editor.logic.isDrawing, { text: 'Click four places on the water, well away from land. The ship is 150 m long.', act: { mouse: 'left' } })), done: ({ editor, since }) => (since.drawn ? 1 : editor.logic.points / 4) },
      { title: 'Finish it', ask: (x) => using(x, 'logic', 'Logic', 'I', drawing(x, x.editor.logic.isDrawing, { text: 'Press Enter. The end joins the start by itself.', act: { keys: ['Enter'] } })), done: ({ since }) => yes(since.drawn) },
    ],
  },
]

export const lessonFor = (tool: ToolId) => LESSONS.find((x) => x.tool === tool)
