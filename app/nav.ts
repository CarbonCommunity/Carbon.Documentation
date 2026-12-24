import { Box, Braces, Gauge, History, Landmark, LayoutTemplate, Mountain, Package, ScrollText, Server, Shapes, SlidersHorizontal, Terminal } from '@lucide/vue'
import type { Component } from 'vue'
import type { Audience } from './lib/prefs'

export interface NavLink {
  text: string
  link: string
}

export interface NavGroup {
  text: string
  items: NavLink[]
}

const owners: NavGroup[] = [
  {
    text: 'Start here',
    items: [
      { text: 'What is Carbon?', link: '/owners/' },
      { text: 'What’s new in 3.0', link: '/carbon-3' },
      { text: 'Install Carbon', link: '/owners/install' },
      { text: 'Pick an edition', link: '/owners/editions' },
      { text: 'Move from Oxide', link: '/owners/from-oxide' },
      { text: 'Add your first plugin', link: '/owners/plugins' },
      { text: 'Give players permissions', link: '/owners/permissions' },
    ],
  },
  {
    text: 'Run your server',
    items: [
      { text: 'The admin panel', link: '/owners/admin-panel' },
      { text: 'Carbon settings', link: '/owners/config' },
      { text: 'Updates', link: '/owners/updates' },
      { text: 'Gameplay tweaks', link: '/owners/gameplay' },
      { text: 'Use your own map', link: '/owners/custom-maps' },
      { text: 'Find what causes lag', link: '/owners/performance' },
      { text: 'Manage it from a browser', link: '/owners/web-panel' },
      { text: 'Extensions and Harmony mods', link: '/owners/extensions' },
      { text: 'Keep keys in the vault', link: '/owners/vault' },
      { text: 'Hosting and Linux', link: '/owners/hosting' },
      { text: 'Fix a problem', link: '/owners/troubleshooting' },
    ],
  },
  {
    text: 'Look things up',
    items: [
      { text: 'Modules', link: '/modules/' },
      { text: 'Console commands', link: '/references/commands/' },
      { text: 'Launch switches', link: '/references/switches/' },
      { text: 'Release notes', link: '/references/release-notes/' },
      { text: 'Get help', link: '/help' },
    ],
  },
]

const developers: NavGroup[] = [
  {
    text: 'Start here',
    items: [
      { text: 'Overview', link: '/devs/' },
      { text: 'Set up your machine', link: '/devs/setup' },
      { text: 'Write your first plugin', link: '/devs/first-plugin' },
      { text: 'How a plugin works', link: '/devs/plugin-anatomy' },
      { text: 'Carbon or Vanilla plugin?', link: '/devs/editions' },
      { text: 'Recipes', link: '/devs/recipes' },
    ],
  },
  {
    text: 'React to the game',
    items: [
      { text: 'Hooks', link: '/devs/hooks' },
      { text: 'Harmony patches', link: '/devs/harmony' },
      { text: 'Timers and frames', link: '/devs/timers' },
      { text: 'Talk to other plugins', link: '/devs/plugin-calls' },
    ],
  },
  {
    text: 'Work with players',
    items: [
      { text: 'Commands', link: '/devs/commands' },
      { text: 'Permissions', link: '/devs/permissions' },
      { text: 'Translations', link: '/devs/localization' },
      { text: 'Interfaces with CUI', link: '/devs/cui' },
      { text: 'Interfaces with LUI', link: '/devs/lui' },
      { text: 'Custom vitals', link: '/devs/vitals' },
      { text: 'Client entities', link: '/devs/client-entities' },
      { text: 'Map zones', link: '/devs/map-zones' },
    ],
  },
  {
    text: 'Store and connect',
    items: [
      { text: 'Config files', link: '/devs/config' },
      { text: 'Data files', link: '/devs/data' },
      { text: 'Web requests', link: '/devs/web-requests' },
      { text: 'Vault', link: '/devs/vault' },
      { text: 'Bridge', link: '/devs/bridge' },
    ],
  },
  {
    text: 'Package and polish',
    items: [
      { text: 'Multi-file plugins', link: '/devs/zip-plugins' },
      { text: 'Compiler and references', link: '/devs/compiler' },
      { text: 'Extensions', link: '/devs/extensions' },
      { text: 'Modifiers', link: '/devs/modifiers' },
      { text: 'Clean shutdown', link: '/devs/shutdown' },
      { text: 'Debug and profile', link: '/devs/profiling' },
    ],
  },
  {
    text: 'Modules',
    items: [
      { text: 'All modules', link: '/modules/' },
      { text: 'Use modules in a plugin', link: '/devs/using-modules' },
      { text: 'Write a module', link: '/devs/writing-modules' },
    ],
  },
  {
    text: 'Inside Carbon',
    items: [
      { text: 'Architecture', link: '/devs/internals/' },
      { text: 'How Carbon boots', link: '/devs/internals/boot' },
      { text: 'From source to plugin', link: '/devs/internals/compilation' },
      { text: 'How hooks work', link: '/devs/internals/hooks' },
      { text: 'Add a hook to Carbon', link: '/devs/internals/writing-hooks' },
      { text: 'Extension points', link: '/devs/internals/extension-points' },
      { text: 'Lifecycle events', link: '/devs/internals/events' },
      { text: 'Ferrite', link: '/devs/internals/ferrite' },
      { text: 'Build from source', link: '/devs/internals/building' },
      { text: 'Test and contribute', link: '/devs/internals/contributing' },
    ],
  },
  {
    text: 'Look things up',
    items: [
      { text: 'API reference', link: '/api/' },
      { text: 'Hook list', link: '/references/hooks/' },
      { text: 'Console commands', link: '/references/commands/' },
      { text: 'Launch switches', link: '/references/switches/' },
      { text: 'Metadata API', link: '/references/metadata/' },
      { text: 'Commits', link: '/references/commits/' },
    ],
  },
]

