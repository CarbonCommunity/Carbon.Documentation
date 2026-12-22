---
title: Extension Points
description: The public hooks and properties packages use to extend or replace parts of Carbon 3.0, with a minimal package example.
---

# Extension Points

Carbon 3.0 keeps its core small and lets packages plug features in from outside. This page lists every extension point and shows how to write a package. Read it if you want to add a plugin format, a permission system, admin panel tabs, or anything else Carbon itself doesn't have.

::: info Carbon 3.0
Packages and these extension points are new in Carbon 3.0 (`main` branch). They don't exist on the stable 2.x line. See [Carbon 3.0 migration](/devs/project/carbon-3-migration).
:::

The Oxide compatibility package (`Carbon.Oxide`) is built only on these extension points. If Oxide support can be done this way, so can yours.

## Quick start: a minimal package

A package is a class library that implements `ICarbonComponent`. Put the built DLL in `carbon/managed/packages`.

```csharp
using System;
using Carbon;
using Carbon.Components;
using Carbon.Core;
using Carbon.Events;
using Carbon.Jobs;
using Carbon.Managers;

namespace MyPackage;

public class MyPackageComponent : ICarbonComponent
{
	public void Awake(EventArgs args)
	{
	}

	public void OnLoaded(EventArgs args)
	{
		// Runs before Carbon.dll loads: register into extension points here
		ModLoader.PluginNamespaces.Add("MyCompany.Plugins");
		ScriptCompilationThread.ConditionalSymbols.Add("MY_PACKAGE");

		// Runs once Carbon's runtime and config exist
		Services.Events.Subscribe(CarbonEvent.LibrariesInstalled, _ =>
		{
			AccessControl.Current = new MyAccessControl();
			Community.Runtime.Scheduler.Every(60f, () => Logger.Log("Still running"));
		});
	}

	public void OnUnloaded(EventArgs args)
	{
	}

	public void OnEnable(EventArgs args)
	{
	}

	public void OnDisable(EventArgs args)
	{
	}
}

// Lets the owner group use modules and [Access] commands, everyone else is denied
public class MyAccessControl : AccessControl
{
	public override bool Allows(string playerId, string access, bool adminByDefault = true)
	{
		return ulong.TryParse(playerId, out var id) && ServerUsers.Is(id, ServerUsers.UserGroup.Owner);
	}
}
```

Reference `Carbon.SDK.dll` and `Carbon.Common.dll` from `carbon/managed` when you build it. Also reference Rust's `Assembly-CSharp.dll` (and Unity's assemblies) when you use game types like `ServerUsers`.

## How packages load

1. `Carbon.Startup` preloads every DLL in `carbon/managed/packages` and reads their assembly attributes (`StartupTask`, `InjectField`) before Rust loads.
2. `Carbon.Bootstrap` loads each package as a component: it creates every `ICarbonComponent` type and calls `Awake`, then `OnLoaded`.
3. Only then does Bootstrap load `Carbon.dll`. So in `OnLoaded`, `Community.Runtime` does not exist yet. Use `Services` and static extension points, and subscribe to events for anything later.
4. The plugin compiler references every package automatically. Plugins can use your package's types without a `// Reference:` line.

## Extension points

