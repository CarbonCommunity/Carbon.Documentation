import type { Edition } from '../lib/prefs'

export interface StarterOptions {
  name: string
  author: string
  edition: Edition
  chat: boolean
  permission: boolean
  hook: boolean
  config: boolean
  timer: boolean
}

/** A name C# and Carbon accept for the class, which is also the file name. */
export function toClassName(name: string): string {
  const words = name.match(/[A-Za-z0-9]+/g) ?? []
  const joined = words.map((word) => word[0].toUpperCase() + word.slice(1)).join('')
  if (!joined) return 'MyPlugin'
  return /^\d/.test(joined) ? `Plugin${joined}` : joined
}

const text = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const indent = (code: string) => code.replace(/^(?=.)/gm, '\t')

export function buildPlugin(options: StarterOptions): string {
  const isVanilla = options.edition === 'vanilla'
  const className = toClassName(options.name)
  const id = className.toLowerCase()
  const hasAccess = options.chat && options.permission
  const usings: string[] = []
  const members: string[] = []
  const start: string[] = []
  const unload: string[] = []

  if (options.config) {
    if (isVanilla) usings.push('System.IO', 'Carbon.Core', 'Newtonsoft.Json')
    members.push(`private Settings _settings;

private class Settings
{
	public string Greeting = "Welcome to the server!";${options.timer ? '\n\tpublic float MinutesBetweenMessages = 10f;' : ''}
}`)
    members.push(
      isVanilla
        ? `private void Init()
{
	string path = Path.Combine(Defines.GetConfigsFolder(), $"{Name}.json");
	_settings = File.Exists(path) ? JsonConvert.DeserializeObject<Settings>(File.ReadAllText(path)) : new Settings();
	File.WriteAllText(path, JsonConvert.SerializeObject(_settings, Formatting.Indented));
}`
        : `protected override void LoadDefaultConfig()
{
	_settings = new Settings();
}

protected override void LoadConfig()
{
	base.LoadConfig();
	_settings = Config.ReadObject<Settings>();
	SaveConfig();
}

protected override void SaveConfig()
{
	Config.WriteObject(_settings, true);
}`
    )
  }

  const greeting = options.config ? '_settings.Greeting' : '"Welcome to the server!"'

  if (options.timer) {
    const seconds = options.config ? '_settings.MinutesBetweenMessages * 60f' : '600f'
    if (isVanilla) {
      usings.push('Carbon.Components')
      members.unshift('private Scheduler.Delay _announcement;')
      start.push(`_announcement = Community.Runtime.Scheduler.Every(${seconds}, Announce);`)
      unload.push('_announcement?.Destroy();')
    } else {
      start.push(`timer.Every(${seconds}, Announce);`)
    }
  }

  start.push('Puts("Ready");')
  members.push(`private void OnServerInitialized(bool initial)
{
${indent(start.join('\n'))}
}`)

  if (options.timer) {
    members.push(`private void Announce()
{
	foreach (BasePlayer player in BasePlayer.activePlayerList)
	{
		player.ChatMessage(${greeting});
	}
}`)
  }

  if (options.chat) {
    const access = hasAccess ? `, ${isVanilla ? 'Access' : 'Permission'}("${id}.use")` : ''
    members.push(`[ChatCommand("${id}")${access}]
private void ${className}Command(BasePlayer player, string command, string[] args)
{
	player.ChatMessage($"Hello, {player.displayName}!");
}`)
  }

  if (options.hook) {
    if (isVanilla) {
      usings.push('HarmonyLib')
      members.push(`private void PlayerJoined(BasePlayer player)
{
	player.ChatMessage(${greeting});
}

[AutoPatch]
[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
public class JoinPatch
{
	private static void Postfix(BasePlayer __instance)
	{
		Singleton<${className}>()?.PlayerJoined(__instance);
	}
}`)
    } else {
      members.push(`private void OnPlayerConnected(BasePlayer player)
{
	player.ChatMessage(${greeting});
}`)
    }
  }

  if (unload.length) {
    members.push(`private void Unload()
{
${indent(unload.join('\n'))}
}`)
  }

  usings.sort((a, b) => Number(b.startsWith('System')) - Number(a.startsWith('System')) || a.localeCompare(b))

  return `${usings.map((name) => `using ${name};\n`).join('')}${usings.length ? '\n' : ''}namespace Carbon.Plugins;

[Info("${text(options.name.trim() || className)}", "${text(options.author.trim() || 'You')}", "1.0.0")]
public class ${className} : ${isVanilla ? 'VanillaPlugin' : 'CarbonPlugin'}
{
${members.map(indent).join('\n\n')}
}
`
}

export type TokenKind = 'comment' | 'string' | 'keyword' | 'call' | 'plain'

const TOKENS =
  /(\/\/[^\n]*)|(\$?"(?:\\.|[^"\\\n])*")|\b(using|namespace|public|private|protected|override|static|class|void|string|bool|float|int|foreach|in|new|true|null)\b|([A-Za-z_]\w*)(?=\()/g

/** Splits C# for coloring. Enough for what buildPlugin writes. */
export function colorize(code: string): { kind: TokenKind; text: string }[] {
  const parts: { kind: TokenKind; text: string }[] = []
  let at = 0
  for (const match of code.matchAll(TOKENS)) {
    if (match.index > at) parts.push({ kind: 'plain', text: code.slice(at, match.index) })
    parts.push({ kind: match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'keyword' : 'call', text: match[0] })
    at = match.index + match[0].length
  }
  parts.push({ kind: 'plain', text: code.slice(at) })
  return parts
}
