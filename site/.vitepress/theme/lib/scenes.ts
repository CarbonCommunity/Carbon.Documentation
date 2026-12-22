/**
 * The blurred picture from Rust behind each page and in its panels. They are in public/scenes:
 * 960 by 540, blurred and darkened already, so text on top stays readable and the browser has no work with them.
 */
const PAGES: Record<string, string> = {
  '': 'community',
  help: 'crew',
  team: 'crew',

  owners: 'engine',
  'owners/install': 'toolbox',
  'owners/editions': 'workbenches',
  'owners/from-oxide': 'helm',
  'owners/plugins': 'storage-adapter',
  'owners/permissions': 'keypad',
  'owners/admin-panel': 'control-room',
  'owners/config': 'tech-tree',
  'owners/updates': 'forest',
  'owners/gameplay': 'cooking',
  'owners/performance': 'graphs',
  'owners/web-panel': 'operator',
  'owners/extensions': 'pipes',
  'owners/vault': 'garage-door',
  'owners/hosting': 'power-lines',
  'owners/troubleshooting': 'ruin',

  devs: 'blueprint',
  'devs/setup': 'workbenches',
  'devs/first-plugin': 'toolbox',
  'devs/plugin-anatomy': 'engine',
  'devs/editions': 'workbenches',
  'devs/recipes': 'cooking',
  'devs/hooks': 'hopper',
  'devs/harmony': 'hammer-swing',
  'devs/timers': 'electric-furnace',
  'devs/plugin-calls': 'pipes',
  'devs/commands': 'operator',
  'devs/permissions': 'keypad',
  'devs/localization': 'crew',
  'devs/cui': 'color-settings',
  'devs/lui': 'color-settings',
  'devs/vitals': 'cooking',
  'devs/client-entities': 'loot',
  'devs/config': 'tech-tree',
  'devs/data': 'wall-cabinet',
  'devs/web-requests': 'power-lines',
  'devs/vault': 'garage-door',
  'devs/bridge': 'grid',
  'devs/zip-plugins': 'wall-cabinet',
  'devs/compiler': 'furnace',
  'devs/extensions': 'storage-adapter',
  'devs/modifiers': 'silencer',
  'devs/shutdown': 'boiler-room',
  'devs/profiling': 'graphs',
  'devs/using-modules': 'silencer',
  'devs/writing-modules': 'blueprint',
  'devs/internals': 'engine',
  'devs/internals/boot': 'boiler-room',
  'devs/internals/compilation': 'furnace',
  'devs/internals/hooks': 'hopper',
  'devs/internals/writing-hooks': 'hammer',
  'devs/internals/extension-points': 'pipes',
  'devs/internals/events': 'spotlight',
  'devs/internals/ferrite': 'engine',
  'devs/internals/building': 'castle',
  'devs/internals/contributing': 'crew',

  modules: 'silencer',
  'modules/admin': 'control-room',
  'modules/admin-extensions': 'oilrig',
  'modules/auto-wipe': 'island',
  'modules/color-picker': 'color-settings',
  'modules/date-picker': 'birthday',
  'modules/file': 'wall-cabinet',
  'modules/gather-manager': 'impact',
  'modules/hammer': 'hammer',
  'modules/image-database': 'wallpaper',
  'modules/modal': 'tech-tree',
  'modules/selective-eac': 'ghost-ship',
  'modules/stack-manager': 'loot',
  'modules/vanish': 'jungle',
  'modules/whitelist': 'keypad',

  references: 'wall-cabinet',
  'references/hooks': 'hopper',
  'references/commands': 'operator',
  'references/switches': 'electric-furnace',
  'references/release-notes': 'forest',
  'references/commits': 'workbenches',
  'references/metadata': 'pipes',
  api: 'blueprint',

  tools: 'toolbox',
  'tools/control-panel': 'control-room',
  'tools/layout-designer': 'blueprint',
  'tools/profiler-panel': 'graphs',
  'tools/server-browser': 'map',
  'tools/changelog-generator': 'spotlight',
}

/** Takes the path of a page or of its file. Pages without a picture of their own use the one of their folder. */
export function sceneOf(path: string): string {
  let key = path.replace(/^\/|\.(md|html)$/g, '').replace(/(^|\/)(index)?$/, '')
  while (!(key in PAGES)) key = key.slice(0, Math.max(0, key.lastIndexOf('/')))
  return PAGES[key]
}

/** For the style of a panel with the class "scenic", which then has this picture in place of the page's. */
export const sceneStyle = (path: string) => ({ '--scene': `url(/scenes/${sceneOf(path)}.webp)` })
