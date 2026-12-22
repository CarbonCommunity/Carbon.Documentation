---
title: Carbon 3.0 Migration
description: What plugin developers and contributors need to change when moving from Carbon 2.x to Carbon 3.0.
---

# Carbon 3.0 Migration

Carbon 3.0 restructures the whole project. This page lists what changes for plugin developers and for people who work on Carbon itself, and what to replace old code with. Server owners should read [Carbon 3.0 for owners](/owners/carbon-3) instead.

::: info
Carbon 3.0 is built from the `main` branch and published as edge builds. The stable `production` branch is still Carbon 2.x. Nothing on this page applies to 2.x servers yet.
:::

## What changed in one minute

- **Two flavors.** *Carbon* (default) ships the Oxide compatibility package and behaves like 2.x. *Carbon Vanilla* has no Oxide code. Both can also be built for Ferrite, Rust's .NET server. See [Flavors and Ferrite](/devs/project/flavors-and-ferrite).
- **A small core.** `VanillaPlugin` has hooks, commands and CUI. Permissions, lang, timers, web requests, configs and data files are Oxide features and live in the Oxide package.
- **No more processors.** The script, zip and module processors were replaced by `PluginSources`, `Scheduler` and `ModuleRegistry`.
- **No more `API.*` namespaces.** Types moved to `Carbon.*` namespaces.
- **Extension points.** Everything Oxide-related plugs in through public hooks. See [Extension points](/devs/project/extension-points).

## Which case are you?

