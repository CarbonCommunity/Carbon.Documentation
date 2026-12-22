---
title: Configuring Carbon
description: Every setting in carbon/config.json, its default value, and the command that changes it.
slug: configuring-carbon
---

# Configuring Carbon

Carbon's main settings live in `carbon/config.json`. This page lists every setting, its default, and what it does.

Plugin and module settings are not here. Plugins use `carbon/configs/`, and modules use `carbon/modules/`.

## Change a setting

1. Open `carbon/config.json` in a text editor.
2. Change the value and save the file.
3. Run `c.loadconfig` in the server console to reload it, or restart the server.

Many settings also have a console command (listed in the tables below). Most of those commands save the file for you. `c.hooklsthreshold`, `c.scriptdebugorigin`, `c.consoleinfo` and `c.profiler.recwarns` don't, so run `c.saveconfig` after them to keep the change.

| Command | What it does |
|---|---|
| `c.loadconfig` | Reloads `carbon/config.json` from disk. |
| `c.saveconfig` | Writes the current settings to `carbon/config.json`. |
| `c.editconfig <file>` | Opens a JSON file in the in-game config editor. Run it from an admin client. Not available on Minimal. |

You can also change most of these settings in the **Carbon** tab of the in-game [admin panel](/owners/modules/admin-module).

::: warning
Settings that Carbon reads during startup (`DeveloperMode`, `SelfUpdating`, `Publicizer`, `Rcon`, `Analytics`) only take effect after a restart.
:::

## General

| Key | Default | What it does | Command |
|---|---|---|---|
| `DeveloperMode` | `false` | Saves the patched Rust assemblies to `carbon/developer/patched_assemblies` on startup. Useful for plugin developers. | `c.developermode` |
| `IsModded` | `true` | Lists the server under the **Modded** tab of the server browser. | `c.modding` |
| `Rcon` | `true` | When `false`, Carbon stops Rust's RCON server from starting. | – |
| `Language` | `"en"` | Default server language for plugin translations. | `c.language` |
| `WebRequestIp` | `null` | Local IP address that plugin web requests are sent from. Leave empty to use the default. | – |

::: tip Want to be listed under Community?
Run `c.whymodded` to see every reason your server is marked as modded. Run `c.gocommunity` to apply all the fixes at once.
:::

## Prefixes

Chat command prefixes. By default there is one prefix, `/`.

```json
"Prefixes": [
  {
    "Value": "/",
    "PrintToChat": false,
    "PrintToConsole": false,
    "SuggestionAuthLevel": 2
  }
]
```

| Key | Default | What it does |
|---|---|---|
| `Value` | `"/"` | The character that starts a chat command. |
| `PrintToChat` | `false` | Echoes the typed command back to the player in chat. |
| `PrintToConsole` | `false` | Prints the typed command, with the player's name, to the server console. |
| `SuggestionAuthLevel` | `2` | Players with at least this auth level get "did you mean" suggestions for mistyped commands. |

## Aliases

Shortcuts that run another console command. For example, `reload MyPlugin` runs `c.reload MyPlugin`.

Default aliases:

| Alias | Runs |
|---|---|
| `carbon` | `c.version` |
| `plugins` | `c.plugins` |
| `reload` | `c.reload` |
| `load` | `c.load` |
| `unload` | `c.unload` |

Manage aliases with these commands:

| Command | Example |
|---|---|
| `c.assignalias <alias> <command>` | `c.assignalias o.reload c.reload` |
| `c.unassignalias <alias>` | `c.unassignalias o.reload` |
| `c.aliases` | Lists all aliases. |

Rules: an alias can't contain spaces, can't start with `c.` or `carbon.`, and can't point to itself. Carbon removes invalid aliases on load. If an alias has the same name as a Rust command, it hides that command until you remove the alias.

## Watchers

Controls whether Carbon notices file changes in `carbon/plugins` and reloads plugins on its own.

| Key | Default | What it does | Command |
|---|---|---|---|
| `ScriptWatchers` | `true` | Loads, reloads and unloads `.cs` plugins when their files change. When `false`, use `c.load`, `c.reload` and `c.unload`. | `c.scriptwatchers` |
| `ZipScriptWatchers` | `true` | Same, for `.cszip` plugin packages. | – |
| `ScriptWatcherOption` | `0` | `0` watches only the top of `carbon/plugins`. `1` also watches subfolders. | `c.scriptwatchersoption` |

