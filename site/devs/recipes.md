---
title: Recipes
description: Small complete plugins for what people ask for most. Copy one, save it, change it.
---

# Recipes

Small complete plugins to copy. Save each one under the name of its class, for example `Heal.cs`. Those based on `VanillaPlugin` run on every edition.

<RecipeList>

## Commands for players

### Heal yourself, once a minute

`/heal`. The number in `[Cooldown]` is in milliseconds.

```cs
namespace Carbon.Plugins;

[Info("Heal", "You", "1.0.0")]
public class Heal : VanillaPlugin
{
	[ChatCommand("heal"), Cooldown(60_000)]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
		player.ChatMessage("Good as new.");
	}
}
```

### Show who is online

`/players` lists the names.

```cs
using System.Linq;

namespace Carbon.Plugins;

[Info("Online", "You", "1.0.0")]
public class Online : VanillaPlugin
{
	[ChatCommand("players"), Cooldown(5_000)]
	private void PlayersCommand(BasePlayer player, string command, string[] args)
	{
		string names = string.Join(", ", BasePlayer.activePlayerList.Select(x => x.displayName));
		player.ChatMessage($"{BasePlayer.activePlayerList.Count} online: {names}");
	}
}
```

### Show my position

`/pos` prints the coordinates, handy when you need a place for a config file.

```cs
using UnityEngine;

namespace Carbon.Plugins;

[Info("Position", "You", "1.0.0")]
public class Position : VanillaPlugin
{
	[ChatCommand("pos")]
	private void PosCommand(BasePlayer player, string command, string[] args)
	{
		Vector3 position = player.transform.position;
		player.ChatMessage($"{position.x:0.0}, {position.y:0.0}, {position.z:0.0}");
	}
}
```

### Hand out a daily reward

`/daily` gives scrap once every 24 hours, and remembers it after a restart.

<For edition="carbon minimal">

```cs
using System;
using System.Collections.Generic;
using Oxide.Core;

namespace Carbon.Plugins;

[Info("Daily", "You", "1.0.0")]
public class Daily : CarbonPlugin
{
	private Dictionary<ulong, DateTime> _last;

	private void Init()
	{
		_last = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, DateTime>>(Name) ?? new();
	}

	[ChatCommand("daily")]
	private void DailyCommand(BasePlayer player, string command, string[] args)
	{
		TimeSpan left = _last.GetValueOrDefault(player.userID).AddDays(1) - DateTime.UtcNow;

		if (left > TimeSpan.Zero)
		{
			player.ChatMessage($"Come back in {left.Hours} h {left.Minutes} min.");
			return;
		}

		_last[player.userID] = DateTime.UtcNow;
		player.GiveItem(ItemManager.CreateByName("scrap", 100));
		player.ChatMessage("Here is your scrap for today.");
	}

	private void OnServerSave()
	{
		Interface.Oxide.DataFileSystem.WriteObject(Name, _last);
	}

	private void Unload()
	{
		Interface.Oxide.DataFileSystem.WriteObject(Name, _last);
	}
}
```

</For>
<For edition="vanilla">

```cs
using System;
using System.Collections.Generic;
using System.IO;
using Carbon.Core;
using Newtonsoft.Json;

namespace Carbon.Plugins;

[Info("Daily", "You", "1.0.0")]
public class Daily : VanillaPlugin
{
	private Dictionary<ulong, DateTime> _last = new();
	private string _path;

	private void Init()
	{
		_path = Path.Combine(Defines.GetDataFolder(), $"{Name}.json");

		if (File.Exists(_path))
		{
			_last = JsonConvert.DeserializeObject<Dictionary<ulong, DateTime>>(File.ReadAllText(_path)) ?? new();
		}
	}

	[ChatCommand("daily")]
	private void DailyCommand(BasePlayer player, string command, string[] args)
	{
		TimeSpan left = _last.GetValueOrDefault(player.userID).AddDays(1) - DateTime.UtcNow;

		if (left > TimeSpan.Zero)
		{
			player.ChatMessage($"Come back in {left.Hours} h {left.Minutes} min.");
			return;
		}

		_last[player.userID] = DateTime.UtcNow;
		File.WriteAllText(_path, JsonConvert.SerializeObject(_last));
		player.GiveItem(ItemManager.CreateByName("scrap", 100));
		player.ChatMessage("Here is your scrap for today.");
	}
}
```

