---
title: Carbon settings
description: The settings in carbon/config.json that owners change most, how to change them and which ones need a restart.
---

# Carbon settings

A fresh Carbon needs no setup. When you do want to change something, most settings have a console command that applies at once and saves itself.

## The ones people change

| You want | Type | |
| --- | --- | --- |
| The Community tab instead of Modded | `c.modding 0` | [What else counts](/owners/gameplay#be-listed-as-community) |
| Plugins sorted into subfolders | `c.scriptwatchersoption 1` | `0` goes back to the top folder only |
| No automatic reload when a file changes | `c.scriptwatchers 0` | You then use `c.reload` yourself |
| Admins to skip command cooldowns | `c.bypassadmincooldowns 1` | |
| A short name for a command | `c.assignalias rl c.reload` | Now `rl Vanish` works. `c.aliases` lists them |
| A broken update to stop the old plugin too | `c.unloadonfailure 1` | Normally the running version stays |
| More detail in the log | `c.debug 1` | `0` is normal |

<For edition="carbon minimal">

These two belong to the permission system:

| You want | Type |
| --- | --- |
| Other names for the automatic groups | `c.default_player_group`, `c.default_mod_group`, `c.default_admin_group` |
| Plugin messages in another language | `c.language de` |

</For>

Type a command without a value to see what it is set to now.

## Change the file by hand

Some settings only exist in `carbon/config.json`. Edit the file, save it, then run:

```console
c.loadconfig
```

Do that right away. Carbon writes the whole file again whenever you change a setting with a command, and an edit it hasn't read yet is gone.

### Wait for a restart

These are read while the server starts, so `c.loadconfig` doesn't help:

| Setting | What it does |
| --- | --- |
| `SelfUpdating` | Whether and from where Carbon [updates itself](/owners/updates) |
| `Rcon` | `false` keeps Rust's RCON from starting |
| `Analytics.Enabled` | Whether Carbon sends usage data. See below |
| `Publicizer` | Which game files plugins can see into. Leave it alone unless a plugin's author asks |
| `DeveloperMode` | Extra files for people who write plugins |

## Use another sign than / for chat commands

Add an entry to `Prefixes`. With this one, `!home` works like `/home`:

```json
"Prefixes": [
	{
		"Value": "/",
		"PrintToChat": false,
		"PrintToConsole": false,
		"SuggestionAuthLevel": 2
	},
	{
		"Value": "!",
		"PrintToChat": false,
		"PrintToConsole": false,
		"SuggestionAuthLevel": 2
	}
]
```

`PrintToChat` repeats the command to the player who typed it, `PrintToConsole` writes it to the server console. `SuggestionAuthLevel` is who gets a "did you mean" after a typo: `2` is owners, `0` everyone.

## What Carbon reports about your server

Carbon sends usage data to Google Analytics:

- The versions of Carbon and Rust, your operating system and the branch.
- How many plugins, extensions, modules and hooks are loaded, and how much time and memory the plugins used.
- The name, version and author of a plugin that crashes while loading or holds up the server for more than 100 ms.
- The file path and error when Carbon's own compiler step fails on a plugin.
- That the profiler, the admin panel or the browser panel is used.

It doesn't send the name of your server, players or Steam IDs. To opt out, set `Analytics.Enabled` to `false` and restart. The log then says:

```console
You have opted out from analytics data collection
```

## Every setting

Set what you need and copy the result into `carbon/config.json`.

<ConfigEditor source="config" />

Settings of a plugin are in `carbon/configs`, settings of a module in `carbon/modules/<name>/config.json`. To move any of Carbon's folders, use a [launch switch](/references/switches/).

<style scoped>
td:nth-child(2) code {
  white-space: nowrap;
}
</style>
