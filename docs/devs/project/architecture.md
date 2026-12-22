---
title: Architecture
description: How Carbon boots inside a Rust server and which runtime systems it creates along the way.
---

# Architecture

This page explains how Carbon starts inside a Rust server and how its main systems fit together. Read it if you want to contribute to Carbon, build a package, or debug a startup problem.

::: info Carbon 3.0
This page describes Carbon 3.0, which lives on the `main` branch (edge builds). The stable 2.x line on `production` uses processors and a `CommunityInternal` class instead. See [Carbon 3.0 migration](/devs/project/carbon-3-migration) for the differences.
:::

## The short version

```text
Rust starts
 └─ Doorstop (Unity) or Ferrite preload
     └─ Carbon.Preloader      self-update, then start Carbon.Startup
         └─ Carbon.Startup    patch and publicize Rust's assemblies, run file tasks
             └─ Rust loads, calls Bootstrap.Init_Tier0
                 └─ Carbon.Bootstrap     install Services, load packages, load Carbon.dll
                     └─ Carbon.dll (Initializer)
                         └─ Community.Runtime    config, hooks, plugins, modules
```

Each step is a separate assembly in `carbon/managed`. Each one does a small job and hands off to the next.

## Boot sequence

### 1. Entry point

Carbon has to run code before Rust's own assemblies load.

- **Unity (Windows):** Unity Doorstop is shipped as `winhttp.dll`. Its `doorstop_config.ini` points at `carbon/managed/Carbon.Preloader.dll`.
- **Unity (Linux):** `carbon/tools/environment.sh` preloads `libdoorstop.so` (`LD_PRELOAD`) and points Doorstop at the same `Carbon.Preloader.dll`. `carbon.sh` sets this up for you.
- **Ferrite:** Ferrite calls every preloader in `preload/` first thing. Carbon ships `preload/Carbon.Ferrite.dll`. See [Flavors and Ferrite](/devs/project/flavors-and-ferrite).

### 2. Carbon.Preloader

`Doorstop.Entrypoint.Start()` in `src/Carbon.Components/Carbon.Preloader`:

1. Reads the Carbon config.
2. Runs the self-updater if `SelfUpdating.Enabled` is on. It downloads a newer Carbon build when one exists.
3. Loads `Carbon.Startup.dll` and calls `Startup.Entrypoint.Start()`.

### 3. Carbon.Startup

`Startup.Entrypoint.Start()` in `src/Carbon.Components/Carbon.Startup` prepares Rust before it loads:

1. Preloads shared libraries (Harmony, Roslyn, protobuf and others) and every package in `carbon/managed/packages`.
2. Reads package manifests: `[assembly: StartupTask]` file tasks and `[assembly: InjectField]` fields.
3. Starts the native profiler (CarbonNative).
4. Patches Rust's assemblies in memory with the publicizer. Private members become public, package fields are injected, and a call to `Carbon.Bootstrap.Initialize` is added to Rust's `Bootstrap.Init_Tier0`.
5. Runs file tasks (move, rename, delete, copy-if-empty). For example, it renames the old `carbonauto.cfg` to `config.auto.json`.

With `DeveloperMode` on, the patched assemblies are also written to disk so you can reference them in your IDE.

### 4. Carbon.Bootstrap

Rust now loads and calls `Carbon.Bootstrap.Initialize()` from `Bootstrap.Init_Tier0`. This is the first Carbon code that runs inside the game. It:

