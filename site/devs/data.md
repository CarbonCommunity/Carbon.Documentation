---
title: Data files
description: Remember things after a reload or restart, in a JSON file or in a smaller and faster binary one.
---

# Data files

Fields are empty again after every reload. To remember something, write it to a file in `carbon/data` and read it back at the start.

<For edition="carbon minimal">

```cs
using System.Collections.Generic;
using Oxide.Core;

namespace Carbon.Plugins;

[Info("KillCount", "You", "1.0.0")]
public class KillCount : CarbonPlugin
{
	private Dictionary<ulong, int> _kills;

	private void Init()
	{
		_kills = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, int>>(Name) ?? new();
	}

	private void OnPlayerDeath(BasePlayer victim, HitInfo info)
	{
		BasePlayer killer = info?.InitiatorPlayer;

		if (killer == null || killer == victim || killer.IsNpc)
		{
			return;
		}

		_kills[killer.userID] = _kills.GetValueOrDefault(killer.userID) + 1;
	}

	[ChatCommand("kills")]
	private void KillsCommand(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage($"Kills: {_kills.GetValueOrDefault(player.userID)}");
	}

	private void OnServerSave()
	{
		Save();
	}

	private void Unload()
	{
		Save();
	}

	private void Save()
	{
		Interface.Oxide.DataFileSystem.WriteObject(Name, _kills);
	}
}
```

This writes `carbon/data/KillCount.json`. `ReadObject` creates the file if there is none.

</For>
<For edition="vanilla">

```cs
using System.Collections.Generic;
using System.IO;
using Carbon.Components;
using Carbon.Core;
using Newtonsoft.Json;

namespace Carbon.Plugins;

[Info("Visits", "You", "1.0.0")]
public class Visits : VanillaPlugin
{
	private Dictionary<ulong, int> _visits = new();
	private Scheduler.Delay _autosave;
	private string _path;

	private void Init()
	{
		_path = Path.Combine(Defines.GetDataFolder(), $"{Name}.json");

		if (File.Exists(_path))
		{
			_visits = JsonConvert.DeserializeObject<Dictionary<ulong, int>>(File.ReadAllText(_path)) ?? new();
		}
	}

	private void OnServerInitialized(bool initial)
	{
		_autosave = Community.Runtime.Scheduler.Every(300f, Save);
	}

	[ChatCommand("visit")]
	private void VisitCommand(BasePlayer player, string command, string[] args)
	{
		_visits[player.userID] = _visits.GetValueOrDefault(player.userID) + 1;
		player.ChatMessage($"Visit number {_visits[player.userID]}");
	}

	private void Unload()
	{
		_autosave?.Destroy();
		Save();
	}

	private void Save()
	{
		File.WriteAllText(_path, JsonConvert.SerializeObject(_visits, Formatting.Indented));
	}
}
```

This writes `carbon/data/Visits.json`. The Oxide data library isn't part of Carbon Vanilla, and neither is the hook for the server's own save, so the plugin saves every five minutes and when it unloads. To save when the server shuts down as well, see [Clean shutdown](/devs/shutdown).

</For>

## When to save

<For edition="carbon minimal">

Save in `OnServerSave`, which runs with Rust's own save, and in `Unload`. After a crash you then lose as much as the map does, so the two fit together.

</For>

Don't write the file on every change. Writing happens on the main thread, and a large file saved at each kill makes the server stutter.

<For edition="carbon minimal">

## One file for each player

With thousands of players one file gets slow. A slash in the name makes a folder:

```cs
using Oxide.Core;

private class PlayerData
{
	public int Kills;
	public int Deaths;
}

private PlayerData Load(BasePlayer player)
{
	return Interface.Oxide.DataFileSystem.ReadObject<PlayerData>($"{Name}/{player.UserIDString}");
}

private void Save(BasePlayer player, PlayerData data)
{
	Interface.Oxide.DataFileSystem.WriteObject($"{Name}/{player.UserIDString}", data);
}
```

That gives you `carbon/data/KillCount/76561198000000000.json`. Load it when a player joins and save it when they leave.

| Call | Does |
| --- | --- |
| `ExistsDatafile("X")` | Is there a file. `ReadObject` would create one |
| `GetFiles("X")` | Full paths of the files in a folder |
| `DeleteDataFile("X")` | Deletes it |

## Smaller files with ProtoStorage

Binary files load faster and take less space, and nobody edits them by accident. Give every member a number:

```cs
using System.Collections.Generic;
using Oxide.Core;
using ProtoBuf;

namespace Carbon.Plugins;

[Info("Homes", "You", "1.0.0")]
public class Homes : CarbonPlugin
{
	private StoredData _data;

	[ProtoContract]
	private class StoredData
	{
		[ProtoMember(1)] public Dictionary<ulong, string> Names = new();
		[ProtoMember(2)] public int Version = 1;
	}

	private void Init()
	{
		_data = ProtoStorage.Load<StoredData>(Name) ?? new StoredData();
	}

	private void OnServerSave()
	{
		ProtoStorage.Save(_data, Name);
	}

	private void Unload()
	{
		ProtoStorage.Save(_data, Name);
	}
}
```

The file is `carbon/data/Homes.data`. The numbers are what counts in it: rename a member as you like, but never give an old number to something else. `Load` returns `null` if there is no file.

</For>

## Start fresh after a wipe

<For edition="carbon minimal">

`OnNewSave` runs when the server starts without a save file, which is what a wipe is:

```cs
using System.Collections.Generic;

private Dictionary<ulong, int> _kills = new();

private void OnNewSave(string filename)
{
	_kills.Clear();
	Puts("New map, kill counts are back to zero");
}
```

</For>
<For edition="vanilla">

Store the time the map was created. If it is different at the next start, the server was wiped:

```cs
using System.IO;
using Carbon.Core;
using Facepunch.Math;

namespace Carbon.Plugins;

[Info("WipeCheck", "You", "1.0.0")]
public class WipeCheck : VanillaPlugin
{
	private void OnServerInitialized(bool initial)
	{
		string path = Path.Combine(Defines.GetDataFolder(), $"{Name}.txt");
		string created = Epoch.FromDateTime(SaveRestore.SaveCreatedTime).ToString();

		if (File.Exists(path) && File.ReadAllText(path) == created)
		{
			return;
		}

		File.WriteAllText(path, created);
		Puts("New map, starting from zero");
	}
}
```

</For>
