---
title: Carbon or Vanilla plugin?
description: Which base class to pick, what each one gives you, and what replaces Oxide's helpers on Carbon Vanilla.
---

# Carbon or Vanilla plugin?

Use `CarbonPlugin` if you want permissions, config files and all hooks. Use `VanillaPlugin` if the plugin should run on every edition of Carbon.

| Your class inherits | Carbon + Oxide | Minimal | Vanilla |
| --- | --- | --- | --- |
| `CarbonPlugin` | runs | runs | doesn't load |
| `RustPlugin`, `CovalencePlugin` (Oxide) | runs | runs | doesn't load |
| `VanillaPlugin` | runs | runs | runs |

A plugin Vanilla can't run is reported when it compiles: the compiler says that `CarbonPlugin`, or another Oxide type it uses, `could not be found`.

## What each base gives you

| | `VanillaPlugin` | `CarbonPlugin` |
| --- | --- | --- |
| Chat and console commands, auth levels, cooldowns | yes | yes |
| [CUI](/devs/cui), [LUI](/devs/lui), [vitals](/devs/vitals), [client entities](/devs/client-entities) | yes | yes |
| [Harmony patches](/devs/harmony), [vault](/devs/vault), [bridge](/devs/bridge) | yes | yes |
| Calls to other plugins | yes | yes |
| `permission`, `[Permission]`, `[Group]` | no | yes |
| `timer`, `webrequest`, `lang` | no | yes |
| `Config` and data files | no | yes |
| `IPlayer`, `server`, `rust`, `covalence` | no | yes |

## The same thing without Oxide

These work on every edition, so a `VanillaPlugin` that uses the right column needs no second version.

| Oxide helper | On every edition |
| --- | --- |
| `[Permission("x.use")]` | `[Access("x.use")]`. A permission where the Oxide package is there, server owners only on Vanilla |
| `permission.UserHasPermission(id, "x.use")` | `AccessControl.Current.Allows(id, "x.use")` |
| `timer.Once(5f, Run)` | `Community.Runtime.Scheduler.In(5f, Run)` |
| `timer.Every(5f, Run)` | `Community.Runtime.Scheduler.Every(5f, Run)`, destroyed in `Unload` |
| `server.Command("weather.rain 1")` | `ConsoleSystem.Run(ConsoleSystem.Option.Server, "weather.rain 1")` |
| `server.Broadcast("Hi")` | A loop over `BasePlayer.activePlayerList` with `ChatMessage` |
| `Interface.CallHook("OnDuel", player)` | [`HookCaller.CallStaticHook`](/devs/plugin-calls#offer-a-hook-to-others) |
| `plugins.Find("Kits")` | `ModLoader.FindPlugin("Kits")` |
| `IPlayer` | `BasePlayer` |
| `Config` | [A JSON file you read yourself](/devs/config) |
| `Interface.Oxide.DataFileSystem` | [A JSON file you read yourself](/devs/data) |
| `webrequest.Enqueue` | [`UnityWebRequest`](/devs/web-requests) |

## Hooks on Vanilla

This is the difference that catches people. Most hooks, `OnPlayerConnected` and `OnEntityTakeDamage` among them, are put into the game by the Oxide package. A `VanillaPlugin` can use them on Carbon + Oxide. On Vanilla the same method compiles, loads and is never called.

Vanilla does call the plugin's own hooks (`Init`, `Loaded`, `OnServerInitialized`, `Unload`), the chat and command hooks, and a few others. [Hooks](/devs/hooks#hooks-that-work-on-vanilla) lists them. For the rest, [patch the game's method](/devs/harmony), which works on every edition.

## One file for both

`OXIDE_PUBLICIZED` is defined where the Oxide package is there. Code in the other branch isn't compiled at all:

```cs
namespace Carbon.Plugins;

[Info("Both", "You", "1.0.0")]
#if OXIDE_PUBLICIZED
public class Both : CarbonPlugin
#else
public class Both : VanillaPlugin
#endif
{
	private void OnServerInitialized(bool initial)
	{
#if OXIDE_PUBLICIZED
		Puts("Running with the Oxide package");
#else
		Puts("Running on Carbon Vanilla");
#endif
	}
}
```

`MINIMAL` is defined on Carbon Minimal. That edition has the Oxide package and lacks the admin panel and the optional modules, so check for it only if your plugin [uses one of those](/devs/using-modules).