</For>

## Commands for admins

### Teleport to a player

`/goto wolf` for moderators and owners. Part of a name is enough.

```cs
namespace Carbon.Plugins;

[Info("GoTo", "You", "1.0.0")]
public class GoTo : VanillaPlugin
{
	[ChatCommand("goto"), AuthLevel(1)]
	private void GoToCommand(BasePlayer player, string command, string[] args)
	{
		BasePlayer target = args.Length > 0 ? BasePlayer.FindAwakeOrSleeping(args[0]) : null;

		if (target == null)
		{
			player.ChatMessage("Usage: /goto <player>");
			return;
		}

		player.Teleport(target);
	}
}
```

### Give an item to everyone online

`giveall scrap 100` in the server console. Short names are on [Rustlas](https://rustlas.com/public/items).

```cs
namespace Carbon.Plugins;

[Info("GiveAll", "You", "1.0.0")]
public class GiveAll : VanillaPlugin
{
	[ConsoleCommand("giveall"), AuthLevel(2)]
	private void GiveAllCommand(ConsoleSystem.Arg arg)
	{
		string shortName = arg.GetString(0);
		int amount = arg.GetInt(1, 1);

		if (amount < 1 || ItemManager.FindItemDefinition(shortName) == null)
		{
			arg.ReplyWith("Usage: giveall <item> <amount>");
			return;
		}

		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.GiveItem(ItemManager.CreateByName(shortName, amount));
		}

		arg.ReplyWith($"Gave {amount} {shortName} to {BasePlayer.activePlayerList.Count} players.");
	}
}
```

### Spawn something in front of you

`/box` puts a wooden box where you look. The boxes disappear when the plugin unloads. Prefab paths are on [Rustlas](https://rustlas.com/public/entities).

```cs
using System.Collections.Generic;
using UnityEngine;

namespace Carbon.Plugins;

[Info("BoxSpawner", "You", "1.0.0")]
public class BoxSpawner : VanillaPlugin
{
	private const string Prefab = "assets/prefabs/deployable/woodenbox/woodbox_deployed.prefab";

	private readonly List<BaseEntity> _spawned = new();

	[ChatCommand("box"), AuthLevel(2)]
	private void BoxCommand(BasePlayer player, string command, string[] args)
	{
		if (!Physics.Raycast(player.eyes.HeadRay(), out RaycastHit hit, 10f, LayerMask.GetMask("Terrain", "World", "Construction")))
		{
			player.ChatMessage("Look at the ground, not too far away.");
			return;
		}

		BaseEntity box = GameManager.server.CreateEntity(Prefab, hit.point);
		box.Spawn();
		_spawned.Add(box);
	}

	private void Unload()
	{
		foreach (BaseEntity entity in _spawned)
		{
			if (entity.IsValid() && !entity.IsDestroyed)
			{
				entity.Kill();
			}
		}
	}
}
```

### Remove your own buildings with the hammer

Turn it on with `/remove`, then hit a wall, door or box you placed. `/remove` again turns it off.

<For edition="carbon minimal">

```cs
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("Remover", "You", "1.0.0")]
public class Remover : CarbonPlugin
{
	private readonly HashSet<ulong> _active = new();

	[ChatCommand("remove"), Permission("remover.use")]
	private void RemoveCommand(BasePlayer player, string command, string[] args)
	{
		bool isOn = _active.Add(player.userID);

		if (!isOn)
		{
			_active.Remove(player.userID);
		}

		player.ChatMessage(isOn ? "Hit something you built to remove it." : "Removing is off.");
	}

	private object OnHammerHit(BasePlayer player, HitInfo info)
	{
		if (!_active.Contains(player.userID) || info.HitEntity is not BaseCombatEntity entity || entity.OwnerID != player.userID)
		{
			return null;
		}

		entity.Kill(BaseNetworkable.DestroyMode.Gib);
		return true;
	}

	private void OnPlayerDisconnected(BasePlayer player, string reason)
	{
		_active.Remove(player.userID);
	}
}
```

</For>
<For edition="vanilla">

```cs
using System.Collections.Generic;
using HarmonyLib;

namespace Carbon.Plugins;

[Info("Remover", "You", "1.0.0")]
public class Remover : VanillaPlugin
{
	private readonly HashSet<ulong> _active = new();

	[ChatCommand("remove"), Access("remover.use")]
	private void RemoveCommand(BasePlayer player, string command, string[] args)
	{
		bool isOn = _active.Add(player.userID);

		if (!isOn)
		{
			_active.Remove(player.userID);
		}

		player.ChatMessage(isOn ? "Hit something you built to remove it." : "Removing is off.");
	}

	[AutoPatch]
	[HarmonyPatch(typeof(Hammer), nameof(Hammer.DoAttackShared))]
	public class HammerPatch
	{
		private static bool Prefix(Hammer __instance, HitInfo info)
		{
			BasePlayer player = __instance.GetOwnerPlayer();

			if (player == null || info.HitEntity is not BaseCombatEntity entity || entity.OwnerID != player.userID
				|| Singleton<Remover>()?._active.Contains(player.userID) != true)
			{
				return true;
			}

			entity.Kill(BaseNetworkable.DestroyMode.Gib);
			return false;
		}
	}
}
```

</For>

## When players join, die or respawn

### Welcome a player

<For edition="carbon minimal">

`OnPlayerSleepEnded` runs when they wake up, so the message isn't lost behind the loading screen. The list makes sure they see it once per visit.

```cs
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("Welcome", "You", "1.0.0")]
public class Welcome : CarbonPlugin
{
	private readonly HashSet<ulong> _greeted = new();

	private void OnPlayerSleepEnded(BasePlayer player)
	{
		if (_greeted.Add(player.userID))
		{
			player.ChatMessage($"Welcome, <color=#ff5b38>{player.displayName}</color>. Type /rules before you raid.");
		}
	}

	private void OnPlayerDisconnected(BasePlayer player, string reason)
	{
		_greeted.Remove(player.userID);
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("Welcome", "You", "1.0.0")]
public class Welcome : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
	public class JoinPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			__instance.ChatMessage($"Welcome, <color=#ff5b38>{__instance.displayName}</color>. Type /rules before you raid.");
		}
	}
}
```

</For>

### Tell everyone who joins and leaves

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("JoinLeave", "You", "1.0.0")]
public class JoinLeave : CarbonPlugin
{
	private void OnPlayerConnected(BasePlayer player)
	{
		server.Broadcast($"{player.displayName} joined");
	}

	private void OnPlayerDisconnected(BasePlayer player, string reason)
	{
		server.Broadcast($"{player.displayName} left ({reason})");
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("JoinLeave", "You", "1.0.0")]
public class JoinLeave : VanillaPlugin
{
	private static void Broadcast(string message)
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage(message);
		}
	}

	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
	public class JoinPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			Broadcast($"{__instance.displayName} joined");
		}
	}

	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.OnDisconnected))]
	public class LeavePatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			Broadcast($"{__instance.displayName} left");
		}
	}
}
```

</For>

### Give a kit on every respawn

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("SpawnKit", "You", "1.0.0")]
public class SpawnKit : CarbonPlugin
{
	private void OnPlayerRespawned(BasePlayer player)
	{
		player.GiveItem(ItemManager.CreateByName("stone.pickaxe"));
		player.GiveItem(ItemManager.CreateByName("bandage", 3));
		player.GiveItem(ItemManager.CreateByName("apple", 5));
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("SpawnKit", "You", "1.0.0")]
public class SpawnKit : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.RespawnAt))]
	public class RespawnPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			__instance.GiveItem(ItemManager.CreateByName("stone.pickaxe"));
			__instance.GiveItem(ItemManager.CreateByName("bandage", 3));
			__instance.GiveItem(ItemManager.CreateByName("apple", 5));
		}
	}
}
```

