---
title: Ferrite
description: Run Carbon on Rust's new .NET 11 server, and what is different there for owners, plugins and Carbon's own code.
---

# Ferrite

Ferrite is the engine Rust's server runs on in Facepunch's `new-engine` branches: .NET 11, without Unity. Carbon has its own build for it, and most plugins run there unchanged.

If you don't know whether you have it, you don't. The normal Rust server is the Unity one.

## Install it

1. Download the server from one of Rust's `new-engine` branches.
2. Download a Carbon archive that ends in `.Ferrite` from a Ferrite release.
3. Extract it into the server's folder and start `RustDedicated` as always.

Take the Carbon release that matches the branch:

| Rust branch on Steam | Carbon release |
| --- | --- |
| `new-engine`, `new-engine-release` | [production_ferrite_build](https://github.com/CarbonCommunity/Carbon/releases/tag/production_ferrite_build) |
| `new-engine-release`, newest Carbon | [edge_ferrite_build](https://github.com/CarbonCommunity/Carbon/releases/tag/edge_ferrite_build) |
| `new-engine-staging` | [rustbeta_staging_ferrite_build](https://github.com/CarbonCommunity/Carbon/releases/tag/rustbeta_staging_ferrite_build) |

The archive has two things in it: the `carbon` folder and `preload/Carbon.Ferrite.dll`. Carbon writes nowhere else. To remove it, delete both. There's no need to verify the game files.

To start once without Carbon, add `-carbon.disable`.

## What you'll notice

| | Unity server | Ferrite server |
| --- | --- | --- |
| Gets started by | Doorstop (`winhttp.dll` or `carbon.sh`) | Ferrite, which runs every DLL in `preload` |
| Start on Linux | `./carbon.sh` | `./RustDedicated`. There is a `carbon.sh`, but it only starts that |
| Reloading plugins | Old versions stay in memory until a restart | Old versions are really unloaded |
| Rust's edited assemblies | Only in memory | Cached in `local/preload/patched` |
| Profiler | Can also look into the game's code | Only plugins, modules and extensions. Timings are for the main thread |

If Carbon fails while starting, the server stops with exit code 70, so it never runs half patched. If the `carbon` folder is missing, the console says `Carbon isn't installed: no '...'. The server starts without Carbon.`

## For plugin authors

Plugins are compiled against the new engine from the same source. Before that, Ferrite's own `ModFix` rewrites the parts of the Unity API that have moved, and a file with `using UnityEngine;` gets `using Ferrite;` as well.

Where you need different code, test for it:

```cs
#if FERRITE
	// Ferrite only
#else
	// Unity only
#endif
```

DLLs that were built for Unity, meaning extensions, modules and the libraries in `carbon/managed/lib`, are adapted when they load. Keep libraries in that folder. In the server's own `bin` folder, something else may load them first, without the changes.

Because plugins are really unloaded, a static field or event in the game that still points at your plugin keeps the old version alive. Clean up in `Unload`, as you should anyway.

## For Carbon's own code

One codebase builds both. The Ferrite build targets `net11.0` instead of `net48` and defines `FERRITE`.

- Write `Engine.Object` where you need the full name of an engine type. It means `UnityEngine` in one build and `Ferrite` in the other. [EngineGlobalUsings.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/.msbuild/EngineGlobalUsings.cs)
- Use `#if FERRITE` where the runtimes really differ.
- The entry point is [Carbon.Ferrite/src/Preloader.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Ferrite/src/Preloader.cs#L13). It calls the same `Doorstop.Entrypoint.Start` as on Unity, so [the boot](/devs/internals/boot) is the same from there.
- Startup's changes to Rust's assemblies are handed to Ferrite, which applies them and caches the result until something changes.
- Oxide's hooks come from one list, made for Unity. The generator finds the same spots in Ferrite's build and leaves out hooks it can't place for certain.

Build and run it:

```powershell
tools\build\win\build.bat Debug auto auto -ferrite
tools\build\win\test_server.bat -ferrite
```

Rust's Ferrite files have to be there first. `tools\build\win\update.bat` gets them along with the Unity ones. [Build from source](/devs/internals/building) has the rest, and [docs/FERRITE.md](https://github.com/CarbonCommunity/Carbon/blob/main/docs/FERRITE.md) in the repository goes deeper.
