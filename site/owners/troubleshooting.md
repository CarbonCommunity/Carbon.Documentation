---
title: Fix a problem
description: Paste a line from your server console and get what it means and what to do. Start-up, plugins, updates, permissions and the admin panel.
---

# Fix a problem

Copy the line from your console into the box. If there’s no message at all, start at [nothing happens](#nothing-happens).

<TroubleFinder>

## Nothing happens

### `c.version` gives no answer

Carbon didn’t load, and Rust started without it. Look for `carbon/logs/Carbon.Preloader.log`. If it doesn’t exist, the loader never ran: the files are in the wrong folder, or a Linux server was started without `carbon.sh`. [The full list of causes](/owners/install#it-doesn-t-load)

### It worked until I updated Rust or my host did

Some panels empty the folder on a reinstall. See if `winhttp.dll` (Windows) or `libdoorstop.so` (Linux) is still next to the server. If it’s gone, [unpack Carbon again](/owners/install#unpack-it-into-the-server-folder). Your plugins are in `carbon` and stay.

### `Permission denied` when I run `./carbon.sh`

The file isn’t marked as a program. Run `bash ./carbon.sh` with your arguments, or run `chmod +x carbon.sh` once.

### A file in `carbon/plugins` is ignored

Carbon loads files that end in `.cs` or `.cszip`, and not from folders inside `carbon/plugins` unless you [turn that on](/owners/plugins#sort-plugins-into-folders). A plugin you unloaded stays off until `c.load` or a restart. If files load only when you type `c.load`, the watcher is off: `c.scriptwatchers 1`.

## The server closes after a minute

### `WE HAVE DETECTED YOUR SERVER IS STILL PATCHED WITH`

…Oxide. Oxide changed Rust’s files and they’re still changed. Run SteamCMD with `validate`, and turn off whatever installs Oxide on each start. [Move from Oxide](/owners/from-oxide)

### `YOU'RE TRYING TO RUN CARBON FOR … ON A …`

You unpacked the archive for the other system. Run SteamCMD with `validate`, then [download](/owners/install#download-carbon) the one for the system your server runs on.

### `THE SERVER ASSEMBLY CODE IS NOT PUBLICIZED.`

Carbon started, but its first step didn’t. Unpack the archive again over your server folder, all of it. If the message stays, `carbon/logs/Carbon.Startup.log` says what went wrong. [Send it to us](/help).

## Plugins that don’t load

### `Failed compiling '…'`

The plugin has an error or doesn’t fit your version of Rust. Get the newest version of it first. After a Rust update, authors often need a day or two.

If you have the newest, the lines below the message say what’s missing:

- `The type or namespace name 'Oxide' could not be found` or `'RustPlugin'`: you’re on Carbon Vanilla. [This plugin needs another edition](/owners/editions#will-this-plugin-run-on-vanilla).
- `The type or namespace name '…' could not be found`: often a missing extension. It’s a `.dll` that goes into `carbon/extensions`. Restart after adding it.
- Something with `does not contain a definition for`: Rust changed and the plugin didn’t yet. Tell the author, with the whole message.

The plugin is off until its file compiles. If an older version worked, put that one back.

### `Failed compiling '…' due to it being in use.`

The file was still being written when Carbon read it. Save it again, or `c.reload` it.

### `Couldn't find required plugin '…' for '…', retrying..`

The second plugin needs the first one. Add it to `carbon/plugins`. If it’s there, it failed itself: check `c.plugins`.

### `Plugin '…' does not match with its file-name '…'.`

Rename the file to the first name in the message, plus `.cs`. Downloads like `Kits (1).cs` cause this.

### `Invalid plugin format in '…'`

The file isn’t a plugin Carbon knows. Check that it’s complete and really a plugin. If it’s a `CarbonPlugin` or an Oxide plugin and you run Carbon Vanilla, [it can’t load there](/owners/editions#will-this-plugin-run-on-vanilla).

### `Failed loading '…'. The plugin doesn't have the Info attribute.`

The line `[Info("Name", "Author", "1.0.0")]` above the class is missing. If you downloaded the plugin, tell its author.

### `Skipping '…': '…' is already loaded under the same name.`

The same plugin is there twice. Delete one of the two files.

### `Plugin … was not found or was typed incorrectly.`

There’s no such file in `carbon/plugins`. Use the file name without `.cs`. For `c.installplugin`, the file has to be in `carbon/plugins/backups`.

### `Failed loading extension '…': it has no ICarbonExtension entry point`

The `.dll` isn’t an extension. It may be a library that belongs to one, or a Harmony mod. Those go into [`HarmonyMods`](/owners/extensions).

## While the server runs

### `Failed to call hook '…' on plugin '…'`

The plugin crashed in the middle of something. The server goes on, the plugin too, but what it wanted to do didn’t happen. The lines below are what its author needs. Once in a while is harmless, many per minute is a reason to unload it.

### `hook '…' took longer than 100ms`

This plugin held up the server for that long. Players notice it as lag. Now and then is normal, for example right after it loads. If the same one comes back all the time, [find out what it does](/owners/performance). `[GC]` at the end means the server was clearing memory at that moment, which may not be the plugin’s fault.

### `is using deprecated hook '…', which will stop working on …`

It works until that date. Update the plugin before then, or tell the author.

### `The current status is FAILURE`

A plugin wants to hear about something in the game that Carbon couldn’t attach to, usually because Rust changed. Restart the server: Carbon fetches repaired hooks on every start. If it stays, look on [Discord](https://discord.gg/carbonmod) whether it’s known.

### My server is listed as Modded

That’s the default, and right for a server with plugins that change the game. Facepunch wants servers listed under Community to play like the original. If yours does:

```console
c.whymodded
```

lists each reason with the command that removes it. `c.modding 0` takes care of Carbon’s own setting and saves it.

## Updates

### `Skipped self-updating since the pending Carbon update needs Rust protocol … and the server is on …`

There’s a new Carbon for a new Rust, and your server still has the old Rust. Update Rust with SteamCMD and start again. Until then everything runs as before.

### `Failed downloading Carbon update from '…', skipping self-update.`

The server couldn’t get the file. On Linux, check that `curl` is installed. Check that the server may reach `github.com`. If you used `c.changeversion`, that build may not exist: undo it with `c.changeversion reset`. Your current version keeps running.

### `Unable to update the hooks at this time, please try again later`

Carbon couldn’t reach `cdn.carbonmod.gg` and uses the hooks it has. Restart later. Nothing is broken unless Rust updated today.

### `Error while loading component from '…'.` `Either the file is corrupt or has an unsupported version.`

A file of Carbon itself is damaged, often by an upload that broke off. Stop the server, delete `carbon/managed` and [unpack the archive again](/owners/install#unpack-it-into-the-server-folder).

## Permissions and the admin panel

### `Couldn't grant permission - permission does not exist.`

The plugin that has this permission isn’t loaded, or the word has a typo. `c.show perms` lists all that exist now.

### `Couldn't grant user permission - user not found, use full name or steam ID.`

Nobody with that name has been on the server. Use the 17-digit SteamID. It works for people who never joined, too.

### `Your auth level is not high enough to use this feature.`

You’re not an owner in Rust. In the server console: `ownerid` with your SteamID, then `server.writecfg`. Leave the server and join again. [How that works](/owners/install#make-yourself-an-owner)

### `/cp` does nothing or is unknown

Carbon Minimal has no admin panel. On the other editions the module may be off: `c.setmodule Admin true`.

### `Failed loading config. JSON file is corrupted and/or invalid.`

You or a program left a mistake in the settings file of a module, `carbon/modules/…/config.json`. Look for a missing comma or quote. Or rename the file: Carbon writes a new one with the defaults on the next start.

</TroubleFinder>

## Where the logs are

All in `carbon/logs`. Each covers one stretch of the start, so the one that ends early tells you where it stopped.

| File | Covers |
| --- | --- |
| `Carbon.Preloader.log` | The loader and Carbon’s own update. Not there? Then Carbon never started. |
| `Carbon.Startup.log` | Preparing Rust in memory, copying from Oxide |
| `Carbon.Bootstrap.log` | Loading Carbon’s parts |
| `Carbon.Harmony.log` | Changes to the game’s code |
| `Carbon.Core.log` | Everything after that. Plugins, errors, hooks. |

For more detail, run `c.debug 2`, repeat what goes wrong and set it back with `c.debug 0`.

## Find the plugin that causes it

When something in the game is off and no message says why:

1. `c.unload *` and try again. If it’s still broken, no plugin does it. Try Rust [without Carbon](/owners/install#take-carbon-off-again) for one start.
2. If it works now, load half of your plugins, for example `c.load Kits Homes Shop`, and try.
3. Keep halving the group with the problem in it. With 60 plugins you know after six rounds.

## Ask someone

Post these three things and you skip the first round of questions: the answer to `c.version`, what you did right before it broke, and `carbon/logs/Carbon.Core.log` as a file. For lag or freezes add a dump:

```console
c.devdump true 10
```

It records ten seconds and saves a zip in `carbon/temp`. Get it before you restart, because that folder is emptied then. It contains your server log, so look through it for passwords first. [Where to ask](/help)
