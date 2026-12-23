import type { LogLine } from '../calls'
import { FILE_KINDS, MAX_FILE_SIZE, type FileKind } from '../files'
import type { BinaryWriter } from '../protocol'
import type { Reader } from '../types'

/** The folder of the demo's server. Changes stay until the demo is left. */

type Write = (w: BinaryWriter, r: Reader) => void

interface DemoFile {
  /** The text, or the size of something that isn't text. */
  content: string | number | (() => string)
  modified: number
  kind?: FileKind
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const PLUGINS = 'carbon/plugins'
const encoder = new TextEncoder()
const json = (value: unknown) => JSON.stringify(value, null, 2)

const plugin = (title: string, author: string, version: string, description: string, body: string, using = '') => `using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using UnityEngine;
${using}
namespace Carbon.Plugins;

[Info("${title}", "${author}", "${version}")]
[Description("${description}")]
public class ${title.replaceAll(' ', '')} : CarbonPlugin
{
${body.trim().replace(/^(?=.)/gm, '\t')}
}
`

const HOMES = plugin('Homes', 'Maren', '2.3.1', 'Players can set a home and come back to it.', `
private const string PermUse = "homes.use";
private const string PermVip = "homes.vip";
private const string PermAdmin = "homes.admin";

private Configuration _config;
private Dictionary<ulong, List<Home>> _homes = new();

#region Hooks

private void Init()
{
	permission.RegisterPermission(PermUse, this);
	permission.RegisterPermission(PermVip, this);
	permission.RegisterPermission(PermAdmin, this);
	_homes = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, List<Home>>>(Name) ?? new();
}

private void OnServerInitialized()
{
	timer.Every(300f, SaveHomes);
	Puts($"Loaded {_homes.Count} players with a home");
}

private void Unload() => SaveHomes();

/// <summary>A home goes away together with the sleeping bag it was set on.</summary>
private void OnEntityKill(SleepingBag bag)
{
	if (bag == null || !_homes.TryGetValue(bag.OwnerID, out var homes))
	{
		return;
	}
	homes.RemoveAll(x => Vector3.Distance(x.Position, bag.transform.position) < 0.5f);
}

#endregion

#region Commands

[ChatCommand("home")]
private void HomeCommand(BasePlayer player, string command, string[] args)
{
	if (!permission.UserHasPermission(player.UserIDString, PermUse))
	{
		player.ChatMessage("You may not use homes.");
		return;
	}

	// Nobody gets away from a fight.
	if (player.IsHostile() || player.metabolism.bleeding.value > 0f)
	{
		player.ChatMessage(@"Not while you are in a fight. See ""/home help"".");
		return;
	}

	var name = args.Length > 0 ? args[0].ToLower() : "home";
	var home = FindHome(player.userID, name);
	if (home == null)
	{
		player.ChatMessage($"You have no home called <color=#ff5b38>{name}</color>.");
		return;
	}

	var delay = permission.UserHasPermission(player.UserIDString, PermVip) ? _config.VipDelay : _config.Delay;
	player.ChatMessage($"Going there in {delay:0} seconds.");
	timer.Once(delay, () => player.Teleport(home.Position));
}

#endregion

private Home FindHome(ulong userId, string name)
{
	return _homes.TryGetValue(userId, out var homes) ? homes.Find(x => x.Name == name) : null;
}

private void SaveHomes()
{
	Interface.Oxide.DataFileSystem.WriteObject(Name, _homes);
	Puts($"Saved {_homes.Count} homes");
}

protected override void LoadConfig()
{
	base.LoadConfig();
	_config = Config.ReadObject<Configuration>();
}

private class Home
{
	public string Name;
	public Vector3 Position;
}

private class Configuration
{
	[JsonProperty("Seconds before going home")]
	public float Delay = 15f;

	[JsonProperty("Seconds before going home, for VIPs")]
	public float VipDelay = 5f;

	[JsonProperty("Homes per player")]
	public int Limit = 3;
}
`, 'using Oxide.Core;\n')

const STARTER_KIT = plugin('Starter Kit', 'Pike', '1.4.0', 'Gives new players a set of tools.', `
private static readonly (string ShortName, int Amount)[] Kit =
[
	("stonehatchet", 1),
	("stone.pickaxe", 1),
	("bandage", 3),
	("cookedchicken", 5),
];

private void OnPlayerRespawned(BasePlayer player)
{
	if (!permission.UserHasPermission(player.UserIDString, "starterkit.use"))
	{
		return;
	}
	foreach (var (shortName, amount) in Kit)
	{
		var item = ItemManager.CreateByName(shortName, amount);
		if (item != null)
		{
			player.GiveItem(item);
		}
	}
}
`)

const NIGHT_SKIP = plugin('Night Skip', 'Maren', '1.0.6', 'Players vote to skip the night.', `
private readonly HashSet<ulong> _votes = [];
private bool _isNight;

private void OnTick()
{
	var isNight = TOD_Sky.Instance.IsNight;
	if (isNight == _isNight)
	{
		return;
	}
	_isNight = isNight;
	_votes.Clear();
	if (isNight)
	{
		Server.Broadcast("It gets dark. Type <b>/skip</b> to vote for the day.");
	}
}

[ChatCommand("skip")]
private void SkipCommand(BasePlayer player)
{
	if (!_isNight || !_votes.Add(player.userID))
	{
		return;
	}
	var needed = Mathf.CeilToInt(BasePlayer.activePlayerList.Count * 0.5f);
	if (_votes.Count < needed)
	{
		Server.Broadcast($"{_votes.Count} of {needed} want the day.");
		return;
	}
	TOD_Sky.Instance.Cycle.Hour = 8f;
}
`)

const LOOT_TABLES = plugin('Loot Tables', 'Osric', '4.1.2', 'Changes what crates and barrels hold.', `
private Dictionary<string, List<LootEntry>> _tables;

private void OnServerInitialized()
{
	_tables = Config.ReadObject<Dictionary<string, List<LootEntry>>>();
	var count = 0;
	foreach (var entity in BaseNetworkable.serverEntities)
	{
		if (entity is LootContainer container && Fill(container))
		{
			count++;
		}
	}
	Puts($"Refilled {count} crates");
}

private object OnLootSpawn(LootContainer container)
{
	return Fill(container) ? true : null;
}

private bool Fill(LootContainer container)
{
	if (!_tables.TryGetValue(container.ShortPrefabName, out var entries))
	{
		return false;
	}
	container.inventory.Clear();
	foreach (var entry in entries)
	{
		if (UnityEngine.Random.value <= entry.Chance)
		{
			ItemManager.CreateByName(entry.ShortName, UnityEngine.Random.Range(entry.Min, entry.Max + 1))?.MoveToContainer(container.inventory);
		}
	}
	return true;
}

private record LootEntry(string ShortName, int Min, int Max, float Chance);
`)

const RAID_ALARM = plugin('Raid Alarm', 'Tove', '0.9.3', 'Tells the owner when their base is attacked.', `
private readonly Dictionary<ulong, float> _lastAlarm = [];
private const float Pause = 120f;

private void OnEntityDeath(BuildingBlock block, HitInfo info)
{
	// TODO: also tell the rest of the team
	var attacker = info?.InitiatorPlayer;
	if (attacker == null || attacker.userID == block.OwnerID)
	{
		return;
	}
	if (_lastAlarm.TryGetValue(block.OwnerID, out var last) && Time.realtimeSinceStartup - last < Pause)
	{
		return;
	}
	_lastAlarm[block.OwnerID] = Time.realtimeSinceStartup;
	BasePlayer.FindByID(block.OwnerID)?.ChatMessage($"Your base at {MapHelper.PositionToString(block.transform.position)} is under attack!");
}
`)

const WELCOME = plugin('Welcome', 'You', '1.0.0', 'Greets everyone who joins.', `
private void OnPlayerConnected(BasePlayer player)
{
	player.ChatMessage($"Welcome, {player.displayName}! There are {BasePlayer.activePlayerList.Count} players online.");
}
`)

/** Doesn't compile. Both mistakes can be fixed in the editor. */
const TELEPORTER = plugin('Teleporter', 'You', '0.2.0', 'Takes admins where they look.', `
private const float MaxDistance = 500f;

private Configuration _settings = new();

[ChatCommand("tp")]
private void TeleportCommand(BasePlayer player)
{
	if (!player.IsAdmin)
	{
		return;
	}
	if (!Physics.Raycast(player.eyes.HeadRay(), out var hit, MaxDistance))
	{
		player.ChatMessage("Nothing there to stand on.");
		return;
	}
	player.Telport(hit.point + Vector3.up * _config.Height);
}

private class Configuration
{
	public float Height = 0.5f;
}
`)

const MISTAKES = [
  { pattern: /\bTelport\b/, message: "'BasePlayer' does not contain a definition for 'Telport'", code: 'CS1061' },
  { pattern: /\b_config\b/, message: "The name '_config' does not exist in the current context", code: 'CS0103' },
]

const SERVER_CFG = `// Runs every time the server starts.
server.hostname "Carbon demo server"
server.description "A made-up server to look around on.\\nEverything here runs in your browser."
server.url "https://carbonmod.gg"
server.headerimage ""

server.maxplayers 100
server.worldsize 4000
server.seed 1337
server.saveinterval 300
server.tags "monthly,vanilla"

// Gameplay
decay.upkeep true
decay.scale 1
antihack.enabled true
bradley.respawndelayminutes 60
fps.limit 60
`

const START = `#!/bin/bash
# Starts the server, and starts it again when it stops.
cd "$(dirname "$0")" || exit 1
source ./carbon/tools/environment.sh

while true; do
	./RustDedicated -batchmode -nographics \\
		+server.port 28015 \\
		+server.identity "main" \\
		-logfile "logs/$(date +%Y-%m-%d).log"
	echo "Stopped with $?. Starting again in 5 seconds."
	sleep 5
done
`

const pad = (value: number) => String(value).padStart(2, '0')
function stamp(time: number) {
  const x = new Date(time)
  return `${x.getFullYear()}.${pad(x.getMonth() + 1)}.${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}:${pad(x.getSeconds())}`
}
const LEVELS: Partial<Record<LogLine['type'], string>> = { Warning: 'WARN', Error: 'ERRO', Exception: 'ERRO' }

/** Without `logs/2026-12-22.log`, which is large to show how those open. */
function createFiles(logs: readonly LogLine[]) {
  const now = Date.now()
  const texts: Record<string, DemoFile['content']> = {
    'start.sh': START,
    'server/main/cfg/server.cfg': SERVER_CFG,
    'server/main/cfg/users.cfg': 'ownerid 76561198000000001 "You" "owner"\nmoderatorid 76561198000000002 "Mia" "chat and signs"\n',
    'server/main/cfg/bans.cfg': 'banid 76561198000000099 "Longshanks" "aimbot" -1\n',
    'server/main/cfg/serverauto.cfg': 'ai.think "True"\nchat.enabled "True"\nserver.official "False"\nserver.pve "False"\nstability.strikes "10"\n',
    'carbon/config.json': json({ Enabled: true, Version: '3.0.0', Watchers: { ScriptWatchers: true, ScriptWatcherOption: 0 }, Logging: { LogFileMode: 2, LogVerbosity: 0, ReducedLogging: false }, Compiler: { UnloadOnFailure: false, ConditionalCompilationSymbols: ['CARBON'] }, Misc: { ShowConsoleInfo: true } }),
    'carbon/configs/Homes.json': json({ 'Seconds before going home': 15, 'Seconds before going home, for VIPs': 5, 'Homes per player': 3 }),
    'carbon/configs/LootTables.json': json({ crate_normal: [{ ShortName: 'scrap', Min: 5, Max: 12, Chance: 1 }, { ShortName: 'metalpipe', Min: 1, Max: 2, Chance: 0.35 }, { ShortName: 'roadsigns', Min: 1, Max: 3, Chance: 0.2 }], 'loot-barrel-1': [{ ShortName: 'scrap', Min: 2, Max: 2, Chance: 1 }, { ShortName: 'rope', Min: 1, Max: 2, Chance: 0.25 }] }),
    'carbon/data/Homes.json': json(Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`7656119800000${1000 + i * 37}`, [{ Name: 'home', Position: { x: i * 71 - 800, y: 12.5 + (i % 7), z: 640 - i * 43 } }]]))),
    'carbon/lang/en/Homes.json': json({ NoPermission: 'You may not use homes.', NoHome: 'You have no home called {0}.', Going: 'Going there in {0} seconds.' }),
    'carbon/logs/Carbon.Core.log': () => logs.map((x) => `[${stamp(x.time * 1000)}] [${LEVELS[x.type] ?? 'INFO'}] ${x.message}\n`).join(''),
    [`${PLUGINS}/Homes.cs`]: HOMES,
    [`${PLUGINS}/StarterKit.cs`]: STARTER_KIT,
    [`${PLUGINS}/NightSkip.cs`]: NIGHT_SKIP,
    [`${PLUGINS}/LootTables.cs`]: LOOT_TABLES,
    [`${PLUGINS}/RaidAlarm.cs`]: RAID_ALARM,
    [`${PLUGINS}/Welcome.cs`]: WELCOME,
    [`${PLUGINS}/Teleporter.cs`]: TELEPORTER,
  }
  const files = new Map<string, DemoFile>(Object.entries(texts).map(([path, content], i) => [path, { content, modified: now - (i * 7 + 3) * HOUR }]))
  const others: [path: string, size: number, kind: FileKind][] = [
    ['RustDedicated', 14_720, 'text'],
    ['UnityPlayer.so', 38_214_544, 'binary'],
    ['RustDedicated_Data/Managed/Assembly-CSharp.dll', 18_442_240, 'binary'],
    ['RustDedicated_Data/Managed/Facepunch.Network.dll', 214_016, 'binary'],
    ['server/main/player.identities.db', 319_488, 'binary'],
    ['server/main/proceduralmap.4000.1337.281.map', 41_870_112, 'binary'],
    ['server/main/proceduralmap.4000.1337.281.sav', 22_104_334, 'binary'],
    ['carbon/config.webpanel.json', 1_904, 'closed'],
    ['carbon/config.webpanel.devices.json', 822, 'closed'],
    ['carbon/managed/Carbon.dll', 96_256, 'binary'],
    ['carbon/managed/Carbon.Common.dll', 1_744_384, 'binary'],
    ['carbon/profiles/profile-2026_12_21_204114.cprf', 84_113, 'binary'],
    ['steamcmd', 0, 'link'],
  ]
  others.forEach(([path, content, kind], i) => files.set(path, { content, kind, modified: now - 5 * DAY - i * HOUR }))
  return files
}