## Permissions

| Key | Default | What it does | Command |
|---|---|---|---|
| `PlayerDefaultGroup` | `"default"` | Group every player is in. | `c.default_player_group` |
| `AdminDefaultGroup` | `"admin"` | Group for admins (auth level 2). | `c.default_admin_group` |
| `ModeratorDefaultGroup` | `"moderator"` | Group for moderators (auth level 1). | `c.default_mod_group` |
| `AutoGrantPlayerGroup` | `true` | Adds players to the default group when they join. | `c.autogrant_player_group` |
| `AutoGrantAdminGroup` | `true` | Adds admins to the admin group, and removes them when they lose admin. | `c.autogrant_admin_group` |
| `AutoGrantModeratorGroup` | `true` | Adds moderators to the moderator group, and removes them when they lose moderator. | `c.autogrant_mod_group` |
| `BypassAdminCooldowns` | `false` | Admins skip command cooldowns. | `c.bypassadmincooldowns` |
| `PermissionSerialization` | `0` | Where permission data is stored. `0` = Protobuf files (same as Oxide), `1` = SQLite database, `-1` = not saved at all. | see below |
| `SqlPermissionUserPreload` | `true` | With SQLite storage, loads all users into memory at startup. | – |

To switch storage, use the migration commands instead of editing the value. They copy your groups and users over:

- `c.migrate_perms_sql` moves to SQLite (`server/<identity>/carbon.perms.db`).
- `c.migrate_perms_proto` moves back to Protobuf.

::: info Carbon 3.0
In 3.0, `Permissions` and `Language` belong to the Oxide package, and `BypassAdminCooldowns` moves to `Misc`. Permission data moves to `carbon.users.data` and `carbon.groups.data`. [Learn more](/owners/carbon-3)
:::

## Analytics

| Key | Default | What it does |
|---|---|---|
| `Enabled` | `true` | Sends anonymous usage data that helps the Carbon team find problems. The console shows whether it's on at startup. |

## SelfUpdating

| Key | Default | What it does |
|---|---|---|
| `Enabled` | `true` | Updates Carbon on startup when a newer build is out. |
| `HookUpdates` | `true` | Downloads the latest hooks on startup. When `false`, Carbon uses the hooks already on disk. |
| `RedirectUri` | `null` | Download Carbon from this URL on every startup instead of GitHub. |

See [Auto Updates](/owners/auto-updates) for how this works.

## Debugging

| Key | Default | What it does | Command |
|---|---|---|---|
| `ScriptDebuggingOrigin` | `""` | Replaces the plugin folder path written into debug symbols, so a remote debugger can find the source files. Leave empty unless you debug plugins. | `c.scriptdebugorigin` (Debug builds) |
| `HookLagSpikeThreshold` | `1000` | A hook call longer than this many milliseconds is reported as a lag spike. The command accepts 100–10000. | `c.hooklsthreshold` |
| `TrackHookMemory` | `true` | Tracks how much memory each hook uses. | `c.trackhookmemory` |
| `PreciseHookMemory` | `false` | Measures hook memory exactly using the native profiler. More accurate, but slower. | `c.precisehookmemory` |

## Processors

How often Carbon checks `carbon/plugins` for changes, in seconds.

| Key | Default | What it does | Command |
|---|---|---|---|
| `ScriptProcessingRate` | `0.2` | Check rate for `.cs` plugins. | `c.scriptprocessrate` |
| `ZipScriptProcessingRate` | `0.5` | Check rate for `.cszip` plugins. | `c.zipscriptprocessrate` |

## Publicizer

Carbon makes private members of Rust's assemblies public, so plugins can use them.