| You write... | What to do |
| --- | --- |
| Regular Oxide plugins (`RustPlugin`, `CovalencePlugin`) | Usually nothing. |
| `CarbonPlugin` plugins | Usually nothing. Check [Plugins on the default flavor](#plugins-on-the-default-flavor). |
| Plugins for Carbon Vanilla | Port to `VanillaPlugin`. See [Plugins on Carbon Vanilla](#plugins-on-carbon-vanilla). |
| Precompiled plugins or extensions (DLLs) | Rebuild against 3.0. Namespaces and types moved. |
| Code inside Carbon, or packages | See [Contributors](#contributors). |

## Plugins on the default flavor

Regular Oxide plugins need no changes. `CarbonPlugin` still derives from `RustPlugin` (it now lives in the Oxide package), so both have the same members (`permission`, `lang`, `timer`, `webrequest`, `Config` and so on).

One thing to check: code that reached Oxide libraries through Carbon's Core plugin. In 3.0, `CorePlugin` derives from `VanillaPlugin` and has no Oxide libraries.

```csharp
// Carbon 2.x
Community.Runtime.Core.timer.Once(5f, Callback);
Community.Runtime.Core.permission.UserHasPermission(id, "myplugin.use");

// Carbon 3.0: use your own plugin's members, or Interface.Oxide
timer.Once(5f, Callback);
permission.UserHasPermission(id, "myplugin.use");
```

## Plugins on Carbon Vanilla

Carbon Vanilla has no Oxide API. A minimal plugin looks like this:

```csharp
namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
[Description("Says hello.")]
public class Hello : VanillaPlugin
{
	private void OnServerInitialized()
	{
		Puts("Hello from Carbon Vanilla!");
	}

	[ChatCommand("hello")]
	private void HelloCommand(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage("Hello!");
	}
}
```

To port a plugin:

1. Derive from `VanillaPlugin` in `namespace Carbon.Plugins`.
2. Remove every `using Oxide.*;`. The CUI types and `CuiHelper` are in `Carbon.Components`.
3. Bring your own permissions, localization, config and data storage.
4. Replace Oxide APIs with the table below.
5. Use only hooks that exist in Vanilla: the plugin lifecycle and server hooks, plus Carbon's Base and Community hooks. For anything else, write `[AutoPatch]` Harmony patches as nested classes.

### API replacements

| Oxide API | Carbon 3.0 replacement |
| --- | --- |
| `timer.Once` / `timer.Every` | `Community.Runtime.Scheduler.In` / `Every` |
| `Interface.CallHook(name, ...)` | `HookCaller.CallStaticHook(HookStringPool.GetOrAdd(name), ...)` |
| `server.Command` | `ConsoleSystem.Run(ConsoleSystem.Option.Server, ...)` |
| `plugins.Find` | `ModLoader.FindPlugin` |
| `IPlayer` / covalence | `BasePlayer`, plus `PlayerEx` helpers (`Rename`, `Ban`) |
| `permission.*` | Your own system. Assign `AccessControl.Current` so modules and `[Access("name")]` commands use it. |
| `lang.*` | Your own localization. Set `Localisation.Translator` to translate Carbon's built-in phrases. |

`Scheduler.In` and `Every` return a `Scheduler.Delay`. Call `Destroy()` on it to cancel. `NextTick` and `NextFrame` still exist on every plugin and run through the scheduler.

Namespaces you'll need: `Carbon.Components` (`Scheduler`, `AccessControl`, `Localisation`, CUI), `Carbon.Core` (`ModLoader`), `Carbon.Extensions` (`PlayerEx`), `Carbon.Pooling` (`HookStringPool`).

### Command permissions

`[Access("myplugin.use")]` restricts a command through `AccessControl.Current`. By default only server owners pass. To use your own rule, derive from `CommandRuleAttribute`:

```csharp
using System.Collections.Generic;

public class VipOnlyAttribute : CommandRuleAttribute
{
	public static HashSet<string> Vips { get; } = new();

	public override bool Allows(string playerId)
	{
		return Vips.Contains(playerId);
	}
}
```

Put `[VipOnly]` on a command method. Rules of the same kind pass if any one allows. Rules of different kinds must all allow.

## Contributors

### Structure

| Carbon 2.x | Carbon 3.0 |
| --- | --- |
| `Community` + `CommunityInternal` | One `Community` class. `Carbon.dll` only contains `Initializer`. |
| `BaseProcessor`, `IScriptProcessor`, other processor interfaces | Gone. Use `Community.Runtime.PluginSources`. |
| `ScriptProcessor`, `ZipScriptProcessor`, `ZipDevScriptProcessor` | `PluginSources` with `Scripts`, `Zips` and `DevFolders` sources. Methods: `Find`, `Prepare`, `Retry`, `LoadAll`, per-source `Entries` and `IgnoreList`. |
| `Community.Runtime.ModuleProcessor.Modules` | `Community.Runtime.Modules.All` |
| `CarbonProcessor` next-frame queue | `Community.Runtime.Scheduler.NextFrame` |
| Managers created by `Community` | Process-wide `Services` (`Events`, `Commands`, `FileWatcher`, `Analytics`, `Downloads`, `Assemblies`). The old `Community.Runtime` properties forward to them. |
| `CorePlugin : CarbonPlugin` | `CorePlugin : VanillaPlugin` |

See [Architecture](/devs/project/architecture) for the new boot order.

### Namespaces

| Carbon 2.x | Carbon 3.0 |
| --- | --- |
| `API.Events` | `Carbon.Events` |
| `API.Commands` | `Carbon.Commands` |
| `API.Hooks` | `Carbon.Hooks` |
| `API.Logger` | `Carbon.Logging` |
| `API.Assembly` (`ICarbonComponent`, `ICarbonAddon`, ...) | `Carbon` |

Single-implementation interfaces became concrete, public classes in `Carbon.Common`.

### Rules for new code

- `Carbon.Common`, `Carbon.SDK`, `Carbon.Bootstrap`, `Carbon`, `Carbon.Compat`, `Carbon.Modules` and the Base/Community hooks must not reference Oxide.
- Oxide-specific code goes into `Carbon.Oxide` and plugs into a public extension point. If none fits, add a new extension point instead of an Oxide special case.
- Community hooks are now built from source with every build. The CDN copies were compiled against 2.x. Note that the runtime hook updater still fetches `Carbon.Hooks.Community.dll` from the CDN while `HookUpdates` is on (see [Hook pipeline](/devs/project/hook-pipeline)).

### Known follow-ups

These were open when this page was written. Check `docs/CARBON-3.md` in the Carbon repository for the current state.

- `Carbon.Hooks.Oxide.dll` must be regenerated with the 3.0 generator (`HOOKGEN`). The CDN copy targets 2.x (`API.Hooks.Patch`) and won't load.
- The hook updater uses the same CDN layout as 2.x. 3.0 builds need their own protocol so they never download hooks built for 2.x.

## Related

- [Carbon 3.0 for server owners](/owners/carbon-3)
- [Architecture](/devs/project/architecture)
- [Extension points](/devs/project/extension-points)
- [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
- [Hook pipeline](/devs/project/hook-pipeline)
