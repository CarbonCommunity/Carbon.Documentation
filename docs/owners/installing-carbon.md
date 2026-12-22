---
title: Installing Carbon
description: Step-by-step Carbon install for Windows and Linux Rust servers, and how to check it works.
---

# Installing Carbon

This page shows you how to install Carbon on a Windows or Linux Rust dedicated server. It also shows what gets installed and how to check that Carbon is running.

You need a working Rust dedicated server first. Carbon is installed on top of it.

## Install

:::tabs
== Windows

1. Update your Rust server files to the latest version (for example with SteamCMD `app_update 258550 validate`).
2. Download `Carbon.Windows.Release.zip` from [Getting Started](/owners/getting-started#releases) or the [GitHub Releases page](https://github.com/CarbonCommunity/Carbon/releases).
3. Extract the archive into your server's root folder, next to `RustDedicated.exe`. Keep the folder structure as it is in the archive.
4. Start the server the way you normally do. You don't need to change your start command.

Carbon loads through `winhttp.dll`, which the game picks up automatically from the server folder.

== Linux

1. Update your Rust server files to the latest version (for example with SteamCMD `app_update 258550 validate`).
2. Download `Carbon.Linux.Release.tar.gz` from [Getting Started](/owners/getting-started#releases) or the [GitHub Releases page](https://github.com/CarbonCommunity/Carbon/releases).
3. Extract the archive into your server's root folder, next to `RustDedicated`:

   ```bash
   tar -xzf Carbon.Linux.Release.tar.gz -C /path/to/rustserver
   ```

4. Start the server with `carbon.sh` instead of `RustDedicated`. It passes all arguments through:

   ```bash
   cd /path/to/rustserver
   ./carbon.sh -batchmode +server.identity "myserver" +server.port 28015
   ```

If you use your own start script, load Carbon's environment before you start the server:

```bash
source ./carbon/tools/environment.sh
./RustDedicated -batchmode +server.identity "myserver"
```

`environment.sh` sets the variables Carbon needs to load (`DOORSTOP_ENABLED`, `DOORSTOP_TARGET_ASSEMBLY`, `LD_PRELOAD`, `LD_LIBRARY_PATH`) and also sets `TERM=xterm`, which some Docker setups need.

:::

::: tip Using LinuxGSM?
See [LinuxGSM](/owners/linux-gsm) for the LinuxGSM-specific setup.
:::

macOS is not supported.

## Check that it works

Run these in the server console (or over RCON) once the server has booted:

| Command | What it shows |
|---|---|
| `c.version` | Carbon version, platform, protocol, branch and the Rust version. `carbon` is a built-in alias for it. |
| `c.build` | The full build version string. |
| `c.commit` | The Git commit, branch and tag the build was made from. |
| `c.plugins` | Every loaded plugin. |

You should also see Carbon's startup lines in the console, and a `carbon` folder next to your server files.

## What gets installed

The archive puts these files in your server's root folder:

| File | Platform | Purpose |
|---|---|---|
| `winhttp.dll`, `doorstop_config.ini` | Windows | Loads Carbon when the server starts. |
| `libdoorstop.so`, `carbon.sh` | Linux | Loads Carbon when the server starts, and a start script. |
| `carbon/managed/` | Both | Carbon's own files. Auto updates replace these. Don't edit them. |
| `carbon/native/` | Both | Carbon's native library. |
| `carbon/tools/environment.sh` | Linux | Environment setup used by `carbon.sh`. |
| `Carbon.targets` | Both | Used by plugin developers. You can ignore it. |

On first start Carbon creates the rest of the `carbon` folder:

| Folder or file | What's in it |
|---|---|
| `carbon/plugins/` | Your plugins (`.cs` files). Drop a file in and it loads. |
| `carbon/configs/` | Plugin and module config files. |
| `carbon/data/` | Plugin data files. |
| `carbon/lang/` | Plugin translation files. |
| `carbon/extensions/` | Extension DLLs. |
| `carbon/modules/` | Config and data for Carbon's [modules](/owners/modules/what-are-modules). |
| `carbon/logs/` | Carbon's log (`Carbon.Core.log`). Older logs move to `carbon/logs/archive/`. |
| `carbon/temp/` | Temporary files. Cleared on every start. |
| `carbon/config.json` | Carbon's main settings. See [Configuring Carbon](/owners/configuring-carbon). |
| `carbon/config.auto.json` | [CarbonAuto](/owners/features/carbonauto) settings. |
| `carbon/config.profiler.json` | [Profiler](/owners/features/profiler) settings. |

Carbon also creates `carbon/modifiers/` on startup, for [modifiers](/devs/features/modifiers). Some folders only appear when a feature uses them, such as `carbon/profiles/` (profiler recordings) and `carbon/developer/` (with `DeveloperMode` on).

::: tip Custom folders
You can move most of these folders with startup switches like `-carbon.scriptdir` or `-carbon.datadir`. See [Switches](/references/switches/).
:::

## Coming from Oxide

You can install Carbon on a server that used Oxide. On start, Carbon:

- Removes the Oxide DLLs (`Oxide.Core.dll`, `Oxide.Rust.dll` and the others) from `RustDedicated_Data/Managed`.
- Moves `Oxide.Ext.*` extension DLLs into `carbon/extensions/`.
- Copies `oxide/plugins`, `oxide/config`, `oxide/data` and `oxide/lang` into `carbon/plugins`, `carbon/configs`, `carbon/data` and `carbon/lang`. This only happens on a fresh install, while all four `carbon` folders are still empty.

Your `oxide` folder is left in place. Read [Moving from Oxide](/owners/oxide-porting) for the full guide.

## Video walkthrough

<iframe
width="100%"
height="388"
src="https://www.youtube-nocookie.com/embed/htfazTbNsPs"
title="YouTube video player"
frameborder="0"
allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
referrerpolicy="strict-origin-when-cross-origin"
allowfullscreen></iframe>

## Updating and uninstalling

Carbon updates itself when the server starts. See [Auto Updates](/owners/auto-updates).

To remove Carbon:

1. Stop the server.
2. Delete the loader files from your server's root folder: `winhttp.dll` and `doorstop_config.ini` on Windows, or `libdoorstop.so` and `carbon.sh` on Linux. Also delete `Carbon.targets`.
3. Delete the `carbon` folder. Keep a copy of `carbon/plugins`, `carbon/configs` and `carbon/data` if you want your plugins and their data.
4. Verify your game files with SteamCMD (`app_update 258550 validate`).

::: info Carbon 3.0
Carbon 3.0 archives come in two flavors: the default one (runs Oxide plugins) and `.Vanilla` (Carbon plugins only). The Vanilla flavor doesn't clean up an old Oxide install. [Learn more](/owners/carbon-3)
:::

## Related

- [Getting Started](/owners/getting-started)
- [Configuring Carbon](/owners/configuring-carbon)
- [Auto Updates](/owners/auto-updates)
- [Troubleshooting](/owners/troubleshooting)
- [Commands reference](/references/commands/)
