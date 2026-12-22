---
title: Architecture
description: How Carbon's source code is laid out, why it is built that way, and which file to open first.
---

# Architecture

Carbon gets into the Rust server before the game starts, compiles your plugins with Roslyn, and patches only the game methods those plugins use. These pages follow that path through the source.

You need C# and a rough idea of what [Harmony](/devs/harmony) does. You don't need to know the codebase.

## The projects

Everything is in [one repository](https://github.com/CarbonCommunity/Carbon). `Common` holds most of it. The rest is small and exists because something has to load earlier, later, or not at all. Pick a project to see what it depends on.

<SourceMap />

## Find the code you're after

| You want to know | Open |
| --- | --- |
| What happens when the server starts | [Community.Lifecycle.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Community.Lifecycle.cs#L18), and [How Carbon boots](/devs/internals/boot) |
| How a saved file turns into a running plugin | [PluginSource.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/PluginSource.cs#L147), and [From source to plugin](/devs/internals/compilation) |
| How a plugin is set up and taken down | [ModLoader.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modding/ModLoader.cs#L247) |
| Which method in the game a hook sits on | [the hook reference](/references/hooks/) |
| When that method gets patched | [PatchManager.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Hooking/PatchManager.cs#L340), and [How hooks work](/devs/internals/hooks) |
| What `c.` commands do | [CorePlugin](https://github.com/CarbonCommunity/Carbon/tree/main/src/Carbon.Components/Carbon.Common/src/Carbon/CorePlugin), one file per topic |
| What the plugin base classes offer | [VanillaPlugin.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Plugins/VanillaPlugin.cs), [CarbonPlugin.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Oxide/src/Oxide/CarbonPlugin.cs) |
| Where Oxide support is | [OxidePackage.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Oxide/src/Package/OxidePackage.cs#L112) registers all of it |

## Two objects lead to everything else

**`Services`** is created first and stays for the life of the process, even if Carbon itself is unloaded and loaded again.

| Member | What it does |
| --- | --- |
| [`Services.Events`](/api/carbon-managers-eventmanager) | Tells other code what Carbon is doing. See [Lifecycle events](/devs/internals/events) |
| `Services.Commands` | Holds every chat and console command |
| `Services.FileWatcher` | Watches the folders extensions and modules are in |
| `Services.Downloads`, `Services.Analytics` | Web downloads, usage numbers |
| [`Services.Assemblies`](/api/carbon-managers-assemblymanager) | Loads extensions, modules, packages and hook DLLs |

**`Community.Runtime`** is Carbon while it runs.

| Member | What it does |
| --- | --- |
| [`PluginSources`](/api/carbon-core-pluginsources) | Watches folders and compiles what's in them |
| [`HookManager`](/api/carbon-hooks-patchmanager) | Patches and unpatches hooks |
| [`Modules`](/api/carbon-components-moduleregistry) | The admin panel and the other [modules](/modules/) |
| [`Scheduler`](/api/carbon-components-scheduler) | Next frame, once after a delay, again and again |
| `Core` | The core plugin: `c.` commands and a few hooks |
| `Config` | `carbon/config.json` as an object |

Everything in the first table is also on `Community.Runtime`, so `Community.Runtime.Events` and `Services.Events` are the same object. Extensions and packages can run before `Community.Runtime` exists. They should use `Services`.

## Why it is built like this

**Rust's files stay as they are.** Carbon changes the game's assemblies in memory, on every start. A Rust update can't break an edited file, and you can take Carbon off without a trace in the game's own DLLs.

**A hook that nobody uses costs nothing.** There are hundreds of hooks. The game's method only gets patched when a loaded plugin has a matching method, and goes back to the original when the last one unloads.

**Oxide is an add-on.** The core has no Oxide code. Permissions, timers, config files and the Oxide API sit in one DLL, `carbon/managed/packages/Carbon.Oxide.dll`, which plugs in through public [extension points](/devs/internals/extension-points). Leave that DLL out and you have Carbon Vanilla. It also means anything the Oxide package does, your own package can do.

**Things load in the order they're needed.** The updater must run before the files it replaces are loaded, and the publicizer before Rust is. That's why the start is split over five small assemblies instead of one.
