import { readFileSync } from 'node:fs'
import { defineLoader } from 'vitepress'
import { moduleTitle } from '../../lib/modules'

export interface CommandRow {
  name: string
  kind: 'console' | 'chat' | 'both' | 'variable'
  help: string | null
  group: string
  /** The module it belongs to */
  module?: { slug: string; name: string }
  /** The module setting that renames it */
  setting?: string
  auth: number
  type?: string
  default?: string
  modded?: boolean
  inVanilla: boolean
  inMinimal: boolean
}

interface RawCommand {
  name: string
  kind: 'console' | 'chat' | 'both' | 'variable' | 'auto'
  help: string | null
  group: string
  setting?: string
  auth?: number
  type?: string
  default?: string | number
  modded?: boolean
  inVanilla: boolean
  inMinimal: boolean
}

interface RawModule {
  name: string
  slug: string
  inMinimal: boolean
  commands: RawCommand[]
}

/** The groups are named after source files. These say what is in them. */
const GROUPS: Record<string, string> = {
  Auto: 'Gameplay tweaks',
  Command: 'Finding commands',
  Conditionals: 'Compiler symbols',
  Config: 'Carbon settings',
  CUI: 'Interface and markers',
  Debugging: 'Hooks',
  DevDump: 'Carbon itself',
  Engine: 'Carbon itself',
  Extensions: 'Extensions',
  Hooks: 'Hooks',
  Languages: 'Languages',
  Markers: 'Interface and markers',
  Modules: 'Modules',
  OS: 'Files and folders',
  Permissions: 'Permissions',
  Plugin: 'Plugins',
  Profiler: 'Profiler',
  Skin: 'Skins',
  Test: 'Plugin tests',
  Vault: 'Vault',
  WebPanel: 'Web panel',
}

const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../../../../data/${name}.json`, import.meta.url), 'utf8'))

const toRow = (command: RawCommand): CommandRow => ({
  name: command.name,
  kind: command.kind === 'auto' ? 'variable' : command.kind,
  help: command.help,
  group: GROUPS[command.group] ?? command.group,
  setting: command.setting,
  auth: command.auth ?? 0,
  type: command.type,
  default: command.default === undefined ? undefined : String(command.default).replaceAll('"', ''),
  modded: command.modded || undefined,
  inVanilla: command.inVanilla,
  inMinimal: command.inMinimal,
})

declare const data: CommandRow[]
export { data }

export default defineLoader({
  watch: ['../../../../../data/{commands,modules}.json'],
  load(): CommandRow[] {
    const rows = new Map<string, CommandRow>()
    for (const command of read<RawCommand[]>('commands')) {
      // Carbon registers a few names twice. The first one is the one with a real description.
      if (!rows.has(command.name)) rows.set(command.name, toRow(command))
    }
    for (const module of read<RawModule[]>('modules')) {
      for (const command of module.commands) {
        const name = `${moduleTitle(module.name)} module`
        rows.set(command.name, { ...toRow({ ...command, group: name, inVanilla: true, inMinimal: module.inMinimal }), module: { slug: module.slug, name } })
      }
    }
    return [...rows.values()].sort((a, b) => Number(Boolean(a.module)) - Number(Boolean(b.module)) || a.name.localeCompare(b.name))
  },
})
