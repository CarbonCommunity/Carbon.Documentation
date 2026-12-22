---
title: Repository Layout
description: Every folder and project in the Carbon repository, with a one-line explanation of what it is for.
---

# Repository Layout

This page lists every folder and project in the [Carbon repository](https://github.com/CarbonCommunity/Carbon) and what it does.
Use it as a map when you look for where a feature lives. It describes the `main` branch (Carbon 3.0).

## Top level

| Path | What it is |
| --- | --- |
| `setup.bat` / `setup.sh` | First-time setup. Runs the bootstrap, downloads Rust's files and builds Debug. |
| `src/` | All C# source code. The solution file is `src/Carbon.slnx`. |
| `tools/build/win`, `tools/build/linux` | Build, update and test scripts. They call the C# scripts in `tools/build/runners`. |
| `tools/build/runners` | The C# scripts (`bootstrap.cs`, `build.cs`, `update.cs`, ...) run by `Carbon.Runner`. |
| `tools/depot` | Git submodule: DepotDownloader, used to download Rust server files from Steam. |
| `tools/helpers` | Files copied into builds: `doorstop_config.ini`, `carbon.sh`, `carbon.ferrite.sh`, `environment.sh`, `Carbon.targets`, and the lists of Rust files to download (`258550_refs.txt`, `258550_ferrite_refs.txt`). |
| `tools/unitydoorstop` | Unity Doorstop binaries for Windows and Linux. Doorstop is what loads Carbon into the Rust server. |
| `rust/` | Rust server reference assemblies, downloaded and publicized by setup. Not in git. |
| `release/` | Build output. Not in git. |
| `docs/` | Design notes: `CARBON-3.md` (3.0 architecture) and `FERRITE.md` (Carbon for Ferrite). |
| `.github/workflows` | GitHub Actions for builds, tests and releases. |

## Components (`src/Carbon.Components`)

These are the parts of Carbon that end up on the server.

| Project | What it does |
| --- | --- |
| `Carbon.Preloader` | First Carbon code to run. Handles self-updating, then starts `Carbon.Startup`. |
| `Carbon.Startup` | Patches, publicizes and (in Developer Mode) exports Rust's assemblies in memory. |
| `Carbon.Bootstrap` | First boot inside the game: sets up the core `Services`, loads packages, then loads `Carbon.dll`. |
| `Carbon.Common` | The core: plugin API, plugin sources and compiler, hooks, managers, core modules, CUI and tools. |
| `Carbon.SDK` | Low-level shared types: events, commands, hook attributes, addon contracts and package attributes. |
| `Carbon.Modules` | Optional modules such as Auto Wipe, Gather Manager, Stack Manager, Vanish and Whitelist. |
| `Carbon.Compat` | Converts Rust HarmonyMods so they can load under Carbon. |
| `Carbon.Oxide` | The Oxide compatibility package. Loaded from `carbon/managed/packages`. Left out of Carbon Vanilla. |
| `Carbon.Proxy` | Small shims that keep older plugins compiling after Rust renames or removes methods. |
| `Carbon.Test` | The in-game test framework (`Carbon.Test.Integrations`) used by the test plugin. |
| `Carbon.Ferrite` | The preloader entry for Carbon for Ferrite (Rust's .NET 11 server). |

The boot entry point itself lives in its own project:

| Project | What it does |
| --- | --- |
| `src/Carbon` | Contains only `Initializer`, which creates `Community.Runtime`. |

## Hooks (`src/Carbon.Hooks`)

| Project | What it does |
| --- | --- |
| `Carbon.Hooks.Base` | Low-level patches Carbon needs to run itself (static and dynamic). |
| `Carbon.Hooks.Community` | Hand-written hooks maintained by the Carbon community. Built with every Carbon build. |
| `Carbon.Hooks.Generator` | Generates Harmony hooks from Oxide's `.opj` hook file (`.rust/Rust.opj`). The `.opj` file is not in git. |
| `Carbon.Hooks.Oxide` | The generated Oxide hooks. A normal build downloads the published DLL for the current protocol from `cdn.carbonmod.gg`. It is only built from generated source with the `HOOKGEN` define. Left out of Carbon Vanilla. |

See [Hook pipeline](/devs/project/hook-pipeline) for how these fit together.

## Tools (`src/Carbon.Tools`)

| Project | What it does |
| --- | --- |
| `Carbon.Runner` | A small .NET 10 app that runs the C# build scripts in `tools/build/runners`. |
| `Carbon.Publicizer` | Makes Rust's private members public in the reference assemblies under `rust/`. |
| `Carbon.SourceGenerators` | Roslyn source generators used while building Carbon (for example, internal hook calls). |
| `Carbon.CompilerPolyfills.Generator` | Backfills newer C# features onto net48. Also shipped so plugins can use them. |
| `Carbon.CompilerPolyfills.Shared` | Shared polyfill sources (such as `System.Index` and `System.Range`). |
| `Carbon.Generator.Shared` | Code shared by the generators, such as `HookStringPool`. |
| `Carbon.Publicizer.Shared` | Code shared by the publicizer. |

## Profiler, native and tests

| Project | What it does |
| --- | --- |
| `src/Carbon.Profiler` | The Mono profiler. Also builds as a standalone Harmony mod. |
| `src/Carbon.Profiler.Tests` | Automated tests for the profiler. |
| `src/Carbon.Profiler.Tests.Harness` | A harness that boots a server to check the profiler works with it. |
| `src/Carbon.Native` | Git submodule: native library written in the Rust programming language. Used mainly by the profiler. |
| `src/Carbon.Tests` | The end-to-end test runner used in CI. See [Testing](/devs/project/testing). |

## Shared build settings (`src/.msbuild`)

Every project imports these files, so you rarely set build options per project.

| File | What it sets |
| --- | --- |
| `Common.props` | `net48` (`net11.0` for Ferrite), `LangVersion` `preview`, x64, code style enforcement, configurations, and the other imports. |
| `Configurations.props` | Debug / Release / Minimal settings, the `WIN` / `UNIX` / `VANILLA` / `FERRITE` defines and the version number. |
| `Protocol.props` | The Carbon protocol number. Builds use it to download the matching published hooks. |
| `References.props`, `ReferencesRust.props`, `ReferencesRustUnity.props` | References to Rust and Unity assemblies in `rust/`. |
| `EngineGlobalUsings.cs` | The `Engine` alias: `UnityEngine` normally, `Ferrite` in Ferrite builds. |
| `Metadata.props`, `AssemblyName.props` | Assembly metadata and naming. |
| `Tasks.targets` | Post-build steps that copy each DLL into `release/.tmp/<Config>` (plus `.Vanilla` or `.Ferrite` for those flavors). |

Other files in `src/`:

| Path | What it is |
| --- | --- |
| `src/.editorconfig` | The code style. Enforced at build time. |
| `src/.run` | Rider run configurations for the test projects. |
| `src/Carbon.Ferrite.slnf` | Solution filter used for Carbon for Ferrite builds. |
| `src/Directory.Build.props` | Turns on `CarbonFerrite` when the platform is `Ferrite`. |

::: info Carbon 2.x
The `production` branch (Carbon 2.x) has the same overall layout, but it has no `Carbon.Oxide` or `Carbon.Ferrite` projects. Oxide support is built into the core there, and `src/Carbon` holds more than `Initializer` (for example `Community`, `PatchManager` and the processors). [What changes in 3.0](/devs/project/carbon-3-migration)
:::

## Related

- [The Carbon Project](/devs/project/)
- [Building from source](/devs/project/building-from-source)
- [Architecture](/devs/project/architecture)
