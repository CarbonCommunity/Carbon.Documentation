---
title: How Carbon boots
description: Every step from starting the Rust server to a running plugin, with the source and the console output of each.
---

# How Carbon boots

Nine steps sit between starting the server and your plugin's `OnServerInitialized`. Pick one to see what it does and what it prints.

<BootDiagram />

This is the Unity server. On Rust's new engine the first step is different and the rest is the same. See [Ferrite](/devs/internals/ferrite).

## Read a stuck start from the console

The last line you see tells you which step failed.

| Last line in the console | It stopped while |
| --- | --- |
| Nothing from Carbon | Getting into the process. The server runs without Carbon |
| ` Initialized Carbon.Startup ...` | Patching Rust in memory, or Rust itself failed to start |
| `Carbon.Bootstrap loaded.` | Applying Carbon's own patches or loading packages |
| `Rust   ...` with the game's version | Reading hooks, loading modules, running `server.cfg` or compiling the first plugin |
| `Loaded plugin ...` for some plugins | Compiling the plugin that comes next, or loading the map |

Carbon keeps startup short by default. Set `Logging.ReducedLogging` to `false` in [config.json](/owners/config) and it also prints when the runtime, each hook file and the core plugin are done.

## How the call gets into the game

Doorstop only gives Carbon a moment before Unity starts. The game's assemblies aren't loaded yet, so there is nothing to patch with Harmony. Startup uses that moment to leave a door open: it edits `Assembly-CSharp` in memory and replaces the `ret` at the end of `Bootstrap.Init_Tier0`, one of the first game methods to run, with a call to `Carbon.Bootstrap.Initialize`.

<!-- excerpt: src/Carbon.Tools/Carbon.Publicizer.Shared/Patches/Assembly-CSharp.cs -->
```cs
var processor = method2.Body.GetILProcessor();
var instruction = processor.Create(
	OpCodes.Call, assembly.MainModule.ImportReference(method1));
method2.Body.Instructions[method2.Body.Instructions.Count - 1] = instruction;
method2.Body.Instructions.Insert(method2.Body.Instructions.Count, processor.Create(OpCodes.Ret));
```

`method1` is Carbon's, `method2` is Rust's. [Source](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Tools/Carbon.Publicizer.Shared/Patches/Assembly-CSharp.cs#L55)

The same pass makes private members public. That's why your plugins can read `private` fields of the game without reflection. Fields that were private are marked as not serialized, so Unity doesn't suddenly start saving them.

::: details Look at the edited assemblies in a decompiler
Set `DeveloperMode` to `true` in `carbon/config.json` and restart. Startup then writes a copy of each one to `carbon/developer/patched_assemblies`. Reference those in your IDE to get the public members there too.
:::

## Why the map waits for your plugins

Plugins compile before the map loads, so a plugin's hooks are in place for the first entity that spawns. Carbon does this by holding back Rust's asset loading until every plugin has been compiled:

<!-- excerpt: src/Carbon.Components/Carbon.Bootstrap/src/Patches/FileSystem_WarmupHalt.cs -->
```cs
while (!IsReady || !ModLoader.IsBatchComplete)
{
	yield return null;
}
```

`IsReady` turns true when the hooks are installed. [Source](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Bootstrap/src/Patches/FileSystem_WarmupHalt.cs#L16)

For your plugin this means `Init` and `Loaded` run in a server with no map and no entities. Anything that looks for them belongs in `OnServerInitialized`.

## The order inside Community

[`Community.Initialize`](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Community.Lifecycle.cs#L18) is short enough to read in one go. It does this:

1. Reads `carbon/config.json`.
2. Fires `CarbonStartup`. Prints the Carbon logo first if `Logging.ReducedLogging` is off.
3. Loads the [vault](/devs/vault), so that everything after it can read secrets.
4. Creates the plugin sources, hook manager, scheduler and module registry.
5. Prints Carbon's and Rust's versions.
6. Fires `LibrariesInstalled`. The Oxide package sets up permissions here.
7. Fires `CarbonStartupComplete`, which also lets extensions load.

The rest waits for hooks. When they're installed, the core plugin loads, then the modules. Then `server.cfg` runs for the first time and the plugins start compiling.

## Shutting down

When the server quits, Carbon first awaits `OnAsyncServerShutdown` on modules and plugins. With the Oxide package installed, this follows:

1. Prints `Saving plugin configuration and data..` and shuts down the modules.
2. Calls `OnServerShutdown`, then `OnServerSave`, on every plugin.
3. Fires `CorePlugin.ShuttingDown`. The Oxide package saves permissions here.
4. Stops the web panel.
5. Unloads every plugin, which calls `Unload`.

Carbon Vanilla doesn't have the hook that starts this list, so only `OnAsyncServerShutdown` runs there.

[Core.Hooks.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/CorePlugin/Core.Hooks.cs#L32) has the code. What to do in each hook is on [Save data on shutdown](/devs/shutdown).