/** About 5.6 MB, so more than opens whole. */
function largeLog() {
  const start = Date.now() - 2 * DAY
  const lines = ['Saved 21,408 ents, cache(0.01), write(0.05), disk(0.02).', '[event] assets/prefabs/npc/cargo plane/cargo_plane.prefab', 'Birchwood[76561198008021803] joined [linux/76561198008021803]', '[Loot Tables] Refilled 312 crates', 'Kestrel was killed by Rook with rifle.ak at 84m']
  return Array.from({ length: 74_000 }, (_, i) => `[${stamp(start + i * 1150)}] [${i % 97 ? 'INFO' : 'WARN'}] ${lines[(i * 7) % lines.length]}\n`).join('')
}

/** They get the file name of a plugin: one that is new or changed, and one that is gone. */
export function demoFiles(logs: readonly LogLine[], onSave: (plugin: string) => void, onRemove: (plugin: string) => void) {
  const files = createFiles(logs)
  let large = ''
  const oldLog: DemoFile = { content: () => (large ||= largeLog()), modified: Date.now() - 2 * DAY }
  files.set('logs/2026-12-21.log', oldLog)

  const textOf = ({ content }: DemoFile) => (typeof content === 'function' ? content() : typeof content === 'string' ? content : null)
  const sizeOf = (file: DemoFile) => (typeof file.content === 'number' ? file.content : encoder.encode(textOf(file)!).length)
  const timeOf = (file: DemoFile) => (file.content instanceof Function && logs.length && file !== oldLog ? logs.at(-1)!.time * 1000 : file.modified)
  const versionOf = (text: string) => String([...encoder.encode(text)].reduce((hash, x) => (Math.imul(hash, 31) + x) | 0, text.length))
  const writeFacts = (w: BinaryWriter, file: DemoFile) => {
    w.int64(BigInt(sizeOf(file)))
    w.int64(BigInt(timeOf(file)))
  }

  /** Writes what is wrong, or that nothing is. */
  function find(w: BinaryWriter, path: string) {
    const file = files.get(path)
    const problem = !file ? 'This isn\'t there anymore.' : file.kind === 'link' ? 'This is a link to somewhere else. Those don\'t open here.' : file.kind === 'closed' ? 'This file holds the keys of the panel, so it doesn\'t open here.' : typeof file.content === 'number' ? 'This isn\'t a text file.' : ''
    w.string(problem)
    return problem ? null : file!
  }

  const isInside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)
  /** Empty folders are in the list too, as something of the kind `folder`. The others follow from what is in them. */
  const isFolder = (path: string) => !path || files.get(path)?.kind === 'folder' || [...files.keys()].some((x) => x.startsWith(`${path}/`))
  const pluginsNow = () => new Set([...files.keys()].filter((x) => /^carbon\/plugins\/[^/]+\.cs$/.test(x)).map((x) => x.slice(PLUGINS.length + 1)))

  /** Why it has to stay, or can't have that name. */
  function whyNot(path: string) {
    if (files.get(path)?.kind === 'link') return 'This is a link to somewhere else. Those don\'t open here.'
    if (!files.has(path) && !isFolder(path)) return 'This isn\'t there anymore.'
    if (files.get(path)?.kind === 'closed') return 'This file holds the keys of the panel, so it stays where it is.'
    return path === 'carbon' ? 'The panel runs from this folder, so it has to stay.' : ''
  }
  function whyNotNamed(folder: string, name: string) {
    if (!isFolder(folder)) return 'This isn\'t there anymore.'
    if (!name.trim()) return 'It needs a name.'
    if (/[<>:"/\\|?*]/.test(name)) return 'A name can\'t have any of these in it: < > : " / \\ | ? *'
    if (/^ |[ .]$/.test(name)) return 'A name can\'t start with a space, or end with a space or a dot.'
    const path = folder ? `${folder}/${name}` : name
    return files.has(path) || isFolder(path) ? `There already is something called ${name} there.` : ''
  }
  /** Folders that get empty stay, and Carbon notices what happens to plugins. */
  function changeFiles(folder: string, run: () => void) {
    const before = pluginsNow()
    run()
    if (folder && !isFolder(folder)) files.set(folder, { content: 0, kind: 'folder', modified: Date.now() })
    const after = pluginsNow()
    for (const x of before) if (!after.has(x)) onRemove(x)
    for (const x of after) if (!before.has(x)) onSave(x)
  }
  const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

  const answers: Record<string, Write> = {
    FileList: (w, r) => {
      const folder = r.string()
      const start = folder ? `${folder}/` : ''
      const inside = [...files].filter(([path]) => path.startsWith(start)).map(([path, file]) => ({ parts: path.slice(start.length).split('/'), file }))
      if (!isFolder(folder)) return w.string('This isn\'t there anymore.')
      const entries = new Map(inside.map(({ parts, file }) => [parts[0], { file, isFolder: parts.length > 1 || file.kind === 'folder' }]))
      w.string('')
      w.bool(false)
      w.int32(entries.size)
      for (const [name, { file, isFolder }] of entries) {
        w.string(name)
        w.int32(FILE_KINDS.indexOf(isFolder ? 'folder' : (file.kind ?? 'text')))
        w.int64(BigInt(isFolder ? 0 : sizeOf(file)))
        w.int64(BigInt(timeOf(file)))
      }
    },
    FileState: (w, r) => {
      const file = find(w, r.string())
      if (file) writeFacts(w, file)
      else [0n, 0n].forEach((x) => w.int64(x))
    },
    FileRead: (w, r) => {
      const file = find(w, r.string())
      if (!file) return
      const text = textOf(file)!
      const isCut = sizeOf(file) > MAX_FILE_SIZE
      writeFacts(w, file)
      w.string(isCut ? '' : versionOf(text))
      w.string('UTF-8')
      w.bool(isCut)
      w.bool(!isCut)
      const tail = text.slice(-512 * 1024)
      w.string(isCut ? tail.slice(tail.indexOf('\n') + 1) : text)
    },
    FileSave: (w, r) => {
      const [path, version, isForced] = [r.string(), r.string(), r.bool()]
      r.int32()
      const text = r.string()
      const file = files.get(path)
      const before = file && textOf(file)
      const isConflict = !isForced && before != null && versionOf(before) !== version
      w.string(before == null ? 'This isn\'t there anymore.' : isConflict ? 'This file changed on the server since you opened it.' : '')
      w.bool(isConflict)
      if (before != null && !isConflict) Object.assign(file!, { content: text, modified: Date.now() })
      w.string(versionOf(text))
      writeFacts(w, file ?? { content: 0, modified: 0 })
      if (before != null && !isConflict && path.startsWith(`${PLUGINS}/`)) onSave(path.slice(PLUGINS.length + 1))
    },
    FileCreate: (w, r) => {
      const [folder, name, isNewFolder] = [r.string(), r.string(), r.bool()]
      const problem = whyNotNamed(folder, name) || (!isNewFolder && /\.(dll|exe|so|db|map|sav|zip|png|jpg)$/i.test(name) ? `Files ending in ${name.slice(name.lastIndexOf('.'))} aren't text, so they can't be made here.` : '')
      const path = folder ? `${folder}/${name}` : name
      if (!problem) changeFiles(folder, () => files.set(path, isNewFolder ? { content: 0, kind: 'folder', modified: Date.now() } : { content: '', modified: Date.now() }))
      w.string(problem)
      w.string(problem ? '' : path)
    },
    FileMove: (w, r) => {
      const [path, folder, name] = [r.string(), r.string(), r.string()]
      const to = folder ? `${folder}/${name}` : name
      const problem = whyNot(path) || (isInside(folder, path) ? 'A folder can\'t go into itself.' : to === path ? '' : whyNotNamed(folder, name))
      if (!problem && to !== path) {
        changeFiles(parentOf(path), () => {
          for (const [x, file] of [...files].filter(([x]) => isInside(x, path))) {
            files.delete(x)
            files.set(to + x.slice(path.length), file)
          }
        })
      }
      w.string(problem)
      w.string(problem ? '' : to)
    },
    FileDelete: (w, r) => {
      const path = r.string()
      const problem = whyNot(path)
      if (!problem) changeFiles(parentOf(path), () => [...files.keys()].filter((x) => isInside(x, path)).forEach((x) => files.delete(x)))
      w.string(problem)
    },
  }

  /** What the compiler says about a plugin as it is now. */
  function errorsIn(plugin: string) {
    const file = files.get(`${PLUGINS}/${plugin}`)
    const lines = (file ? (textOf(file) ?? '') : '').split(/\r?\n/)
    return MISTAKES.flatMap(({ pattern, message, code }) => {
      const line = lines.findIndex((x) => pattern.test(x))
      return line < 0 || plugin !== 'Teleporter.cs' ? [] : [{ message, code, line: line + 1, column: lines[line].search(pattern) + 1 }]
    })
  }

  return { answers, errorsIn, hasPlugin: (plugin: string) => files.has(`${PLUGINS}/${plugin}`) }
}