</For>

### Announce who killed whom

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("KillFeed", "You", "1.0.0")]
public class KillFeed : CarbonPlugin
{
	private void OnPlayerDeath(BasePlayer victim, HitInfo info)
	{
		BasePlayer killer = info?.InitiatorPlayer;

		if (killer == null || killer == victim || killer.IsNpc || victim.IsNpc)
		{
			return;
		}

		float distance = killer.Distance(victim);
		server.Broadcast($"{killer.displayName} killed {victim.displayName} from {distance:0} m");
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("KillFeed", "You", "1.0.0")]
public class KillFeed : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.Die))]
	public class DeathPatch
	{
		private static void Prefix(BasePlayer __instance, out bool __state)
		{
			__state = __instance.IsDead();
		}

		private static void Postfix(BasePlayer __instance, HitInfo info, bool __state)
		{
			// Die also runs for players who are only wounded, or dead already.
			if (__state || !__instance.IsDead())
			{
				return;
			}

			BasePlayer killer = info?.InitiatorPlayer;

			if (killer == null || killer == __instance || killer.IsNpc || __instance.IsNpc)
			{
				return;
			}

			foreach (BasePlayer player in BasePlayer.activePlayerList)
			{
				player.ChatMessage($"{killer.displayName} killed {__instance.displayName}");
			}
		}
	}
}
```

</For>

### Refuse names you don't want

<For edition="carbon minimal">

Return a text and the player sees it as the reason. Return `null` to let them in.

```cs
using System;

