---
title: Troubleshooting
description: Fixes for the most common Carbon problems, and where to look when something goes wrong.
---

# Troubleshooting

Answers to the problems server owners hit most often. Start with [where the logs are](#where-are-the-logs), then find your problem below.

## Where are the logs?

Carbon writes its logs to `carbon/logs` in your server root.

| File | What's in it |
| --- | --- |
| `Carbon.Core.log` | The main log: plugin loading, compile errors, hook errors. |
| `Carbon.Preloader.log` | The first step of startup, including self-updates. |
| `Carbon.Startup.log` | Game patching and file cleanup (like the Oxide migration). |
| `Carbon.Bootstrap.log` | Loading Carbon's own components. |
| `Carbon.Harmony.log` | Harmony patching messages. |

For more detail, raise the debug level with `c.debug 2` (or higher), then reproduce the problem. Set it back with `c.debug 0`. `-1` turns debug logging off.

## How do I check which Carbon version I run?

Run these in the server console:

| Command | Shows |
| --- | --- |
| `c.version` | Carbon and Rust version information. |
| `c.build` | The Carbon build you're running. |
| `c.commit` | The Git commit the build was made from. |
| `c.protocol` | The hook protocol the build uses. |

If the console doesn't recognise `c.version`, Carbon isn't loaded. See the next question.

## Carbon doesn't load

You start the server and see no Carbon messages in the console, and `c.version` doesn't work.

1. **Check where you extracted the files.** The archive must go into the folder that contains `RustDedicated.exe` / `RustDedicated`. After extracting you should have a `carbon` folder there, plus:
   - Windows: `winhttp.dll` and `doorstop_config.ini`.
   - Linux: `libdoorstop.so` and `carbon.sh`.
2. **Check you downloaded the right system.** Windows needs the `.zip` (`Carbon.Windows.Release.zip`), Linux needs the `.tar.gz` (`Carbon.Linux.Release.tar.gz`).
3. **Windows:** open `doorstop_config.ini` and make sure it says `enabled = true`.
4. **Linux:** Carbon only loads if the Doorstop environment is set before Rust starts. Either:
   - start the server with `./carbon.sh` and your usual arguments, or
   - run `source carbon/tools/environment.sh` in your start script, right before `./RustDedicated`.

   `environment.sh` sets `LD_PRELOAD` to `libdoorstop.so` and tells Doorstop to load `carbon/managed/Carbon.Preloader.dll`. If your host or container overrides `LD_PRELOAD` after that, Carbon won't load.
5. **Check `carbon/logs`.** If `Carbon.Preloader.log` doesn't exist, Doorstop never started Carbon. Go back to steps 1 to 4.

[LinuxGSM](/owners/linux-gsm) loads `environment.sh` for you.

### "YOUR SERVER IS STILL PATCHED WITH OXIDE"

Carbon found Oxide loaded in the game, so it can't run. The server shuts down after 60 seconds. Verify your Rust files with SteamCMD and restart. See [Moving from Oxide](/owners/oxide-porting).

### "YOU'RE TRYING TO RUN CARBON FOR ... ON A ... MACHINE"

You installed the Windows build on Linux, or the other way round. The server shuts down after 60 seconds. Verify your Rust files, download the build for your system, and extract it again.

### "THE SERVER ASSEMBLY CODE IS NOT PUBLICIZED"

Carbon started, but the game wasn't patched the way Carbon expects. The server shuts down after 60 seconds. This means Unity Doorstop didn't run Carbon's preloader. Recheck the steps above. If it keeps happening, [ask for help](#reporting-a-bug).

## A plugin fails to compile

1. Run `c.plugins` in the console. At the bottom, **failed plugins** lists each broken plugin with the line number and error message.
2. For the full error, check `carbon/logs/Carbon.Core.log`.
3. Common causes:
   - The plugin is outdated for the current Rust version. Look for an update from its author.
   - The plugin needs another plugin or a library (a `.dll`) that isn't installed. The error usually names the missing type.
   - The file was still being written when Carbon tried to compile it ("due to it being in use"). Save it again or run `c.reload PluginName`.
4. After fixing it, run `c.load PluginName` or `c.reload PluginName`.

## An Oxide plugin doesn't work on Carbon

Carbon runs Oxide plugins without changes, but a few plugins rely on Oxide internals.

1. Check `c.plugins` and `carbon/logs/Carbon.Core.log` for the error.
2. Make sure you have the latest version of the plugin.
3. Check that any Oxide extensions it needs (`Oxide.Ext.*.dll`) are in `carbon/extensions`. If an extension can't be converted, the log shows `Failed Oxide extension conversion`.
4. If it still fails, report it (see below). Include the plugin name, version and the full error.

Plugin authors can add Carbon-specific code with `#if CARBON`.

## Harmony mod conflicts

Rust loads Harmony mods from the `HarmonyMods` folder. Carbon also uses Harmony to patch the game. Two patches on the same game method can clash.

1. Run `harmony.mods` to list loaded Harmony mods and how many methods each one patches.
2. Check `carbon/logs/Carbon.Harmony.log` for patching errors.
3. Run `c.hooks loaded` to see which Carbon hooks are active.
4. Remove Harmony mods one at a time until the problem stops, then contact that mod's author.

## Plugins stopped working after a Rust update

1. Verify and update your Rust files with SteamCMD.
2. Start the server. Carbon updates itself to match the new Rust version and downloads hook fixes on boot. See [Auto updates](/owners/auto-updates).
3. If a hook is still broken, check the Carbon Discord for announcements, then restart again later.

## My server shows as modded

Carbon marks the server as modded by default. Run `c.whymodded` to see each reason and its quick fix (for example `c.modding 0`). Run `c.gocommunity` to apply all of them at once.

## I'm moving from Oxide and things are missing

See [Moving from Oxide](/owners/oxide-porting). The automatic copy only runs once, when Carbon's folders are empty. If it was skipped, copy the files by hand.

## Handy console commands

| Command | What it does |
|---|---|
| `c.moddedvars` | Lists every Rust convar you changed from its default. |
| `c.findchat [text]` | Lists the chat commands that Carbon handles. Add text to filter by name. |
| `c.uninstallplugin <name>` | Unloads a plugin and moves its file to the backup folder. |
| `c.installplugin <name>` | Moves a plugin back from the backup folder and loads it. |
| `c.resethooks` | Resets hook statistics (time, fires, memory, lag spikes) so you can measure again. |
| `c.wipeui` | Clears all plugin UI from your own screen. Run it from the F1 console. |

The full list is in the [Commands reference](/references/commands/).

## Reporting a bug

Before you ask, read [How to ask](/how-to-ask). A good report includes:

- The output of `c.version`.
- Your operating system (Windows or Linux) and how you host (own machine, panel, LinuxGSM, Docker).
- What you did, what you expected, and what happened.
- The relevant part of `carbon/logs/Carbon.Core.log` (not a screenshot).
- For lag or crashes, a dev dump. Run `c.devdump` in the console. It records a 5-second profile, adds the server log, and saves a `devdump-xxxxx.zip` in `carbon/temp/`. Use `c.devdump false` to leave the log out.

Report bugs on [GitHub Issues](https://github.com/CarbonCommunity/Carbon/issues) or ask on the [Carbon Discord](https://discord.gg/carbonmod).

## Related

- [Installing Carbon](/owners/installing-carbon)
- [Configuring Carbon](/owners/configuring-carbon)
- [Commands reference](/references/commands/)
- [Moving from Oxide](/owners/oxide-porting)
