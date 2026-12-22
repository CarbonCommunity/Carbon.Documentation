import type { Member } from '../api/types'

/** Text comes before boolean on purpose. Vue turns an empty text into `true` for a prop that lists them the other way round. */
export type Json = null | string | number | boolean | Json[] | { [key: string]: Json }
export type JsonObject = { [key: string]: Json }

export type SettingKind =
  | 'flag'
  | 'number'
  | 'text'
  | 'choice'
  /** Text, one item per line. */
  | 'lines'
  /** A fixed row of numbers, like the two corners of an anchor. */
  | 'numbers'
  /** Names with a value each. */
  | 'map'
  /** Items that have settings of their own. */
  | 'list'
  | 'group'
  /** Nothing better is known: edited as JSON. */
  | 'json'

export interface Setting {
  key: string
  /** Shown instead of the key when the key carries a legend, like "Mode (0=None 1=Kick 2=Rename)". */
  label?: string
  kind: SettingKind
  type: string
  summary?: string
  default: Json
  options?: { name: string; value: number }[]
  /** Settings in a group, or in each item of a list. */
  fields?: Setting[]
  /** What a map holds. */
  holds?: 'number' | 'text'
  /** Map keys Carbon puts back when they are missing from the file. */
  fixed?: string[]
  /** Whether a map takes new names. */
  isOpen?: boolean
  /** Not in Carbon Vanilla. */
  oxideOnly?: boolean
}

/** A JSON file on the server that the reader can fill in here. */
export interface SettingsFile {
  path: string
  /** The console command that makes Carbon read the file again. */
  reload: string
  /** Where the settings are inside the file. Modules keep them in "Config". */
  root?: string
  /** The module can be switched in the file. */
  isSwitchable?: boolean
  default: JsonObject
  settings: Setting[]
}

export interface ModuleSummary {
  name: string
  title: string
  slug: string
  summary: string | null
  state: 'on' | 'off' | 'always'
  marksModded: boolean
  inMinimal: boolean
  worksOnVanilla: boolean
}

export interface ModuleDetails extends ModuleSummary {
  remarks: string | null
  version: string | null
  type: string
  /** Page of the module's class in the API reference. */
  typeSlug: string | null
  file: SettingsFile | null
  dataPath: string | null
  permissions: { name: string; summary?: string }[]
  commands: { name: string; kind: 'chat' | 'console' | 'both' | 'variable'; help?: string; auth?: number; permission?: string }[]
  hooks: { name: string; summary: string }[]
  /** Hooks it needs that come with the Oxide package. */
  oxideHooks: string[]
  /** Hooks it calls on plugins. */
  calls: { name: string; summary: string }[]
  api: Member[]
  links: Record<string, string>
  source: string
  /** Start of the links to Carbon's source at the commit the data was read from. */
  repository: string
}
