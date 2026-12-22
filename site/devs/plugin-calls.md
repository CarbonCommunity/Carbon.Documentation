---
title: Talk to other plugins
description: Call a method of another plugin, let others call yours, and depend on a plugin.
---

# Talk to other plugins

Declare a field with the other plugin's name and call its methods by name:

```cs
namespace Carbon.Plugins;

[Info("ShopDemo", "You", "1.0.0")]
public class ShopDemo : VanillaPlugin
{
	[PluginReference]
	private Plugin Economics;

	[ChatCommand("balance")]
	private void BalanceCommand(BasePlayer player, string command, string[] args)
	{
		if (Economics == null)
		{
			player.ChatMessage("There is no money on this server.");
			return;
		}

		double balance = Economics.Call<double>("Balance", player.UserIDString);
		player.ChatMessage($"You have {balance:n0} coins.");
	}
}
```

Carbon fills the field when that plugin loads and empties it when it unloads, so check for `null` every time. The plugin's documentation tells you its method names. A wrong name isn't an error: `Call` returns nothing and `Call<double>` returns 0.

If you want another field name, put the plugin's into the attribute: `[PluginReference("Economics")] private Plugin _money;`.

## Let others call you

Any private method can be called from outside by its name. Mark the ones you mean with `[HookMethod]`, so nobody renames them by accident:

```cs
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("Reputation", "You", "1.0.0")]
public class Reputation : VanillaPlugin
{
	private readonly Dictionary<ulong, int> _points = new();

	[HookMethod("GetPoints")]
	private int GetPoints(ulong playerId)
	{
		return _points.GetValueOrDefault(playerId);
	}

	[HookMethod("AddPoints")]
	private void AddPoints(ulong playerId, int amount)
	{
		_points[playerId] = GetPoints(playerId) + amount;
	}
}
```

Somebody else then writes `Reputation.Call<int>("GetPoints", player.userID)`. The types have to match what your method takes: with `player.UserIDString`, a text, the call doesn't reach it.

Stick to types both plugins know: numbers, strings, lists, Rust's classes. A class you declare in your plugin is unknown to theirs.

## Offer a hook to others

Tell everyone that something is about to happen, and let them stop it:

```cs
using Carbon.Pooling;

namespace Carbon.Plugins;

[Info("Duels", "You", "1.0.0")]
public class Duels : VanillaPlugin
{
	private static readonly uint CanStartDuel = HookStringPool.GetOrAdd("CanStartDuel");

	[ChatCommand("duel")]
	private void DuelCommand(BasePlayer player, string command, string[] args)
	{
		if (HookCaller.CallStaticHook(CanStartDuel, player) != null)
		{
			player.ChatMessage("You can't start a duel right now.");
			return;
		}

		player.ChatMessage("Fight.");
	}
}
```

Any plugin can now contain `private object CanStartDuel(BasePlayer player)` and return something to refuse.

<For edition="carbon minimal">

`Interface.CallHook("CanStartDuel", player)` with `using Oxide.Core;` does the same, the Oxide way.

</For>

## Depend on a plugin

If yours is useless without the other one, say so in the first line:

```cs
// Requires: ZoneManager

namespace Carbon.Plugins;
```

Your plugin then waits until `ZoneManager` is loaded, and is unloaded together with it. You can also use its classes directly, without `Call`. While it is missing the console says:

```console
 Couldn't find required plugin 'ZoneManager' for 'MyPlugin', retrying..
```

The comment has to start at the beginning of the line. Write one per plugin.

To ask for a minimum version, use the attribute: `[PluginReference("ZoneManager", "3.1.0", true)]`. Your plugin isn't loaded if `ZoneManager` is missing or older than that, and the console says which.

## Find a plugin or notice when one loads

```cs
using Carbon.Core;

private void OnPluginLoaded(Plugin plugin)
{
	Puts($"{plugin.Name} is here");
}

private void OnPluginUnloaded(Plugin plugin)
{
	Puts($"{plugin.Name} is gone");
}

private bool HasKits()
{
	return ModLoader.FindPlugin("Kits") != null;
}
```
