---
title: Build from source
description: Get Carbon's source, build it with one script, and run your build on a local Rust server.
---

# Build from source

One script downloads everything and builds Carbon. A second one starts a Rust server with your build on it.

## The first build

You need [Git](https://git-scm.com) and the [.NET SDK](https://dotnet.microsoft.com/download), versions 10 and 11.

<For os="windows">

```powershell
git clone https://github.com/CarbonCommunity/Carbon.git
cd Carbon
.\setup.bat
```

</For>

<For os="linux">

```bash
git clone https://github.com/CarbonCommunity/Carbon.git
cd Carbon
./setup.sh
```

</For>

It gets the submodules, downloads Rust's server DLLs from Steam into `rust`, and makes a Debug build. The result is in `release/.tmp/Debug`, laid out like a server folder. Copy it over a server, or let the script below do that.

The setup also runs `git config --global --add safe.directory *`, which turns off Git's check for who owns a repository on your whole machine. To undo it, run `git config --global --unset-all safe.directory`, and add back any entries you had before.

## Run your build on a server

<For os="windows">

```powershell
tools\build\win\test_server.bat
```

It builds, downloads a Rust server into `.tmp\servers\<branch>` the first time, copies Carbon in and starts it. The map is `QAIsland`, which is small and loads quickly. Join with `client.connect localhost:28015` in the game's F1 console.

| Add | To |
| --- | --- |
| `-nobuild` | Start again without building |
| `-update` | Update the Rust server first |
| `-ferrite` | Use [Rust's new engine](/devs/internals/ferrite) |
| `-hooks` | Use Oxide hooks you [generated yourself](/devs/internals/writing-hooks#where-oxide-s-hooks-come-from) |
| `-branch staging` | Use another Steam branch |
| `-level "Procedural Map"` | Use another map |

It also turns off self-updating and hook updates in that server's config. Without that, Carbon would replace your build with the published one at the next start.

</For>

<For os="linux">

There's no script for this on Linux. Copy `release/.tmp/DebugUnix` over a server and start it with `./carbon.sh`. First set `SelfUpdating.Enabled` and `SelfUpdating.HookUpdates` to `false` in `carbon/config.json`. Otherwise Carbon replaces your build with the published one at the next start.

</For>

## Build again after a change

The scripts are in `tools/build/win` and `tools/build/linux` and have the same names, ending in `.bat` or `.sh`.

| Script | Builds |
| --- | --- |
| `build_debug_noarchive` | All flavors, Debug. What the setup runs |
| `build_debug`, `build_release`, `build_minimal` | All flavors, and packs each into an archive in `release` |
| `build` | Exactly one, from the arguments below |

All flavors means Carbon, Carbon Vanilla, and Carbon for Ferrite if its files are there. For day-to-day work one is enough:

<For os="windows">

```powershell
tools\build\win\build.bat Debug auto auto -noarchive
```

</For>

<For os="linux">

```bash
./tools/build/linux/build.sh DebugUnix auto auto -noarchive
```

</For>

The three arguments are the configuration, extra compiler symbols, and the release tag. `auto` picks what fits your Git branch.

| Configuration | For |
| --- | --- |
| `Debug` | Development. More commands and more detailed errors |
| `Release` | What servers run. Warnings are errors |
| `Minimal` | [Carbon Minimal](/devs/editions). Warnings are errors |

Add `Unix` to any of them for Linux: `DebugUnix`, `ReleaseUnix`, `MinimalUnix`.

| Flag | Does |
| --- | --- |
| `-vanilla` | Builds Carbon Vanilla |
| `-ferrite` | Builds for Ferrite. Works together with `-vanilla` |
| `-noarchive` | Skips the `.zip` or `.tar.gz` |
| `-clean` | Deletes the old output first |
| `-norestore` | Skips NuGet |

## When Rust updates

Carbon compiles against Rust's DLLs in the `rust` folder. Get new ones with:

<For os="windows">

```powershell
tools\build\win\update.bat
```

</For>

<For os="linux">

```bash
./tools/build/linux/update.sh
```

</For>

Without an argument it takes the Steam branch that belongs to your Git branch:

| Carbon branch | Rust branch | Released as |
| --- | --- | --- |
| `main` | `release` | `edge_build` |
| `production` | `release` | `production_build` |
| `rust_beta/release` | `release` | `rustbeta_release_build` |
| `rust_beta/staging` | `staging` | `rustbeta_staging_build` |
| `rust_beta/aux01` to `aux04` | `aux01` to `aux04` | `rustbeta_aux01_build` and so on |

`update.bat staging` takes another one. `-unity` leaves out the Ferrite files.

## Work in an IDE

Open `src/Carbon.slnx`. For Ferrite, open `src/Carbon.Ferrite.slnf`. Build with the script once before that, because some files are written by it, such as `Build.cs` with the version and commit.

`build_native` is only for the profiler's native library, which is written in the Rust language. You need Podman, `rustup` and `cross` for that. Everything else works without it.

If something doesn't build, run the setup script again. It gets the submodules and Rust's DLLs again.