| Extension point | What it's for |
| --- | --- |
| `ModLoader.PluginBaseTypes` / `PluginNamespaces` | Accept more plugin base classes or namespaces. Default: `Plugin`, `VanillaPlugin` in `Carbon.Plugins`. |
| `ModLoader.DefaultPluginBaseType` | Base class of plugins made by `c.createplugin`. Default: `VanillaPlugin`. |
| `ScriptCompilationThread.SourceTransformers` | Rewrite plugin source before it compiles. |
| `ScriptCompilationThread.ConditionalSymbols` | Add preprocessor symbols to plugin compilation. |
| `Community.Runtime.PluginSources.Register(PluginSource)` | Load plugins from new file formats or locations. |
| `Services.Assemblies.Converters` | Rewrite third-party assemblies before they load (subclass `AssemblyConverter`). |
| `PatchManager.HookAssemblies` | Load more hook assemblies from `carbon/managed/hooks`. |
| `Hooks.Updater.RemoteFiles` | Have the hook updater download more files from the CDN. |
| `CommandLibrary.CallerFactories` | Bind custom caller types in command method parameters. |
| `LibraryLoader.Blacklist` | Regex patterns of assemblies that must not resolve. |
| `HarmonyConverter.AdditionalPatches` | Extend HarmonyMod conversion. |
| `HarmonyPatchProcessor.PatchWhitelist.string_blacklist` | Strings HarmonyMod conversion should leave alone. |
| `AccessControl.Current` | Plug in a permission system. Used by modules, the admin panel and `[Access]` commands. |
| `CommandRuleAttribute` | Base class for your own command restriction attributes. |
| `Localisation.Translator` | Translate Carbon's built-in phrases. |
| `CarbonEvent.LibrariesInstalled` | Set up your libraries once the runtime exists. |
| `Community.Runtime.ServerInitializing` | Event that runs once, right before the server counts as initialized. |
| `Community.Runtime.Scheduler.OnLateUpdate` | Tick your own systems every frame. |
| `CorePlugin.PlayerConnecting` / `PlayerLanguageChanged` / `ShuttingDown` | React to players and shutdown before plugins do. |
| `PlayerEx.Renamed` | React to player renames. |
| `Config.Extensions` | Keep your own sections in `carbon/config.json`. |
| `Community.InstallLibraries` / `InstallRuntime` | Virtual methods to swap core implementations. |
| `VanillaPlugin.CreateCommandLibrary` | Virtual method for a per-plugin command library. |
| `[assembly: StartupTask]` | File tasks `Carbon.Startup` runs before Rust loads. |
| `[assembly: InjectField]` | Add a public field to a Rust type while it's patched. |
| `AdminModule.ExtraTabs` | Add tabs to the admin panel. |
| `AdminModule.PlayersTab.PlayerOptions` | Add options to a player's page in the admin panel. |
| `AdminModule.CarbonTab.ConfigurationOptions` | Add options to the Carbon configuration tab. |
| `AdminModule.PluginsTab.ExternalVendorFactory` / `LangEditorFactory` | Plug a plugin store or a lang editor into the Plugins tab. |
| `ImageDatabaseModule.DefaultImages` | Add images the Image Database loads by default. |
| `WebControlPanel.RpcTypes` | Expose more types to the web control panel. |

## Common tasks

### Load files before Rust starts

Package manifests are assembly attributes. `Carbon.Startup` reads them without running your code. Paths accept the tokens `{rust}`, `{rust_managed}`, `{carbon}` and `{extensions}`.

```csharp
using Carbon;

// Adds a field to BasePlayer while Assembly-CSharp is patched
[assembly: InjectField("BasePlayer", "MyData", typeof(object))]

// Deletes a file, moves matching files, and copies a folder on fresh installs
[assembly: StartupTask(StartupAction.Delete, "{rust_managed}/Old.Library.dll")]
[assembly: StartupTask(StartupAction.MoveMatching, "{rust_managed}", Target = "{extensions}", Filter = "MyCompany.Ext.")]
[assembly: StartupTask(StartupAction.CopyIfEmpty, "{rust}/old/config", Target = "{carbon}/configs")]
```

| `StartupAction` | What it does |
| --- | --- |
| `Delete` | Deletes the file or folder at the path. |
| `MoveMatching` | Moves files in the folder whose name contains `Filter` into `Target`. |
| `CopyIfEmpty` | Copies the folder into `Target`, only on a fresh install. |

### Plug in a permission system

Subclass `AccessControl` and assign it to `AccessControl.Current`. Its virtual members are `Allows`, `IsMember`, `Register`, `RegisterGroup`, `Unregister` and `GetRegistered`. The default only allows server owners.

For your own command attribute, derive from `CommandRuleAttribute` and override `Allows(string playerId)`. The built-in `[Access("name")]` attribute does exactly this with `AccessControl.Current`.

### Keep settings in carbon/config.json

`Config.Extensions` holds every top-level section Carbon doesn't know, as JSON tokens. Read your section once the config is loaded:

```csharp
Services.Events.Subscribe(CarbonEvent.LibrariesInstalled, _ =>
{
	if (Community.Runtime.Config.Extensions.TryGetValue("MyPackage", out var section))
	{
		var enabled = section["Enabled"]?.ToObject<bool>() ?? true;
	}
});
```

## A real example

`src/Carbon.Components/Carbon.Oxide/src/Package/OxidePackage.cs` is the best reference. In `OnLoaded` it:

- adds Oxide's plugin base types and the `Oxide.Plugins` namespace, sets `CarbonPlugin` as the default base, and registers a source transformer,
- adds an assembly converter for Oxide extensions and blacklists `Oxide.*` assemblies,
- adds `Carbon.Hooks.Oxide.dll` to the hook assemblies and the updater,
- binds `IPlayer` in `CommandLibrary.CallerFactories`,
- adds admin panel tabs and a uMod vendor,
- on `LibrariesInstalled`, sets `AccessControl.Current`, `Localisation.Translator` and ticks Oxide timers from `Scheduler.OnLateUpdate`.

Its `PackageManifest.cs` shows `InjectField` and `StartupTask` in use.

## Related

- [Architecture](/devs/project/architecture)
- [Hook pipeline](/devs/project/hook-pipeline)
- [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
- [Carbon 3.0 migration](/devs/project/carbon-3-migration)
