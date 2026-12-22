---
title: The Carbon Project
description: An overview of how the Carbon codebase is put together, for people who want to read, build or change Carbon itself.
---

# The Carbon Project

This section documents Carbon's own source code: how it is organised, how to build it, how it is tested and how to contribute.
Read it if you want to fix a bug in Carbon, add a hook, or understand what happens under the hood. If you only want to write plugins, start at [Creating your first plugin](/devs/creating-your-first-plugin) instead.

::: info Which version is this?
The `main` branch is the development tree for **Carbon 3.0** (the "edge" build). The stable version server owners run today is Carbon 2.x, built from the `production` branch.
These pages describe `main`. Where 2.x is different, a callout says so. [What changes in 3.0](/devs/project/carbon-3-migration)
:::

## Quick start

```bash
git clone https://github.com/CarbonCommunity/Carbon.git
cd Carbon
setup.bat        # on Linux: ./setup.sh
```

This downloads everything Carbon needs, builds a Debug version and puts it in `release/.tmp/Debug` (`release/.tmp/DebugUnix` on Linux). See [Building from source](/devs/project/building-from-source) for the details.

## What Carbon is

Carbon is a mod loader for **Rust** dedicated servers. It is written in C# and uses [Harmony](https://github.com/pardeike/Harmony) to patch the game at runtime.

- It targets **.NET Framework 4.8** (`net48`), because Rust's server runs on Unity's Mono runtime.
- It uses the newest C# language version (`LangVersion` is `preview`), with polyfills that backfill newer features onto net48.
- It is **x64 only**.
- It is licensed under the **GNU GPL v3**.

## What Carbon is made of

Carbon is split into small projects. Each part that runs on the server becomes its own DLL under the server's `carbon/managed` folder.

| Part | What it does |
| --- | --- |
| **Startup chain** (`Carbon.Preloader`, `Carbon.Startup`, `Carbon.Bootstrap`, `Carbon`) | Starts Carbon inside the Rust server, updates it, patches Rust's assemblies and boots the runtime. |
| **Core** (`Carbon.Common`, `Carbon.SDK`) | The plugin API, the plugin compiler, hooks, managers, CUI and the core modules (admin panel, pickers, image database). |
| **Optional modules** (`Carbon.Modules`) | Extra modules you can turn on, such as Auto Wipe, Stack Manager and Vanish. |
| **Oxide support** (`Carbon.Oxide`, `Carbon.Compat`) | Lets Oxide plugins and Rust HarmonyMods run on Carbon. |
| **Hooks** (`Carbon.Hooks.*`) | The Harmony patches that call plugin hooks like `OnPlayerConnected`. |
| **Tools** (`Carbon.Tools`) | The build script runner, the publicizer, source generators and compiler polyfills. |
| **Tests** (`Carbon.Tests`, `Carbon.Test`) | An end-to-end test suite that runs on a real Rust server. |
| **Native** (`Carbon.Native`) | A small native library written in the Rust programming language, used mainly by the profiler. |

The full list is on [Repository layout](/devs/project/repository-layout).

## Two flavors (3.0)

Carbon 3.0 is built in two flavors from the same source:

- **Carbon** (default) ships the Oxide compatibility package, so Oxide plugins keep working.
- **Carbon Vanilla** leaves all Oxide code out. Only Carbon plugins run.

There is also **Carbon for Ferrite**, a build for Rust's new .NET 11 server. See [Flavors and Ferrite](/devs/project/flavors-and-ferrite).

## Pages in this section

| Page | Read it when you want to... |
| --- | --- |
| [Repository layout](/devs/project/repository-layout) | find where something lives in the repo. |
| [Building from source](/devs/project/building-from-source) | build Carbon and run it on a local test server. |
| [Architecture](/devs/project/architecture) | understand how Carbon boots and which systems run it. |
| [Hook pipeline](/devs/project/hook-pipeline) | understand how hooks are generated, built and loaded. |
| [Extension points](/devs/project/extension-points) | plug your own systems into Carbon. |
| [Flavors and Ferrite](/devs/project/flavors-and-ferrite) | build or target Carbon Vanilla or Carbon for Ferrite. |
| [Carbon 3.0 migration](/devs/project/carbon-3-migration) | move code from Carbon 2.x to 3.0. |
| [Testing](/devs/project/testing) | run or write Carbon's automated tests. |
| [Contributing](/devs/project/contributing) | open a pull request, follow the code style, or add a hook. |

## Links

- Source: [github.com/CarbonCommunity/Carbon](https://github.com/CarbonCommunity/Carbon)
- Issues: [github.com/CarbonCommunity/Carbon/issues](https://github.com/CarbonCommunity/Carbon/issues)
- Discord: [discord.gg/carbonmod](https://discord.gg/carbonmod)

## Related

- [Developers home](/devs/)
- [Hooks reference](/references/hooks/)
- [Release notes](/references/release-notes/)