1. Creates a Harmony instance and points Harmony's log at `carbon/logs/Carbon.Harmony.log` (it deletes the old log first).
2. Calls `Services.Install()`, which creates the process-wide managers (see below).
3. Applies its own Harmony patches.
4. Waits for the `CarbonEvent.StartupShared` event (Rust's shared startup). When it fires, Bootstrap:
   - creates the `AssemblyManager` (`Services.InstallAssemblies()`),
   - adds the HarmonyMod compatibility manager,
   - loads every package from `carbon/managed/packages`,
   - loads `Carbon.dll`.

Packages load before `Carbon.dll` on purpose. That way they can register into Carbon's [extension points](/devs/project/extension-points) before Carbon starts.

### 5. Carbon.dll (Initializer)

`Carbon.dll` contains one class: `Carbon.Core.Initializer`, an `ICarbonComponent`. In `OnLoaded` it:

1. Checks that the build matches the OS (a Windows build on Linux stops the server).
2. Checks that Rust's assemblies are publicized. If not, Doorstop did not run and the server stops.
3. Creates the runtime: `Community.Runtime = new Community()`, then `Community.Runtime.Initialize()`.

### 6. Community.Runtime

`Community.Initialize()` in `Carbon.Common` boots the runtime:

1. Loads `carbon/config.json` and the profiler config.
2. Fires `CarbonEvent.CarbonStartup`.
3. Loads the [Vault](/devs/features/vault).
4. Calls `InstallRuntime()`, which creates the runtime systems.
5. Calls `InstallLibraries()` and fires `CarbonEvent.LibrariesInstalled`.
6. Fires `CarbonEvent.CarbonStartupComplete` and starts the web control panel.

Once the hook manager has installed its hooks (`CarbonEvent.HooksInstalled`), Carbon creates the Core plugin, initializes modules, runs `+carbon.onboot` commands and `cfg/server.cfg`, then loads all plugins.

## Services

`Carbon.Managers.Services` is a static class. It holds managers that are created once, early in boot, and survive Carbon reloads. They live on a persistent `Carbon` GameObject.

| Property | Type | What it does |
| --- | --- | --- |
| `Events` | `EventManager` | Carbon's event bus (`CarbonEvent`). |
| `Commands` | `CommandManager` | Registers and runs chat, console and RCon commands. |
| `FileWatcher` | `FileWatcherManager` | Watches folders for changed files. Enabled after startup completes. |
| `Analytics` | `AnalyticsManager` | Version, protocol, platform and branch info, plus analytics. |
| `Downloads` | `DownloadManager` | HTTP downloads (used by the hook updater). |
| `Assemblies` | `AssemblyManager` | Loads components, packages, extensions, hooks and modules. Exists once `StartupShared` ran. |

## Runtime systems

`Community.Runtime` is the single `Community` instance. Its runtime systems live on a `Carbon.Runtime` GameObject and are rebuilt when Carbon reloads.

| Property | Type | What it does |
| --- | --- | --- |
| `PluginSources` | `PluginSources` | Watches and compiles plugin sources: `.cs` scripts, `.cszip` packages and (debug builds) dev folders. |
| `HookManager` | `PatchManager` | Loads hook assemblies and installs hooks on demand. See [Hook pipeline](/devs/project/hook-pipeline). |
| `Scheduler` | `Scheduler` | Main-thread queue: `NextFrame`, `In`, `Every`, and the `OnLateUpdate` event. |
| `Modules` | `ModuleRegistry` | Every loaded module (`Modules.All`, `Count`, `EnabledCount`). |
| `Core` | `CorePlugin` | The built-in Core plugin with the `c.*` commands. |
| `Config` | `Config` | The parsed `carbon/config.json`. |

These properties forward to `Services`, so older code keeps working: `Events`, `CommandManager`, `Analytics`, `Downloader` and `AssemblyEx`.

## Plugin base classes

| Base | Assembly | What it adds |
| --- | --- | --- |
| `Carbon.Plugins.Plugin` | `Carbon.Common` | Hooks, logging, Carbon CUI. |
| `VanillaPlugin` | `Carbon.Common` | The `cmd` command library and command attributes. No Oxide. |
| `Oxide.Core.Plugins.Plugin` | `Carbon.Oxide` | Oxide libraries: `permission`, `lang`, `timer`, `webrequest`, `Config`. |
| `RustPlugin` | `Carbon.Oxide` | `rust`, `server`, `player`, chat and console printing. |
| `CarbonPlugin` | `Carbon.Oxide` | Carbon's default base. Derives from `RustPlugin`. |

`CarbonPlugin` only exists in the default flavor. Carbon Vanilla plugins derive from `VanillaPlugin`.

## Assemblies at a glance

| Assembly | Role |
| --- | --- |
| `Carbon.Preloader` | Self-updates, then starts `Carbon.Startup`. |
| `Carbon.Startup` | Patches and publicizes Rust's assemblies before they load. |
| `Carbon.SDK` | Low-level shared types: `CarbonEvent`, `Command`, hook attributes, addon contracts, package attributes. |
| `Carbon.Bootstrap` | Installs `Services`, loads packages, then `Carbon.dll`. |
| `Carbon` | `Initializer`, which creates `Community.Runtime`. |
| `Carbon.Common` | Everything else: plugin API, compiler, hooks, managers, modules, CUI. |
| `Carbon.Compat` | Converts HarmonyMods so they load under Carbon. |
| `Carbon.Modules` | The optional modules (Admin Extensions, AutoWipe, Gather Manager, Selective EAC, Stack Manager, Vanish, Whitelist). |
| `Carbon.Oxide` | The Oxide compatibility package. Not in Carbon Vanilla. |
| `Carbon.Hooks.Base` / `Carbon.Hooks.Community` | Carbon's own hooks. Shipped in every flavor. |
| `Carbon.Hooks.Oxide` | Generated Oxide hooks. Not in Carbon Vanilla. |

For where each project lives in the repository, see [Repository layout](/devs/project/repository-layout).

## Related

- [Hook pipeline](/devs/project/hook-pipeline)
- [Extension points](/devs/project/extension-points)
- [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
- [Carbon 3.0 migration](/devs/project/carbon-3-migration)
