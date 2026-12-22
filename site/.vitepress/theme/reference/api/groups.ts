import type { ApiType } from './types'

export interface Group {
  id: string
  title: string
  text: string
}

export const GROUPS: Group[] = [
  { id: 'plugins', title: 'Write a plugin', text: 'What your plugin builds on, its attributes, commands and timers.' },
  { id: 'players', title: 'Players and permissions', text: 'Find players, check what they may do and talk to them in their language.' },
  { id: 'interfaces', title: 'Interfaces', text: 'Draw on a player’s screen: LUI, CUI and the elements they are made of.' },
  { id: 'storage', title: 'Store and connect', text: 'Files, databases, secrets, web requests and links between servers.' },
  { id: 'hooks', title: 'Hooks and patches', text: 'Call hooks, declare new ones and patch the game.' },
  { id: 'modules', title: 'Modules', text: 'The modules that ship with Carbon and the base for your own.' },
  { id: 'helpers', title: 'Helpers', text: 'Extension methods and small utilities.' },
  { id: 'internals', title: 'Inside Carbon', text: 'How Carbon loads, compiles and updates. Plugins rarely need these.' },
]

/** First match wins. A type nobody thought of lands in the last group. */
const RULES: [group: string, pattern: RegExp][] = [
  ['internals', /^(Carbon\.Compat|Oxide\.Compatibility|Newtonsoft|System\.|Carbon\.Jobs|Carbon\.Managers|Carbon\.Events|Carbon\.Test|Oxide\.Core\.Logging|Carbon\.Logging)/],
  ['internals', /^(Carbon\.WebControlPanel|Oxide\.Core\.Extensions|Oxide\.Game\.Rust\.(UMod|RustCore|RustPluginLoader)|Carbon\.Components\.(SourceCodeBank|CarbonAuto|StoredModifiers|DevDump|Analytics|ConVarSnapshots|HookMemory|Suggestions))/],
  ['modules', /^Carbon\.Modules|\.(BaseModule|IModule|IModuleConfig|IModulePackage|ModuleRegistry|EmptyModule\w+|CarbonModule\b.*)$/],
  ['interfaces', /^Oxide\.Game\.Rust\.Cui|^Carbon\.Components\.(CUI|Cui|ICui|Lui|LUI|Graphics|IComponentBank|ComponentCacheBank|ComponentConverter|JsonContext|TimerFormat)/],
  ['hooks', /^Carbon\.Hooks|^Carbon\.Hook|\.(AutoPatchAttribute.*|HookMethodAttribute|BaseHookable.*|Harmony(\..*)?|PatchedAssemblies)$|^HookMethodAttribute$|^InternalHooks/],
  ['players', /Covalence|\.(Permission\w*(\..*)?|UserData|GroupData|Lang|AccessControl|AccessAttribute|Localisation|CustomVitalManager.*|PlayerEx|ClientEntity)$|^(PermissionAttribute|GroupAttribute)$|Libraries\.(Player|Server|Rust)$|OnlinePlayers/],
  ['storage', /^Oxide\.(Core\.(Configuration|Database|MySql|SQLite)|Ext)|\.(DataFileSystem|ProtoStorage|JsonFile|Vault.*|Bridge\w*(\..*)?|WebRequests.*|RequestMethod)$/],
  ['plugins', /^Carbon\.(Plugins|Commands)|^Oxide\.(Plugins|Core\.Plugins)|^\w+Attribute$|\.(Scheduler.*|Timer.*|Plugins|OxideMod|Interface|Community|CommandLibrary|Command|InjectFieldAttribute|CarbonAutoVarAttribute)$/],
  ['helpers', /Ex$|^Carbon\.Core\.Defines$|Rust\.Libraries\.Item$|^Carbon\.(Extensions|Pooling)|^Oxide\.Core|Extension\w*$|^Carbon\.(Components|VersionNumber|Logger|Cache)|^(Hash|EncryptedValue)/],
]

export function groupOf(type: ApiType) {
  const name = type.namespace ? `${type.namespace}.${type.name}` : type.name
  return RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? 'internals'
}
