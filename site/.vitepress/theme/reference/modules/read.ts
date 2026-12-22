import configJson from '../../../../../data/config.json'
import hooksJson from '../../../../../data/hooks.json'
import modulesJson from '../../../../../data/modules.json'
import webPanelJson from '../../../../../data/webpanel-config.json'
import { moduleTitle } from '../../lib/modules'
import { api, fullName, linksIn, repository } from '../api/read'
import type { Member } from '../api/types'
import { settingsReader, type RawSetting } from './settings'
import type { JsonObject, ModuleDetails, ModuleSummary, Setting, SettingsFile } from './types'

// Runs in Node, for the pages and the data loaders. Never import this from a component.

/** One entry of data/modules.json. */
interface RawModule {
  name: string
  type: string
  slug: string
  assembly: string
  version: string | null
  summary: string | null
  remarks: string | null
  enabledByDefault: boolean
  forceEnabled: boolean
  marksModded: boolean
  inMinimal: boolean
  configPath: string
  dataPath: string | null
  config: RawSetting[] | null
  permissions: { name: string; setting: string | null }[]
  commands: { name: string; kind: 'chat' | 'console' | 'both' | 'variable'; setting?: string; help: string | null; auth?: number }[]
  hooks: string[]
  api: Member[]
  file: string
  line: number
}

interface RawHook {
  name: string
  summary?: string
  target: string
  flags?: number
  carbonOnly?: boolean
}

const modules = modulesJson as unknown as RawModule[]
const readSettings = settingsReader(api)

/** HookFlags.Static and HookFlags.MetadataOnly: Carbon's own code fires these. */
const BUILT_IN = 1 | 16

/** Carbon's own code too, but only the Oxide package makes the game call it. */
const CALLED_BY_OXIDE = /^Carbon\.Core\.CorePlugin\.IOn(UserApprove|PlayerConnected|PlayerBanned|BasePlayerAttacked|CupboardAuthorize|ServerCommand|ServerShutdown)$/

/** Every hook these are made of comes with the Oxide package. */
const NEEDS_OXIDE = new Set(['GatherManager', 'Whitelist'])

/** Replaces remarks in Carbon's source that aren't true in every edition. The guides say it for each. */
const REMARKS: Record<string, string> = { Whitelist: 'Players with auth level 2 can always join.', Vanish: '' }

const hooks = new Map<string, { summary: string; isOxide: boolean; target: string }>()
for (const hook of hooksJson as RawHook[]) {
  const isOxide = !hook.carbonOnly && (((hook.flags ?? 0) & BUILT_IN) === 0 || CALLED_BY_OXIDE.test(hook.target))
  const known = hooks.get(hook.name)
  if (known) known.isOxide &&= isOxide
  else hooks.set(hook.name, { summary: hook.summary ?? '', isOxide, target: hook.target })
}

const defaultsOf = (settings: Setting[]): JsonObject => Object.fromEntries(settings.map((x) => [x.key, x.default]))

function fileOf(module: RawModule): SettingsFile | null {
  const settings = readSettings(module.config ?? [], module.name)
  if (settings.length === 0) return null
  return {
    path: module.configPath,
    reload: `c.reloadmodule ${module.name}`,
    root: 'Config',
    isSwitchable: !module.forceEnabled,
    default: { Enabled: module.enabledByDefault || module.forceEnabled, Config: defaultsOf(settings) },
    settings,
  }
}

function configFile(): SettingsFile {
  const settings = readSettings(configJson as unknown as RawSetting[], 'config')
  return { path: 'carbon/config.json', reload: 'c.loadconfig', default: defaultsOf(settings), settings }
}

function webPanelFile(): SettingsFile {
  const settings = readSettings(webPanelJson as unknown as RawSetting[], 'webpanel')
  const accounts = settings.find((x) => x.key === 'WebAccounts')
  // The first account may do everything: "new Permissions(true)".
  if (accounts) {
    accounts.default = (accounts.default as JsonObject[]).map((account) => ({ ...account, Permissions: Object.fromEntries(Object.keys(account.Permissions as JsonObject).map((key) => [key, true])) }))
  }
  return { path: 'carbon/config.webpanel.json', reload: 'c.webpanel.loadcfg', default: defaultsOf(settings), settings }
}

export const summaries: ModuleSummary[] = modules.map((module) => ({
  name: module.name,
  title: moduleTitle(module.name),
  slug: module.slug,
  summary: module.summary,
  state: module.forceEnabled ? 'always' : module.enabledByDefault ? 'on' : 'off',
  marksModded: module.marksModded,
  inMinimal: module.inMinimal,
  worksOnVanilla: !NEEDS_OXIDE.has(module.name),
}))

export function settingsFiles(): Record<string, SettingsFile> {
  const files: Record<string, SettingsFile> = { config: configFile(), webpanel: webPanelFile() }
  for (const module of modules) {
    const file = fileOf(module)
    if (file) files[module.slug] = file
  }
  return files
}

/** The description of the setting at "Ban.Permission", or of the group it is in. */
function describe(module: RawModule, path?: string | null) {
  let fields = module.config ?? []
  let summary: string | undefined
  for (const key of path?.split('.') ?? []) {
    const field = fields.find((x) => x.key === key)
    summary = field?.summary ?? summary
    fields = field?.fields ?? []
  }
  return summary
}

export function detailsOf(module: RawModule, index: number): ModuleDetails {
  const type = api.find((x) => fullName(x) === module.type)
  const listening = module.hooks.filter((name) => hooks.has(name))
  return {
    ...summaries[index],
    remarks: REMARKS[module.name] ?? module.remarks,
    version: module.version,
    type: module.type,
    typeSlug: type?.slug ?? null,
    file: fileOf(module),
    dataPath: module.dataPath,
    permissions: module.permissions.map(({ name, setting }) => ({ name, summary: describe(module, setting) })),
    commands: module.commands.map(({ name, kind, setting, help, auth }) => {
      // "Ban.Command" and "Ban.Permission" are the two halves of one command.
      const group = setting?.includes('.') && setting.slice(0, setting.lastIndexOf('.'))
      const permission = group && module.permissions.find((x) => x.setting?.startsWith(`${group}.`))
      return { name, kind, help: help ?? describe(module, setting), auth, ...(permission && { permission: permission.name }) }
    }),
    hooks: listening.map((name) => ({ name, summary: hooks.get(name)!.summary })),
    oxideHooks: listening.filter((name) => hooks.get(name)!.isOxide),
    calls: [...hooks].filter(([, hook]) => new RegExp(`^${module.type.replaceAll('.', '\\.')}[.+]`).test(hook.target)).map(([name, hook]) => ({ name, summary: hook.summary })),
    api: module.api.map(({ file, ...member }) => ({ ...member, ...(file !== module.file && { file }) })),
    links: type ? linksIn(module.api.map((x) => x.signature), type) : {},
    source: `${module.file}#L${module.line}`,
    repository,
  }
}

export const allDetails = () => modules.map(detailsOf)