| Key | What it does |
|---|---|
| `PublicizedAssemblies` | Assemblies to publicize. Carbon always adds the required ones below. You can add more. |
| `PublicizerMemberIgnores` | Regex patterns for members that stay private. Default: `^HiddenValueBase$`, `` ^HiddenValue`1$ ``, `^Pool$`. |

Required assemblies: `Assembly-CSharp.dll`, `Facepunch.Console.dll`, `Facepunch.Network.dll`, `Facepunch.Nexus.dll`, `Facepunch.Ping.dll`, `Facepunch.Unity.dll`, `Facepunch.Rcon.dll`, `Rust.Localization.dll`, `Rust.Clans.Local.dll`, `Rust.FileSystem.dll`, `Rust.Harmony.dll`, `Rust.Global.dll`, `Rust.Data.dll`, `Fleck.dll`.

## Logging

| Key | Default | What it does | Command |
|---|---|---|---|
| `LogSplitSize` | `2.5` | When `carbon/logs/Carbon.Core.log` reaches this size (MB), it moves to `carbon/logs/archive/` and a new log starts. | `c.logsplitsize` |
| `LogSeverity` | `2` | Which messages are logged. `0` = errors only, `1` = errors and warnings, `2` = errors, warnings and info. Debug messages are controlled by `LogVerbosity` instead. | – |
| `LogFileMode` | `2` | `0` = don't write a log file, `1` = write every 5 seconds, `2` = write immediately. | `c.logfiletype` |
| `LogVerbosity` | `0` | Debug detail level, from `0` to `6`. Use `-1` to turn debug logs off. | `c.debug` |
| `CommandSuggestions` | `true` | Suggests similar commands when one is mistyped. | – |
| `ReducedLogging` | `true` | Hides routine startup and loading messages to keep the console clean. | – |

## Profiler

| Key | Default | What it does | Command |
|---|---|---|---|
| `RecordingWarnings` | `true` | Prints a reminder every 5 minutes while a profiler recording with no set duration is running. | `c.profiler.recwarns` |

The profiler's own settings are in `carbon/config.profiler.json`. See [Profiler](/owners/features/profiler).

## Compiler

| Key | Default | What it does | Command |
|---|---|---|---|
| `EnableProxy` | `true` | Adds stand-ins for features Rust removed, so more old plugins compile. | `c.enableproxy` |
| `CompileTestMode` | `false` | Compiles plugins but doesn't load them. Used to check that plugins compile. | – |
| `UnloadOnFailure` | `false` | If a plugin fails to recompile, unload the running version too. | `c.unloadonfailure` |
| `GenerateInternalCallHookSourceOnFailure` | `true` | Debug builds only. When a plugin fails to compile, saves its generated hook code to `carbon/plugins/debug/` to help bug reports. | `c.gichsof` |
| `ConditionalCompilationSymbols` | `["CARBON", "RUST", "OXIDE_PUBLICIZED"]` | Symbols defined for every plugin. The three defaults are always added. | – |

## Misc

| Key | Default | What it does | Command |
|---|---|---|---|
| `ShowConsoleInfo` | `true` | Shows Carbon's status bar at the bottom of the Windows server console. | `c.consoleinfo` (Windows) |

## Launch switches

Some options are not in `config.json`. You add them to the server's start command instead.

```bash
./RustDedicated -batchmode +server.identity "main" +carbon.onboot "c.modding 0|c.unload SomePlugin" -carbon.datadir "/srv/rust/data"
```

| Switch | What it does |
|---|---|
| `+carbon.onboot "cmd1\|cmd2"` | Runs commands (split by `\|`) when Carbon boots, before plugins load. |
| `+carbon.onserverinit "cmd1\|cmd2"` | Runs commands (split by `\|`) once the server is fully started. |
| `-carbon.scriptdir <path>` | Moves the `carbon/plugins` folder. |
| `-carbon.configdir <path>` | Moves the `carbon/configs` folder. |
| `-carbon.datadir <path>` | Moves the `carbon/data` folder. |
| `-carbon.langdir <path>` | Moves the `carbon/lang` folder. |
| `-carbon.logdir <path>` | Moves the `carbon/logs` folder. |
| `-carbon.moduledir <path>` | Moves the `carbon/modules` folder. |
| `-carbon.extdir <path>` | Moves the `carbon/extensions` folder. |
| `-carbon.modifierdir <path>` | Moves the `carbon/modifiers` folder. |
| `-carbon.profiledir <path>` | Moves the `carbon/profiles` folder (profiler results). |
| `-carbon.carbonconfigdir <path>` | Moves the folder that holds Carbon's own config files. |
| `-carbon.sqlpermsdb <path>` | Moves the SQLite permissions database (default `server/<identity>/carbon.perms.db`). |
| `-carbon.rootdir <path>` | Moves the whole `carbon` folder. You must also point `--doorstop-target-assembly` at `<path>/managed/Carbon.Preloader.dll`. |
| `-harmonydir <path>` | Overrides the location of Rust's `HarmonyMods` folder. |

You can also put `+carbon.onboot` and `+carbon.onserverinit` lines in `cfg/server.cfg`. The full list is in the [Switches reference](/references/switches/).

## Full default config

This is `carbon/config.json` as Carbon creates it on first start.

```json
{
  "DeveloperMode": false,
  "IsModded": true,
  "Prefixes": [
    {
      "Value": "/",
      "PrintToChat": false,
      "PrintToConsole": false,
      "SuggestionAuthLevel": 2
    }
  ],
  "Aliases": {
    "carbon": "c.version",
    "plugins": "c.plugins",
    "reload": "c.reload",
    "load": "c.load",
    "unload": "c.unload"
  },
  "Rcon": true,
  "Language": "en",
  "WebRequestIp": null,
  "Watchers": {
    "ScriptWatchers": true,
    "ZipScriptWatchers": true,
    "ScriptWatcherOption": 0
  },
  "Permissions": {
    "PlayerDefaultGroup": "default",
    "AdminDefaultGroup": "admin",
    "ModeratorDefaultGroup": "moderator",
    "AutoGrantPlayerGroup": true,
    "AutoGrantAdminGroup": true,
    "AutoGrantModeratorGroup": true,
    "BypassAdminCooldowns": false,
    "PermissionSerialization": 0,
    "SqlPermissionUserPreload": true
  },
  "Analytics": {
    "Enabled": true
  },
  "SelfUpdating": {
    "Enabled": true,
    "HookUpdates": true,
    "RedirectUri": null
  },
  "Debugging": {
    "ScriptDebuggingOrigin": "",
    "HookLagSpikeThreshold": 1000,
    "TrackHookMemory": true,
    "PreciseHookMemory": false
  },
  "Processors": {
    "ScriptProcessingRate": 0.2,
    "ZipScriptProcessingRate": 0.5
  },
  "Publicizer": {
    "PublicizedAssemblies": [
      "Assembly-CSharp.dll",
      "Facepunch.Console.dll",
      "Facepunch.Network.dll",
      "Facepunch.Nexus.dll",
      "Facepunch.Ping.dll",
      "Facepunch.Unity.dll",
      "Facepunch.Rcon.dll",
      "Rust.Localization.dll",
      "Rust.Clans.Local.dll",
      "Rust.FileSystem.dll",
      "Rust.Harmony.dll",
      "Rust.Global.dll",
      "Rust.Data.dll",
      "Fleck.dll"
    ],
    "PublicizerMemberIgnores": [
      "^HiddenValueBase$",
      "^HiddenValue`1$",
      "^Pool$"
    ]
  },
  "Logging": {
    "LogSplitSize": 2.5,
    "LogSeverity": 2,
    "LogFileMode": 2,
    "LogVerbosity": 0,
    "CommandSuggestions": true,
    "ReducedLogging": true
  },
  "Profiler": {
    "RecordingWarnings": true
  },
  "Compiler": {
    "EnableProxy": true,
    "CompileTestMode": false,
    "UnloadOnFailure": false,
    "GenerateInternalCallHookSourceOnFailure": true,
    "ConditionalCompilationSymbols": [
      "CARBON",
      "RUST",
      "OXIDE_PUBLICIZED"
    ]
  },
  "Misc": {
    "ShowConsoleInfo": true
  }
}
```

## Related

- [Auto Updates](/owners/auto-updates)
- [CarbonAuto](/owners/features/carbonauto) for `carbon/config.auto.json`
- [Commands reference](/references/commands/)
- [Convars reference](/references/convars/)
- [Switches reference](/references/switches/)
