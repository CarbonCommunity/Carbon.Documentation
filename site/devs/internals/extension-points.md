---
title: Extension points
description: Teach Carbon a new file format, permission system or plugin base class from your own DLL, and move 2.x code to 3.0.
---

# Extension points

The Oxide package adds a whole plugin API to Carbon without a single special case in the core. Every place it hooks into is public, so your DLL can use the same ones.

## Pick the kind of DLL

| | Extension | Module | Package |
| --- | --- | --- | --- |
| Goes in | `carbon/extensions` | `carbon/managed/modules` | `carbon/managed/packages` |
| Implements | [`ICarbonExtension`](/api/carbon-icarbonextension) | [`IModulePackage`](/api/carbon-imodulepackage) | [`ICarbonComponent`](/api/carbon-icarboncomponent) |
| Loads | After Carbon has started | With the module system | Before `Carbon.dll` |
| Good for | A library that plugins use | A feature that owners switch on and configure | Changing how Carbon itself works |
| Guide | [Extensions](/devs/extensions) | [Write a module](/devs/writing-modules) | This page |

Use a package only if you need to be there early. By the time an extension loads, Carbon's startup events have already fired and the libraries are set up.

A new or changed DLL of any kind needs a server restart.

## Write a package

This one does two things: it loads plugins from gzipped files, and it reads access rights from a JSON file.

::: code-group

```cs [Package.cs]
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using Carbon;
using Carbon.Components;
using Carbon.Core;
using Carbon.Events;
using Carbon.Jobs;
using Carbon.Managers;
using Newtonsoft.Json;

namespace MyNetwork;

public class Package : ICarbonComponent
{
	public void Awake(EventArgs args) { }

	public void OnLoaded(EventArgs args)
	{
		// Every plugin now compiles with #if MY_NETWORK
		ScriptCompilationThread.ConditionalSymbols.Add("MY_NETWORK");

		// Community.Runtime exists by now, and no plugin has compiled yet
		Services.Events.Subscribe(CarbonEvent.CarbonStartupComplete, _ =>
		{
			Community.Runtime.PluginSources.Register(new CompressedSource());
			AccessControl.Current = new FileAccessControl();
		});
	}

	public void OnUnloaded(EventArgs args) { }
	public void OnEnable(EventArgs args) { }
	public void OnDisable(EventArgs args) { }
}

public class CompressedSource : PluginSource
{
	public override string Name => "Compressed Scripts";
	public override string Folder => Defines.GetScriptsFolder();
	public override string Extension => ".csgz";

	protected override void Collect(Entry entry, ScriptLoader loader)
	{
		using var file = File.OpenRead(entry.File);
		using var gzip = new GZipStream(file, CompressionMode.Decompress);
		using var reader = new StreamReader(gzip);

		loader.Sources.Add(new SourceFile
		{
			ContextFilePath = entry.File,
			ContextFileName = Path.GetFileName(entry.File),
			FilePath = entry.File,
			FileName = Path.GetFileName(entry.File),
			Content = reader.ReadToEnd()
		});
	}
}

public class FileAccessControl : AccessControl
{
	private readonly Dictionary<string, string[]> _granted = Read();

	public override bool Allows(string playerId, string access, bool adminByDefault = true)
	{
		return _granted.TryGetValue(playerId, out var names) && names.Contains(access)
			|| base.Allows(playerId, access, adminByDefault);
	}

	private static Dictionary<string, string[]> Read()
	{
		var path = Path.Combine(Defines.GetRootFolder(), "access.json");

		return File.Exists(path)
			? JsonConvert.DeserializeObject<Dictionary<string, string[]>>(File.ReadAllText(path))
			: new();
	}
}
```

```xml [MyNetwork.csproj]
<Project Sdk="Microsoft.NET.Sdk">
	<PropertyGroup>
		<TargetFramework>net48</TargetFramework>
		<LangVersion>latest</LangVersion>
		<Server>C:\rustserver</Server>
	</PropertyGroup>

	<ItemGroup>
		<Reference Include="$(Server)\carbon\managed\Carbon.Common.dll" Private="false" />
		<Reference Include="$(Server)\carbon\managed\Carbon.SDK.dll" Private="false" />
		<Reference Include="$(Server)\RustDedicated_Data\Managed\Facepunch.UnityEngine.dll" Private="false" />
		<Reference Include="$(Server)\RustDedicated_Data\Managed\Newtonsoft.Json.dll" Private="false" />
		<Reference Include="$(Server)\RustDedicated_Data\Managed\UnityEngine.CoreModule.dll" Private="false" />
	</ItemGroup>
</Project>
```

