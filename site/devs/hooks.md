---
title: Hooks
description: Run code when something happens in the game, and stop or change what happens.
---

# Hooks

A hook is a private method that Carbon calls when something happens. The name decides when, and the return value decides whether the game carries on.

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("NoStairs", "You", "1.0.0")]
public class NoStairs : CarbonPlugin
{
	private object OnStructureUpgrade(BuildingBlock block, BasePlayer player, BuildingGrade.Enum grade)
	{
		if (grade != BuildingGrade.Enum.TopTier)
		{
			return null;
		}

		player.ChatMessage("Armored walls are off on this server.");
		return true;
	}
}
```

`return null` lets the upgrade go ahead. Anything else stops it.

</For>
<For edition="vanilla">

```cs
namespace Carbon.Plugins;

[Info("NoLinks", "You", "1.0.0")]
public class NoLinks : VanillaPlugin
{
	private object OnPlayerChat(BasePlayer player, string message, ConVar.Chat.ChatChannel channel)
	{
		if (!message.Contains("http"))
		{
			return null;
		}

		player.ChatMessage("No links, please.");
		return true;
	}
}
```

`return null` lets the message through. Anything else stops it.

</For>

[Find a hook](/references/hooks/) and copy its method from there. Each entry shows the parameters, what a return value does and the game method it sits in.

## Return the right thing

What a value means depends on the hook. The reference shows one of these:

| In the reference | What your return value does |
| --- | --- |
| Discarded | Nothing. The hook only tells you, so write `void` |
| Cancel | Any value that isn't `null` stops what was about to happen |
| Override | Your value is used instead of the game's, so it needs the type that is listed |
| Modify | Your object replaces the one the game was going to use |

::: warning Return null when you have no opinion
`return false` is an answer too, and in most hooks it stops the game from going on. If your plugin suddenly blocks things for everybody, look for a `return` that should be `null`.
:::

When two plugins return different values, the last one wins and the console names both:

```console
 Hook conflict while calling 'CanBuild[269294084]': ZoneGuard 1.2.0 [True] and FreeBuild 2.0.1 [False]
```

## When your hook is never called

1. **The name or a parameter type is off.** Copy the method from the reference. You may leave out parameters from the end, not from the middle.
2. **It is public.** Hooks have to be `private`, `protected` or `internal`, and not `static`. A public one needs `[HookMethod]`.
3. **It isn't there on Vanilla.** See [below](#hooks-that-work-on-vanilla).
4. **The plugin isn't loaded.** `c.plugins` lists what is.

An exception in a hook is logged with its stack trace and doesn't stop the server:

```console
Failed to call internal hook 'OnStructureUpgrade' on plugin 'NoStairs v1.0.0' [1205776686] (Object reference not set to an instance of an object)
```

## Switch a busy hook off while you don't need it

Some hooks run thousands of times a minute. `Unsubscribe` takes your plugin off the list, `Subscribe` puts it back.

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("QuietChat", "You", "1.0.0")]
public class QuietChat : VanillaPlugin
{
	private Scheduler.Delay _end;

	private void Init()
	{
		Unsubscribe(nameof(OnPlayerChat));
	}

	[ChatCommand("quiet"), AuthLevel(2)]
	private void QuietCommand(BasePlayer player, string command, string[] args)
	{
		Subscribe(nameof(OnPlayerChat));
		_end?.Destroy();
		_end = Community.Runtime.Scheduler.In(60f, () => Unsubscribe(nameof(OnPlayerChat)));
		player.ChatMessage("Chat is off for a minute.");
	}

	private object OnPlayerChat(BasePlayer player, string message, ConVar.Chat.ChatChannel channel)
	{
		return player.IsAdmin ? null : true;
	}

	private void Unload()
	{
		_end?.Destroy();
	}
}
```

`c.plugininfo QuietChat` shows how often each hook of a plugin ran and how much time it took.

## Hooks that work on Vanilla

Most hooks come with the Oxide package. On Carbon Vanilla these are called:

| About | Hooks |
| --- | --- |
| Your plugin | `Init`, `Loaded`, `OnLoaded`, `OnServerInitialized`, `Unload` |
| Other plugins | `OnPluginLoaded`, `OnPluginUnloaded` |
| Chat and commands | `OnPlayerChat`, `OnPlayerOfflineChat`, `OnPlayerCommand`, `OnUserCommand`, `OnRconCommand` |
| Entities and items | `OnEntitySpawn`, `OnEntitySaved`, `OnGrowableUpdate`, `OnChairComfort`, `OnWireClear` |
| Weapon racks | `CanPlaceOnRack`, `CanPickupFromRack`, `CanPickupAllFromRack`, `OnPickupFromRack` |
| Other | `CanPatrolHeliSeePlayer`, `CanAcceptBackpackItem`, `OnMarketplaceTerminalPurchase`, `CanUseUI`, `OnDestroyUI` |

Any other hook compiles and stays silent there. A [Harmony patch](/devs/harmony) on the game's method does the same job, and the hook reference tells you which method that is.

## Make your own

Other plugins can listen to yours too. [Offer a hook to others](/devs/plugin-calls#offer-a-hook-to-others) shows how.
