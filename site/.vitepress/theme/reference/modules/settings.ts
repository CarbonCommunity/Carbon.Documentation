import type { ApiType } from '../api/types'
import type { Json, JsonObject, Setting } from './types'

/** A setting the way data/modules.json and data/config.json describe it. */
export interface RawSetting {
  key: string
  name?: string
  type: string
  summary?: string
  default?: Json
  readOnly?: boolean
  oxideOnly?: boolean
  options?: { name: string; value: number }[]
  fields?: RawSetting[]
}

const NUMBERS = new Set(['int', 'uint', 'long', 'ulong', 'short', 'ushort', 'byte', 'sbyte', 'float', 'double', 'decimal'])

const ANCHORS = ['Upper left', 'Upper center', 'Upper right', 'Middle left', 'Middle center', 'Middle right', 'Lower left', 'Lower center', 'Lower right']

/** Enums from .NET and Unity, whose source isn't in Carbon. */
const KNOWN_ENUMS: Record<string, string[]> = {
  TextAnchor: ANCHORS,
  SearchOption: ['TopDirectoryOnly', 'AllDirectories'],
}

/** Keys set with [JsonProperty] on a class the API data describes by its C# names. */
const KNOWN_KEYS: Record<string, string> = {
  'AutoWipeModule.Wipe.Type': 'Type (0=fullwipe 1=mapwipe)',
}

/** What Carbon writes on first start where the class itself says nothing. */
const FIRST_VALUES: Record<string, Json> = {
  // StackManagerModule.PreLoadShouldSave
  'StackManager.Blacklist': ['water', 'water.salt', 'water.radioactive'],
  // Community.LoadConfig
  'config.Prefixes': [{ Value: '/', PrintToChat: false, PrintToConsole: false, SuggestionAuthLevel: 2 }],
  'config.Aliases': { carbon: 'c.version', plugins: 'c.plugins', reload: 'c.reload', load: 'c.load', unload: 'c.unload' },
  'config.Publicizer.PublicizedAssemblies': [
    'Assembly-CSharp.dll',
    'Facepunch.Console.dll',
    'Facepunch.Network.dll',
    'Facepunch.Nexus.dll',
    'Facepunch.Ping.dll',
    'Facepunch.Unity.dll',
    'Facepunch.Rcon.dll',
    'Rust.Localization.dll',
    'Rust.Clans.Local.dll',
    'Rust.FileSystem.dll',
    'Rust.Harmony.dll',
    'Rust.Global.dll',
    'Rust.Data.dll',
    'Fleck.dll',
  ],
  'config.Publicizer.PublicizerMemberIgnores': ['^HiddenValueBase$', '^HiddenValue`1$', '^Pool$'],
  'config.Compiler.ConditionalCompilationSymbols': ['CARBON', 'RUST'],
}

const isObject = (value: Json | undefined): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)

const lastName = (name: string) => name.split('.').at(-1)!

/** Turns the types and defaults read from C# into something a form can show. */
export function settingsReader(api: ApiType[]) {
  const types = new Map<string, ApiType[]>()
  for (const type of api) {
    const name = lastName(type.name)
    types.set(name, [...(types.get(name) ?? []), type])
  }

  /** Prefers the type declared next to the one that uses it. */
  function find(name: string, owner?: string): ApiType | undefined {
    const candidates = (types.get(lastName(name)) ?? []).filter((x) => x.name === name || x.name.endsWith(`.${name}`))
    const outer = owner?.split('.')[0]
    return candidates.find((x) => outer && x.name.startsWith(`${outer}.`)) ?? candidates[0]
  }

  /** The public fields of a class that has no entry of its own in the settings data. */
  function fieldsOf(type: ApiType, path: string): Setting[] {
    return (type.members ?? []).flatMap((member) => {
      const parts = member.kind === 'field' && /^public (.+) (\S+)$/.exec(member.signature)
      if (!parts || /\b(static|const)\b/.test(parts[1])) return []
      const key = KNOWN_KEYS[`${type.name}.${member.name}`] ?? member.name
      return [read({ key, name: member.name, type: parts[1].replace('readonly ', ''), summary: member.summary }, path, type.name)]
    })
  }

  function optionsOf(raw: RawSetting, declared?: ApiType) {
    if (raw.options) return raw.options
    if (declared?.kind === 'enum') return (declared.members ?? []).map((x) => ({ name: x.name, value: Number(x.signature.split('= ')[1]) }))
    return KNOWN_ENUMS[raw.type]?.map((name, value) => ({ name, value }))
  }

  function read(raw: RawSetting, path: string, owner?: string): Setting {
    const name = raw.name ?? raw.key
    const here = `${path}.${name}`
    const type = raw.type.replace(/\?$/, '')
    const base = {
      key: raw.key,
      type,
      ...(name !== raw.key && { label: name }),
      ...(raw.summary && { summary: raw.summary }),
      ...(raw.oxideOnly && { oxideOnly: true }),
    }
    const value = FIRST_VALUES[here] ?? raw.default ?? null

    if (type === 'bool') return { ...base, kind: 'flag', default: value ?? false }
    if (NUMBERS.has(type)) return { ...base, kind: 'number', default: value ?? 0 }
    if (type === 'string') return { ...base, kind: 'text', default: value }

    const element = /^(?:I?List|HashSet)<(.+)>$/.exec(type)?.[1] ?? /^(.+)\[\]$/.exec(type)?.[1]
    if (element) {
      if (element === 'string') return { ...base, kind: 'lines', default: value }
      if (NUMBERS.has(element) && Array.isArray(value) && value.length > 0) return { ...base, kind: 'numbers', default: value }
      const declared = find(element, owner)
      if (declared) {
        const fields = fieldsOf(declared, here)
        const items = Array.isArray(value) ? value.map((item) => complete(fields, isObject(item) ? item : {})) : value
        return { ...base, kind: 'list', fields, default: items }
      }
      return { ...base, kind: 'json', default: value }
    }

    const entry = /^Dictionary<(\w+), (\w+)>$/.exec(type)
    if (entry && (entry[2] === 'string' || NUMBERS.has(entry[2]))) {
      return {
        ...base,
        kind: 'map',
        holds: entry[2] === 'string' ? 'text' : 'number',
        isOpen: entry[1] === 'string',
        // Newtonsoft adds the file's entries to the ones the class starts with.
        fixed: Object.keys(isObject(raw.default) ? raw.default : {}),
        default: value ?? {},
      }
    }

    const declared = find(type, owner)
    const options = optionsOf(raw, declared)
    if (options) return { ...base, kind: 'choice', options, default: value ?? (options.some((x) => x.value === 0) ? 0 : options[0].value) }

    const fields = raw.fields?.filter((x) => !x.readOnly).map((x) => read(x, here, owner)) ?? (declared && fieldsOf(declared, here))
    if (fields) return { ...base, kind: 'group', fields, default: complete(fields, {}) }

    return { ...base, kind: 'json', default: value }
  }

  return (raw: RawSetting[], path: string) => raw.filter((x) => !x.readOnly).map((x) => read(x, path))
}