namespace Carbon.Plugins;

[Info("NameFilter", "You", "1.0.0")]
public class NameFilter : CarbonPlugin
{
	private readonly string[] _blocked = [".com", ".gg", "admin"];

	private object CanUserLogin(string name, string id, string ip)
	{
		foreach (string word in _blocked)
		{
			if (name.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0)
			{
				return $"Please remove \"{word}\" from your name.";
			}
		}

		return null;
	}
}
```

</For>
<For edition="vanilla">

```cs
using System;
using HarmonyLib;

namespace Carbon.Plugins;

[Info("NameFilter", "You", "1.0.0")]
public class NameFilter : VanillaPlugin
{
	private static readonly string[] _blocked = [".com", ".gg", "admin"];

	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
	public class JoinPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			foreach (string word in _blocked)
			{
				if (__instance.displayName.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0)
				{
					__instance.Kick($"Please remove \"{word}\" from your name.");
					return;
				}
			}
		}
	}
}
```

</For>

## Chat

### Block words in chat

```cs
using System;

namespace Carbon.Plugins;

[Info("ChatFilter", "You", "1.0.0")]
public class ChatFilter : VanillaPlugin
{
	private readonly string[] _blocked = ["http://", "https://", "discord.gg"];

	private object OnPlayerChat(BasePlayer player, string message, ConVar.Chat.ChatChannel channel)
	{
		foreach (string word in _blocked)
		{
			if (message.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0)
			{
				player.ChatMessage("That message wasn't sent.");
				return true;
			}
		}

		return null;
	}
}
```

### Repeat announcements every ten minutes

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("Announcer", "You", "1.0.0")]
public class Announcer : VanillaPlugin
{
	private readonly string[] _messages =
	[
		"Raiding is allowed from 18:00 to 22:00.",
		"Join us at discord.gg/example",
		"The next wipe is on Thursday."
	];

	private Scheduler.Delay _loop;
	private int _next;

	private void OnServerInitialized(bool initial)
	{
		_loop = Community.Runtime.Scheduler.Every(600f, Announce);
	}

	private void Unload()
	{
		_loop?.Destroy();
	}

	private void Announce()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage(_messages[_next]);
		}

		_next = (_next + 1) % _messages.Length;
	}
}
```

### Log every chat command

One file a day in `carbon/logs/CommandLog`.

```cs
namespace Carbon.Plugins;

[Info("CommandLog", "You", "1.0.0")]
public class CommandLog : VanillaPlugin
{
	private void OnPlayerCommand(BasePlayer player, string command, string[] args)
	{
		LogToFile("commands", $"{player.displayName} ({player.UserIDString}): /{command} {string.Join(" ", args)}", this);
	}
}
```