export const sidebars: Record<Audience, NavGroup[]> = { owner: owners, developer: developers }

export const landing: Record<Audience, string> = { owner: '/owners/', developer: '/devs/' }

/** Pages covering the same subject for the other audience, so switching keeps your place. */
const pairs: [owner: string, developer: string][] = [
  ['/owners/', '/devs/'],
  ['/owners/install', '/devs/setup'],
  ['/owners/editions', '/devs/editions'],
  ['/owners/plugins', '/devs/first-plugin'],
  ['/owners/permissions', '/devs/permissions'],
  ['/owners/config', '/devs/config'],
  ['/owners/performance', '/devs/profiling'],
  ['/owners/web-panel', '/devs/bridge'],
  ['/owners/extensions', '/devs/extensions'],
  ['/owners/vault', '/devs/vault'],
  ['/owners/from-oxide', '/devs/editions'],
]

export function counterpart(path: string, audience: Audience) {
  const from = audience === 'developer' ? 0 : 1
  return pairs.find((pair) => pair[from] === path)?.[1 - from] ?? landing[audience]
}

export const tools: (NavLink & { icon: Component; summary: string })[] = [
  { text: 'Control Panel', link: '/tools/control-panel/', icon: SlidersHorizontal, summary: 'Run your server from a browser: console, players, plugins, permissions, map.' },
  { text: 'Layout Designer', link: '/tools/layout-designer/', icon: LayoutTemplate, summary: 'Draw an in-game interface and copy the C# for it.' },
  { text: 'Asset Explorer', link: '/tools/asset-explorer/', icon: Box, summary: 'Look through Rust’s prefabs, textures, sounds and sprites, and copy their paths.' },
  { text: 'Map Editor', link: '/tools/map-editor/', icon: Mountain, summary: 'Make a Rust map: shape the land, place prefabs, draw roads, wire things up.' },
  { text: 'Profiler', link: '/tools/profiler-panel/', icon: Gauge, summary: 'Open a recording and see which plugin costs you frames.' },
  { text: 'Server Browser', link: '/tools/server-browser/', icon: Server, summary: 'Look through servers running Carbon.' },
  { text: 'Changelog Generator', link: '/tools/changelog-generator/', icon: ScrollText, summary: 'Write release notes in the format Carbon uses.' },
]

export const topNav: Record<Audience, NavLink[]> = {
  owner: [
    { text: 'Guides', link: '/owners/' },
    { text: 'Modules', link: '/modules/' },
    { text: 'Commands', link: '/references/commands/' },
  ],
  developer: [
    { text: 'Guides', link: '/devs/' },
    { text: 'API', link: '/api/' },
    { text: 'Hooks', link: '/references/hooks/' },
    { text: 'Modules', link: '/modules/' },
  ],
}

export const rustlas: (NavLink & { icon: Component; summary: string })[] = [
  { text: 'Items', link: 'https://rustlas.com/public/items', icon: Package, summary: 'Shortnames, IDs, stack sizes and stats' },
  { text: 'Entities and prefabs', link: 'https://rustlas.com/public/entities', icon: Shapes, summary: 'Every prefab with its ID and components' },
  { text: 'Monuments', link: 'https://rustlas.com/public/monuments', icon: Landmark, summary: 'What spawns where' },
  { text: 'Rust commands and convars', link: 'https://rustlas.com/public/commands', icon: Terminal, summary: 'The game’s own console commands' },
  { text: 'What changed in Rust', link: 'https://rustlas.com/public/history', icon: History, summary: 'Compare two game builds' },
  { text: 'Rustlas API', link: 'https://rustlas.com/api/docs', icon: Braces, summary: 'The same data for your own scripts' },
]