/** The values with every missing setting at its default. */
export function complete(settings: Setting[], values: JsonObject): JsonObject {
  const result = { ...values }
  for (const setting of settings) {
    const value = values[setting.key]
    if (setting.kind === 'group' && isObject(value)) result[setting.key] = complete(setting.fields!, value)
    else if (!fits(setting, value)) result[setting.key] = structuredClone(setting.default)
    else if (setting.kind === 'map') result[setting.key] = { ...Object.fromEntries(Object.entries(setting.default as JsonObject).filter(([key]) => setting.fixed!.includes(key))), ...(value as JsonObject) }
    else if (setting.kind === 'list' && value) result[setting.key] = (value as JsonObject[]).map((item) => complete(setting.fields!, item))
  }
  return result
}

/** Whether a value from the reader's own file can go in the control for this setting. */
function fits(setting: Setting, value: Json | undefined) {
  if (value === undefined) return false
  switch (setting.kind) {
    case 'flag':
      return typeof value === 'boolean'
    case 'number':
    case 'choice':
      return typeof value === 'number'
    case 'text':
      return value === null || typeof value === 'string'
    case 'lines':
      return value === null || (Array.isArray(value) && value.every((x) => typeof x === 'string'))
    case 'numbers':
      return Array.isArray(value) && value.length === (setting.default as Json[]).length && value.every((x) => typeof x === 'number')
    case 'map':
      return isObject(value) && Object.values(value).every((x) => typeof x === (setting.holds === 'number' ? 'number' : 'string'))
    case 'list':
      return value === null || (Array.isArray(value) && value.every(isObject))
    case 'group':
      return isObject(value)
    case 'json':
      return true
  }
}

export function isSame(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => isSame(x, b[i]))
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && isSame(a[key], b[key]))
  }
  return false
}

export interface JsonLine {
  text: string
  isChanged: boolean
}

/** Indented JSON, one entry per line, with the lines that differ from `base` marked. */
export function jsonLines(value: Json, base: Json | undefined): JsonLine[] {
  const lines: JsonLine[] = []

  function write(value: Json, base: Json | undefined, depth: number, prefix: string, suffix: string) {
    const indent = '  '.repeat(depth)
    const isList = Array.isArray(value)

    if ((!isList && !isObject(value)) || Object.keys(value).length === 0) {
      lines.push({ text: indent + prefix + JSON.stringify(value) + suffix, isChanged: !isSame(value, base) })
      return
    }

    const from = isList ? (Array.isArray(base) ? base : undefined) : isObject(base) ? base : undefined
    const entries = Object.entries(value)
    const isShorter = from !== undefined && Object.keys(from).some((key) => !(key in value))
    lines.push({ text: indent + prefix + (isList ? '[' : '{'), isChanged: from === undefined || isShorter })
    entries.forEach(([key, item], index) => {
      write(item, (from as JsonObject | undefined)?.[key], depth + 1, isList ? '' : `${JSON.stringify(key)}: `, index < entries.length - 1 ? ',' : '')
    })
    lines.push({ text: indent + (isList ? ']' : '}') + suffix, isChanged: from === undefined })
  }

  write(value, base, 0, '', '')
  return lines
}