## Change how the world works

### Double what players gather

<For edition="carbon vanilla">

For more than a quick multiplier, use the [Gather Manager module](/modules/gather-manager).

</For>

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("DoubleGather", "You", "1.0.0")]
public class DoubleGather : CarbonPlugin
{
	private void OnDispenserGather(ResourceDispenser dispenser, BasePlayer player, Item item)
	{
		item.amount *= 2;
	}

	private void OnDispenserBonus(ResourceDispenser dispenser, BasePlayer player, Item item)
	{
		item.amount *= 2;
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("DoubleGather", "You", "1.0.0")]
public class DoubleGather : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.GiveItem))]
	public class GivePatch
	{
		private static void Prefix(Item item, BaseEntity.GiveItemReason reason)
		{
			if (reason == BaseEntity.GiveItemReason.ResourceHarvested)
			{
				item.amount *= 2;
			}
		}
	}
}
```

</For>

### Stop players from hurting each other

Bots and animals still do damage.

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("NoPvp", "You", "1.0.0")]
public class NoPvp : CarbonPlugin
{
	private object OnEntityTakeDamage(BaseCombatEntity entity, HitInfo info)
	{
		if (entity is not BasePlayer victim || victim.IsNpc)
		{
			return null;
		}

		BasePlayer attacker = info?.InitiatorPlayer;

		if (attacker == null || attacker == victim || attacker.IsNpc)
		{
			return null;
		}

		return true;
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("NoPvp", "You", "1.0.0")]
public class NoPvp : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.Hurt), typeof(HitInfo))]
	public class HurtPatch
	{
		private static bool Prefix(BasePlayer __instance, HitInfo info)
		{
			BasePlayer attacker = info?.InitiatorPlayer;

			return __instance.IsNpc || attacker == null || attacker == __instance || attacker.IsNpc;
		}
	}
}
```

</For>

### Close doors by themselves

Five seconds after someone opens one.

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("AutoDoors", "You", "1.0.0")]
public class AutoDoors : CarbonPlugin
{
	private void OnDoorOpened(Door door, BasePlayer player)
	{
		timer.Once(5f, () =>
		{
			if (door.IsValid() && door.IsOpen())
			{
				door.CloseRequest();
			}
		});
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("AutoDoors", "You", "1.0.0")]
public class AutoDoors : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(Door), "RPC_OpenDoor")]
	public class DoorPatch
	{
		private static void Postfix(Door __instance)
		{
			Community.Runtime.Scheduler.In(5f, () =>
			{
				if (__instance.IsValid() && __instance.IsOpen())
				{
					__instance.CloseRequest();
				}
			});
		}
	}
}
```

</For>

### Keep it day

```cs
namespace Carbon.Plugins;

[Info("AlwaysDay", "You", "1.0.0")]
public class AlwaysDay : VanillaPlugin
{
	private void OnServerInitialized(bool initial)
	{
		ConVar.Env.time = 12f;
		ConVar.Env.progresstime = false;
	}

	private void Unload()
	{
		ConVar.Env.progresstime = true;
	}
}
```

### Turn off fall damage

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("SoftLanding", "You", "1.0.0")]
public class SoftLanding : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.ApplyFallDamageFromVelocity))]
	public class FallPatch
	{
		private static bool Prefix()
		{
			return false;
		}
	}
}
```

## Run the server

### Send a message to Discord

Create a webhook in the channel's settings on Discord and put its address into `carbon/configs/DiscordNote.json`. Then `discordnote Hello` in the server console posts it. Whoever has the address can write to your channel, so treat it like a password.

<For edition="carbon minimal">

