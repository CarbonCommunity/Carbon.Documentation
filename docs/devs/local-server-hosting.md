---
title: Local Server Hosting
description: Run a Rust server with Carbon on your own PC so you can build and test plugins.
---

<script setup lang="ts">
import { BugOffIcon, DownloadIcon, ListIcon, PlayIcon, ServerIcon } from 'lucide-vue-next'
</script>

# <ServerIcon class="carbon-icon" /> Local Server Hosting

This page shows you how to run a Rust server with Carbon on your own Windows PC. Use it as your test server while you write plugins.

You will use the [Carbon.QuickStart](https://github.com/CarbonCommunity/Carbon.QuickStart) repository. Its scripts download SteamCMD, the Rust server and Carbon for you.

## Quick start

1. Download the `win` folder from [Carbon.QuickStart](https://github.com/CarbonCommunity/Carbon.QuickStart/tree/main/win).
2. Extract it into a new, empty folder close to the root of your drive, for example `C:\RustDev`.
3. Run `update_production.bat` and wait for it to finish.
4. Open `run.bat` in a text editor, change the settings you need, and save it.
5. Run `run.bat` and wait until the server finishes booting.

::: warning Keep the path short
Windows has a 260-character path limit. Deep folders can make files fail to install or load.
:::

## <DownloadIcon class="carbon-icon" /> Pick a branch

Each `update_*.bat` file installs a different Carbon build. Run the one you want. Run it again later to update.

| Script | Carbon build | Use it when |
| --- | --- | --- |
| `update_production.bat` | Production (stable) | You want what most servers run. |
| `update_edge.bat` | Edge (latest `main` commits) | You need the newest features and fixes. |
| `update_preview.bat` | Preview (`experimental` branch) | You test experimental features. |
| `update_rustbeta_staging.bat` | Rust staging | You test against Rust's staging branch. |

::: info Carbon 3.0
Carbon 3.0 is currently on the edge build. If you use `update_edge.bat`, read the [Carbon 3.0 migration notes](/devs/project/carbon-3-migration) first.
:::

## <ListIcon class="carbon-icon" /> What the scripts do

An `update_*.bat` script does three things:

1. Installs or updates SteamCMD in `<root>/steam`.
2. Installs or updates the Rust dedicated server in `<root>/server`.
3. Downloads the matching Carbon build into `<root>/server`, which creates the `carbon` folder.

`<root>` is the folder you extracted the files into.

## <PlayIcon class="carbon-icon" /> Run your server

`run.bat` starts the server. Edit it before the first run to set:

- The server name and ports.
- The RCON port and password, if you want to use RCON tools such as the [Control panel](/tools/control-panel/). Use your own password, not an example value.
- The world size and seed, if you want something specific.

Then run `run.bat`. When the console says the server has started, you can connect with the Rust client using `client.connect localhost:<port>` in the F1 console.

## Where things go

These paths are relative to `<root>/server`.

| Path | What it holds |
| --- | --- |
| `carbon/plugins` | Your plugin `.cs` files. Carbon loads and reloads them automatically. |
| `carbon/configs` | Plugin config files. |
| `carbon/data` | Plugin data files. |
| `carbon/lang` | Plugin language files. |
| `carbon/extensions` | Compiled extension DLLs. |
| `carbon/logs` | Carbon log files. |
| `carbon/config.json` | Carbon's own settings. |
| `Carbon.targets` | The MSBuild file your IDE project imports. See [Creating your project](/devs/creating-your-project). |

## <BugOffIcon class="carbon-icon" /> Attach a debugger (optional)

You can attach a debugger to the server's Mono runtime. Carbon's release includes a `doorstop_config.ini` in the server folder. Open it and change the `[UnityMono]` section:

```ini
[UnityMono]
debug_enabled=true
debug_suspend=false
debug_address=127.0.0.1:55555
```

| Key | Default | What it does |
| --- | --- | --- |
| `debug_enabled` | `false` | Turns on the Mono debugger server. |
| `debug_suspend` | `false` | Pauses the server at startup until a debugger attaches. |
| `debug_address` | `127.0.0.1:55555` | The address and port your IDE connects to. |

Start the server, then attach from your IDE. In Rider and in Visual Studio (with the Unity tools installed), use the option to attach to a Unity or Mono process and enter the address above.

::: danger debug_suspend
With `debug_suspend=true` the server does not start until a debugger attaches. Turn it off when you are done.
:::

::: warning Updates overwrite this file
Running an `update_*.bat` script reinstalls Carbon and replaces `doorstop_config.ini` with the default. Save your changes somewhere else.
:::

## Related

- [Creating your project](/devs/creating-your-project)
- [Creating your first plugin](/devs/creating-your-first-plugin)
- [Installing Carbon](/owners/installing-carbon) for a full server setup guide