```json [carbon/access.json]
{
	"76561198000000000": ["whitelist.bypass"]
}
```

:::

Run `dotnet build -c Release`, copy `MyNetwork.dll` to `carbon/managed/packages` and restart. The console prints `Loading package 'MyNetwork.dll'`. Plugins can use your public types without a `// Reference:` line.

<For edition="carbon minimal">

Assigning `AccessControl.Current` takes the place of Oxide permissions for modules and `[Access]` commands. `oxide.grant` no longer affects those. If you want both, leave that line out.

</For>

## Load plugins from a new kind of file

Derive from [`PluginSource`](/api/carbon-core-pluginsource). Watching the folder, compiling, reloading and unloading come with it. You write the four members in the example above, and change these if the defaults don't fit:

| Member | Default |
| --- | --- |
| `Rate` | `0.2f`, how often in seconds changes are handled |
| `WatcherEnabled` | `true` |
| `BypassFileNameChecks` | `false`. `true` lets the class have another name than the file |
| `Blacklist` | `["backups", "debug"]`, parts of paths to skip |
| `GetKey(path)` | The file name without its extension |

One file can hold many sources: add one `SourceFile` for each to `loader.Sources`. [ZipFileSource](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/PluginSources.cs#L229) does that.

## Everything you can register

[OxidePackage.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Oxide/src/Package/OxidePackage.cs#L112) uses nearly all of these. When you're not sure how one behaves, look there.

### Compiling plugins

| Member | What it lets you do |
| --- | --- |
| `ModLoader.PluginBaseTypes`, `ModLoader.PluginNamespaces` | Accept plugins with other base classes and namespaces |
| `ModLoader.DefaultPluginBaseType` | The base class `c.createplugin` writes |
| `ScriptCompilationThread.SourceTransformers` | Rewrite the source before it compiles |
| `ScriptCompilationThread.ConditionalSymbols` | Add `#if` symbols |
| `Community.Runtime.PluginSources.Register` | Load plugins from new places or formats |

### Loading DLLs

| Member | What it lets you do |
| --- | --- |
| `Services.Assemblies.Converters` | Rewrite an extension or module before it loads. Derive from [`AssemblyConverter`](/api/carbon-managers-assemblyconverter) and return `Success`, `Skip`, or `Fail` to block it |
| `LibraryLoader.Blacklist` | Keep certain assemblies from being found. Takes regular expressions |

### Hooks and commands

| Member | What it lets you do |
| --- | --- |
| `PatchManager.HookAssemblies` | Load hooks from your own DLL |
| `Carbon.Hooks.Updater.RemoteFiles` | Have a hook DLL updated at startup |
| `Community.Runtime.HookManager.LoadHooksFromType` | Load the hook classes nested in one of your types |
| `CommandLibrary.CallerFactories` | Let command methods take your own player class as first argument |
| [`CommandRuleAttribute`](/api/commandruleattribute) | Make attributes that decide who can run a command |

### Players and permissions

| Member | What it lets you do |
| --- | --- |
| [`AccessControl.Current`](/api/carbon-components-accesscontrol) | Decide who may use modules and the admin panel |
| `Localisation.Translator` | Translate the texts Carbon shows to players |
| `CorePlugin.PlayerConnecting`, `CorePlugin.PlayerLanguageChanged`, `PlayerEx.Renamed` | React to a player before any plugin does |

### Time

| Member | What it lets you do |
| --- | --- |
| `Services.Events.Subscribe` | React to [lifecycle events](/devs/internals/events) |
| `Community.Runtime.Scheduler.OnLateUpdate` | Run something every frame |
| `Community.Runtime.ServerInitializing` | Run something once, right before `OnServerInitialized` |
| `CorePlugin.ShuttingDown` | Save when the server stops, after the plugins have |

### Admin panel and web panel

<For edition="carbon vanilla">

| Member | What it lets you do |
| --- | --- |
| `AdminModule.ExtraTabs` | Add tabs |
| `AdminModule.PlayersTab.PlayerOptions` | Add options to a player's page |
| `AdminModule.CarbonTab.ConfigurationOptions` | Add options to the Carbon tab |
| `AdminModule.PluginsTab.ExternalVendorFactory` | Add another place to browse plugins |
| `ImageDatabaseModule.DefaultImages` | Download images for your panels |
| `WebControlPanel.RpcTypes` | Answer calls from the [web panel](/owners/web-panel) |

</For>

<For edition="minimal">

Carbon Minimal has none of these, because it has no admin panel. A package that should also run there must not touch those types.

</For>

### Your own section in config.json

Carbon keeps top-level sections of `carbon/config.json` that it doesn't know. They're in `Community.Runtime.Config.Extensions`.

## Change files or Rust classes before the game loads

Some things have to happen before any of your code can run. You declare them as attributes on the assembly. Startup reads them from the DLL without loading it.

<!-- excerpt: src/Carbon.Components/Carbon.Oxide/src/Package/PackageManifest.cs -->
```cs
[assembly: InjectField("BasePlayer", "IPlayer", typeof(Oxide.Core.Libraries.Covalence.IPlayer))]

[assembly: StartupTask(StartupAction.Delete, "{rust_managed}/Oxide.Core.dll")]
[assembly: StartupTask(StartupAction.MoveMatching, "{rust_managed}", Target = "{extensions}", Filter = "Oxide.Ext.")]
[assembly: StartupTask(StartupAction.CopyIfEmpty, "{rust}/oxide/data", Target = "{carbon}/data")]
```

From [PackageManifest.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Oxide/src/Package/PackageManifest.cs) of the Oxide package. This is how `player.IPlayer` can exist, and how a server that used Oxide keeps its data when it switches.

- `InjectField` adds a public field to a Rust class. Fast storage for one value per player or entity.
- `Delete` removes a file or folder.
- `MoveMatching` moves files whose name contains `Filter`.
- `CopyIfEmpty` copies a folder, but only on a fresh install, when all the targets are empty.

If you only want extra fields for one plugin, a [modifier file](/devs/modifiers) does it without a DLL.

## Move 2.x code to 3.0

Plugins in `.cs` files usually compile without changes on Carbon + Oxide. Extensions, modules and precompiled plugins have to be rebuilt, because types moved.

### Namespaces and types

| In 2.x | In 3.0 |
| --- | --- |
| `using API.Hooks;` | `using Carbon.Hooks;` |
| `using API.Events;` | `using Carbon.Events;` |
| `using API.Commands;` | `using Carbon.Commands;` |
| `using API.Logger;` | `using Carbon.Logging;` |
| `using API.Assembly;` | `using Carbon;` |
| `Oxide.Core.VersionNumber` in Carbon's own API | `Carbon.VersionNumber` |
| `CommunityInternal` | `Community` |
| `[MetadataAttribute.OxideCompatible]` | Delete the line |

### Members

| In 2.x | In 3.0 |
| --- | --- |
| `Community.Runtime.ScriptProcessor` | `Community.Runtime.PluginSources.Scripts` |
| `Community.Runtime.ZipScriptProcessor` | `Community.Runtime.PluginSources.Zips` |
| `Community.Runtime.ModuleProcessor.Modules` | `Community.Runtime.Modules.All` |
| Next frame through `CarbonProcessor` | `Community.Runtime.Scheduler.NextFrame(...)` |
| `Community.Runtime.Core.timer`, `Community.Runtime.Core.permission` | `timer` and `permission` of your own plugin, or `Interface.Oxide` |
| `Permissions` in a module | `AccessControl.Current` |

`Community.Runtime.Events`, `CommandManager` and the other managers still work. They now point at `Services`.

### From an Oxide plugin to a Vanilla one

Carbon Vanilla has no Oxide types at all. A plugin that should run there derives from `VanillaPlugin` and uses these instead:

| With Oxide | Without |
| --- | --- |
| `timer.Once(5f, Run)` | `Community.Runtime.Scheduler.In(5f, Run)` |
| `timer.Every(5f, Run)` | `Community.Runtime.Scheduler.Every(5f, Run)`. Destroy the returned `Delay` in `Unload` |
| `Interface.CallHook("OnMyThing", player)` | `HookCaller.CallStaticHook(HookStringPool.GetOrAdd("OnMyThing"), player)` |
| `server.Command("say hi")` | `ConsoleSystem.Run(ConsoleSystem.Option.Server, "say hi")` |
| `plugins.Find("Armchair")` | `ModLoader.FindPlugin("Armchair")` |
| `IPlayer` | `BasePlayer`, plus `Rename` and `Ban` from `PlayerEx` |
| `using Oxide.Game.Rust.Cui;` | `using Carbon.Components;` |
| `permission`, `lang`, `Config`, data files | Your own code. `AccessControl.Current` connects a permission system to modules and `[Access]` commands |

[Carbon or Vanilla plugin?](/devs/editions) helps you choose.
