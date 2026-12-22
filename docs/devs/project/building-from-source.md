---
title: Building from Source
description: How to clone, set up and build Carbon yourself, and run your build on a local Rust test server.
---

# Building from Source

This page shows how to build Carbon from its source code and run it on a local Rust server.
You need this if you want to change Carbon itself. To write plugins, you do not need to build Carbon: see [Local server hosting](/devs/local-server-hosting).

## Quick start

1. Install [Git](https://git-scm.com) and the [.NET SDK](https://dotnet.microsoft.com/download) **10** and **11**.
2. Clone the repository and run setup:

:::tabs
== Windows
```powershell
git clone https://github.com/CarbonCommunity/Carbon.git
cd Carbon
.\setup.bat
```
== Linux
```bash
git clone https://github.com/CarbonCommunity/Carbon.git
cd Carbon
./setup.sh
```
:::

3. Find your build in `release/.tmp/Debug` (Windows) or `release/.tmp/DebugUnix` (Linux).

Setup takes a while the first time, because it downloads Rust's server files from Steam.

## Prerequisites

| Tool | Why you need it |
| --- | --- |
| Git | To clone the repo and its submodules. |
| .NET SDK 10 | Runs the build scripts (`Carbon.Runner`), DepotDownloader and the test runner. |
| .NET SDK 11 | Builds Carbon for Ferrite, which targets `net11.0`. Setup builds it too when Rust's Ferrite files are available. |
| An IDE (optional) | Rider or Visual Studio. Open `src/Carbon.slnx`. |

The native library (`src/Carbon.Native`) is optional for normal builds. If it is not built, the build skips it. Building it needs the Rust toolchain (`rustup`), [`cross`](https://github.com/cross-rs/cross) and Podman. Run `tools/build/win/build_native.bat` for that.

## What setup does

`setup.bat` and `setup.sh` run two steps:

1. **Bootstrap** (`tools/build/*/bootstrap`)
   - Initializes the git submodules (`src/Carbon.Native` and `tools/depot`).
   - Builds DepotDownloader.
   - Runs **update**: downloads Rust's server assemblies for Windows and Linux (and the Ferrite versions) into `rust/`, then publicizes them.
2. **Build** (`build_debug_noarchive`): builds Carbon, Carbon Vanilla and Carbon for Ferrite in Debug, without making archives. The Ferrite build is skipped if its Rust files are missing.

If you cloned without submodules, setup fixes that for you. You can also run:

```bash
git submodule update --init --recursive
```

## Build scripts

All scripts are in `tools/build/win` (`.bat`) and `tools/build/linux` (`.sh`). Run them from anywhere; they find the repo root themselves.

| Script | What it does |
| --- | --- |
| `bootstrap` | Submodules, DepotDownloader, then `update`. |
| `update` | Downloads and publicizes Rust's assemblies into `rust/`. |
| `update_release`, `update_staging`, `update_aux01` ... `update_aux04` | `update` for a specific Rust Steam branch. (`update_aux04` is Windows only.) |
| `build_debug`, `build_release`, `build_minimal` | Builds all three flavors in that configuration and makes archives. |
| `build_debug_noarchive`, `build_release_noarchive`, `build_minimal_noarchive` | Same, without archives. Faster for local work. |
| `build` | Builds one configuration and one flavor. See below. |
| `build_profiler`, `build_profiler_noarchive` | Builds the standalone profiler. |
| `build_native` | Builds `Carbon.Native` for Windows and Linux. |
| `test_server` | Windows only. Builds, deploys and starts a local test server. |

On Linux the `build_*` scripts build the `*Unix` configurations (for example `DebugUnix`).

### Build one flavor

```powershell
tools\build\win\build.bat Debug auto auto -noarchive
tools\build\win\build.bat Debug auto auto -noarchive -vanilla
tools\build\win\build.bat Debug auto auto -noarchive -ferrite
```

The arguments are `<Configuration> <Defines> <Tag>` followed by flags. `auto` picks the defines and release tag that match your git branch (see [Release channels](#release-channels)). Ferrite builds get `_ferrite` in the tag, for example `edge_ferrite_build`.

| Flag | What it does |
| --- | --- |
| `-noarchive` | Don't create the `.zip` / `.tar.gz` archive. |
| `-vanilla` | Build Carbon Vanilla (no Oxide package, no Oxide hooks). |
| `-ferrite` | Build Carbon for Ferrite (Rust's .NET 11 server). |
| `-optional` | With `-ferrite`: skip quietly if the Ferrite Rust files are missing. |
| `-clean` | Clean the output and run `dotnet clean` first. Without it, the build is incremental. |
| `-norestore` | Skip the NuGet restore. `-restore` turns it back on. |

## Build configurations

| Configuration | Defines | Use it for |
| --- | --- | --- |
| `Debug` | `DEBUG`, `UNITY_ASSERTIONS`, `WIN` | Local work. Detailed errors, no optimization, warnings allowed. |
| `Release` | `WIN` | What server owners run. Optimized, warnings are errors. |
| `Minimal` | `MINIMAL`, `WIN` | A trimmed build for running plugins: no admin panel, optional modules or CarbonAuto. See [Minimal](/owners/features/minimal). Warnings are errors. |
| `DebugUnix`, `ReleaseUnix`, `MinimalUnix` | Same as above, with `UNIX` instead of `WIN` | Linux builds. |

Use these symbols in code with `#if WIN`, `#if UNIX`, `#if DEBUG` and `#if MINIMAL`.

### Flavor symbols

| Flavor | MSBuild property | Define |
| --- | --- | --- |
| Carbon (default) | none | none |
| Carbon Vanilla | `-p:CarbonVanilla=true` | `VANILLA` |
| Carbon for Ferrite | `-p:CarbonFerrite=true` (or platform `Ferrite`) | `FERRITE`, targets `net11.0` |

More on flavors in [Flavors and Ferrite](/devs/project/flavors-and-ferrite).

### Release channels

The build scripts read your current git branch and add a channel define and release tag. Unknown branches use `main`'s values.

| Git branch | Rust Steam branch | Define | Tag |
| --- | --- | --- | --- |
| `main` | `release` | `EDGE` | `edge_build` |
| `experimental` | `release` | `EXPERIMENTAL` | `experimental_build` |
| `production` | `release` | `PROD` | `production_build` |
| `rust_beta/release` | `release` | `RUST_RELEASE` | `rustbeta_release_build` |
| `rust_beta/staging` | `staging` | `RUST_STAGING` | `rustbeta_staging_build` |
| `rust_beta/aux01` ... `aux04` | `aux01` ... `aux04` | `RUST_AUX01` ... `RUST_AUX04` | `rustbeta_aux01_build` ... |

`bootstrap`, `update` and `test_server` use the same table to pick which Rust branch to download. Pass a Steam branch name to override it, for example `update.bat staging`.

## Where the output goes

| Path | What it contains |
| --- | --- |
| `release/.tmp/<Config>` | The unpacked build, laid out like a server root (`carbon/`, Doorstop files). |
| `release/.tmp/<Config>.Vanilla`, `release/.tmp/<Config>.Ferrite` | The same for the other flavors. |
| `release/Carbon.<OS>.<Config>[.Ferrite][.Vanilla].zip` | Windows archive (not made with `-noarchive`). |
| `release/Carbon.<OS>.<Config>[.Ferrite][.Vanilla].tar.gz` | Linux archive. |

Inside a build folder, the DLLs are in `carbon/managed`, hooks in `carbon/managed/hooks`, optional modules in `carbon/managed/modules` and the Oxide package in `carbon/managed/packages`.

## Run a local test server

On Windows, `test_server.bat` does everything for you:

```powershell
tools\build\win\test_server.bat
```

It will:

1. Download a Rust server into `.tmp/servers/<branch>` the first time (with DepotDownloader).
2. Build Carbon in Debug.
3. Copy the build into the server folder.
4. Turn off self-updating in `carbon/config.json`, so your local build is not replaced by the edge build.
5. Start the server on `QAIsland`, port `28015`, with web RCON on port `28017`.

| Option | What it does |
| --- | --- |
| `-nobuild` | Deploy what is already in `release/.tmp/Debug`, without building. |
| `-update` | Download or validate the Rust server again before starting. |
| `-branch <name>` | Use a different Rust Steam branch. |
| `-level <name>` | Use a different map (`server.level`). |
| `-ferrite` | Use Carbon for Ferrite on Rust's .NET 11 server. |
| `-hooks` | Regenerate the Oxide hooks from `src/Carbon.Hooks/Carbon.Hooks.Generator/.rust/Rust.opj` and build them (`HOOKGEN`), instead of downloading the published hooks. The `.opj` file is not in git, so put it there first. |

### Deploy by hand

On Linux, or with your own server, copy the contents of `release/.tmp/<Config>` into the server's root folder. Then set these in `carbon/config.json` so Carbon does not overwrite your build:

```json
{
  "SelfUpdating": {
    "Enabled": false,
    "HookUpdates": false
  }
}
```

On Linux, start the server through the `carbon.sh` script included in the build. It sets up Doorstop before launching `RustDedicated`.

## Troubleshooting

- **"The Rust files for Ferrite are missing"**: the Rust branch you downloaded has no Ferrite preloader. Use `_build_all`/`build_*` scripts (they skip Ferrite in that case), or run `update` for a branch that has it.
- **Missing Rust types or members**: your `rust/` folder is out of date. Run `update` again.
- **Release build fails on a warning**: Release and Minimal treat warnings as errors. Fix the warning; don't disable it.

::: info Carbon 2.x
On the `production` branch, the build has no flavors: there is no `-vanilla` or `-ferrite` flag, and `test_server.bat` has no `-ferrite` option. `auto` and the release-channel table don't exist there: the `build_*` scripts pass `EDGE edge_build`. `update` only downloads the Unity server files, for the Rust branch you pass (default `release`). The rest of this page works the same way.
:::

## Related

- [Repository layout](/devs/project/repository-layout)
- [Testing](/devs/project/testing)
- [Contributing](/devs/project/contributing)
- [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