```cs
using System.Collections.Generic;
using Newtonsoft.Json;
using Oxide.Core.Libraries;

namespace Carbon.Plugins;

[Info("DiscordNote", "You", "1.0.0")]
public class DiscordNote : CarbonPlugin
{
	private Settings _settings;

	private class Settings
	{
		public string WebhookUrl = "";
	}

	protected override void LoadDefaultConfig()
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
	}

	[ConsoleCommand("discordnote"), AuthLevel(2)]
	private void NoteCommand(ConsoleSystem.Arg arg)
	{
		if (string.IsNullOrEmpty(_settings.WebhookUrl) || !arg.HasArgs())
		{
			arg.ReplyWith("Set WebhookUrl in the config, then: discordnote <message>");
			return;
		}

		string body = JsonConvert.SerializeObject(new { content = string.Join(" ", arg.Args) });
		Dictionary<string, string> headers = new() { ["Content-Type"] = "application/json" };

		webrequest.Enqueue(_settings.WebhookUrl, body, (code, answer) =>
		{
			Puts(code is >= 200 and < 300 ? "Sent." : $"Discord answered {code}.");
		}, this, RequestMethod.POST, headers);
	}
}
```

</For>
<For edition="vanilla">

```cs
using System.Collections;
using System.IO;
using System.Text;
using Carbon.Core;
using Newtonsoft.Json;
using UnityEngine.Networking;

namespace Carbon.Plugins;

[Info("DiscordNote", "You", "1.0.0")]
public class DiscordNote : VanillaPlugin
{
	private Settings _settings;

	private class Settings
	{
		public string WebhookUrl = "";
	}

	private void Init()
	{
		string path = Path.Combine(Defines.GetConfigsFolder(), $"{Name}.json");

		_settings = File.Exists(path) ? JsonConvert.DeserializeObject<Settings>(File.ReadAllText(path)) : new Settings();
		File.WriteAllText(path, JsonConvert.SerializeObject(_settings, Formatting.Indented));
	}

	[ConsoleCommand("discordnote"), AuthLevel(2)]
	private void NoteCommand(ConsoleSystem.Arg arg)
	{
		if (string.IsNullOrEmpty(_settings.WebhookUrl) || !arg.HasArgs())
		{
			arg.ReplyWith("Set WebhookUrl in the config, then: discordnote <message>");
			return;
		}

		persistence.StartCoroutine(Send(string.Join(" ", arg.Args)));
	}

	private IEnumerator Send(string message)
	{
		string body = JsonConvert.SerializeObject(new { content = message });

		using UnityWebRequest request = new(_settings.WebhookUrl, "POST");
		request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
		request.downloadHandler = new DownloadHandlerBuffer();
		request.SetRequestHeader("Content-Type", "application/json");

		yield return request.SendWebRequest();

		Puts(request.result == UnityWebRequest.Result.Success ? "Sent." : $"Discord answered {request.responseCode}.");
	}
}
```

</For>

### Run a console command every hour

Anything you can type in the server console, here a save.

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("Hourly", "You", "1.0.0")]
public class Hourly : VanillaPlugin
{
	private Scheduler.Delay _loop;

	private void OnServerInitialized(bool initial)
	{
		_loop = Community.Runtime.Scheduler.Every(3600f, () => ConsoleSystem.Run(ConsoleSystem.Option.Server, "server.save"));
	}

	private void Unload()
	{
		_loop?.Destroy();
	}
}
```

### Count down to a restart

`restartin 5` warns everyone each minute, then shuts the server down. Your host or start script brings it back up.

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("RestartIn", "You", "1.0.0")]
public class RestartIn : VanillaPlugin
{
	private Scheduler.Delay _loop;
	private int _left;

	[ConsoleCommand("restartin"), AuthLevel(2)]
	private void RestartInCommand(ConsoleSystem.Arg arg)
	{
		_left = arg.GetInt(0);

		if (_left < 1)
		{
			arg.ReplyWith("Usage: restartin <minutes>");
			return;
		}

		_loop?.Destroy();
		_loop = Community.Runtime.Scheduler.Every(60f, Tick);
		Warn();
		arg.ReplyWith($"Restarting in {_left} min.");
	}

	private void Tick()
	{
		_left--;

		if (_left > 0)
		{
			Warn();
			return;
		}

		_loop.Destroy();
		ConsoleSystem.Run(ConsoleSystem.Option.Server, "quit");
	}

	private void Warn()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage($"The server restarts in {_left} min.");
		}
	}

	private void Unload()
	{
		_loop?.Destroy();
	}
}
```

</RecipeList>
