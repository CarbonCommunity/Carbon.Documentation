---
title: AutoWipe Module
description: Schedule map and full wipes with cron expressions, pick maps from a pool, and run commands or delete files on each wipe.
---

# AutoWipe Module

AutoWipe schedules your wipes for you. You list your wipes with a cron schedule, and the module sets the map, size and seed, runs your commands, and deletes the files you choose.

It is off by default. Use it if you want wipes to happen on a schedule without you logging in.

![AutoWipe Module](/misc/autowipe_a.webp){width=1640px height=502px}

## Quick start

1. In the server console, run `c.setmodule AutoWipe 1`.
2. Open `carbon/modules/AutoWipe/config.json`.
3. Add a wipe to `AvailableWipes` (see the [example config](#example-config)). Make its `Commands` restart the server.
4. Run `c.loadmodule AutoWipe` to load your changes, or restart the server.
5. Run `autowipe.wipes` to check that your wipe is listed.

## How a wipe happens

A wipe takes two steps: a scheduled restart, then the new world on boot.

1. Every 30 seconds, the module checks your wipes. When a wipe's cron time comes up, it runs that wipe's `Commands`. These should restart the server.
2. When the server boots again, the module sees a new wipe. Before the world loads, it:
   - sets the map URL, world size and seed from the wipe,
   - sets the server browser map name from `MapBrowserName`,
   - runs the `PostWipeCommands` for that wipe type (`FullWipe` or `MapWipe`),
   - deletes the files and folders in `PostWipeDeletes` for that wipe type.

After a wipe, there is a one-hour cooldown before another wipe can trigger.

::: warning Times are UTC
Cron times are read in UTC, not your server's local time. The module matches the cron time to a 10-minute window.
:::

::: tip Getting a fresh world
Rust starts a new world when the map, size or seed changes. Set `ServerSeed` to `0` to get a random seed each wipe. If you reuse the same map, size and seed, add the old save files to `PostWipeDeletes`.
:::

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule AutoWipe 1` |
| Turn off | `c.setmodule AutoWipe 0` |
| Config file | `carbon/modules/AutoWipe/config.json` |
| State file | `carbon/modules/AutoWipe/data.json` (last wipe time, current and next wipe) |
| Reload config | `c.loadmodule AutoWipe` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

The module's settings are inside the `Config` object of the config file. The file also has `Enabled` and `Version` fields that Carbon manages.

## Config keys

| Key | Default | What it does |
| --- | --- | --- |
| `WipeChatCommand` | empty | Name of a chat command that tells players when the next wipe is, e.g. `nextwipe`. Empty means no command. |
| `FullWipe.PostWipeCommands` | empty | Console commands to run after a full wipe. |
| `FullWipe.PostWipeDeletes` | empty | Files or folders to delete after a full wipe. |
| `MapWipe.PostWipeCommands` | empty | Console commands to run after a map wipe. |
| `MapWipe.PostWipeDeletes` | empty | Files or folders to delete after a map wipe. |
| `Maps` | `[]` | Map pool. Each entry has `Url` and `Temp`. |
| `AvailableWipes` | `[]` | Your scheduled wipes. See the next table. |

Paths in `PostWipeDeletes` are relative to the server's root folder. You can use `*` in the file name, for example `server/my_server/player.blueprints.*.db`.

### Wipe entry keys

| Key | What it does |
| --- | --- |
| `WipeName` | A name for this wipe. Shown in logs and `autowipe.wipes`. |
| `MapBrowserName` | Map name shown in the server browser. Leave empty for the default. |
| `MapUrl` | URL of a custom map. Use `POOL` to pick a random map from `Maps`. Leave empty for a procedural map. |
| `MapSize` | World size. `0` keeps the server's current size. |
| `ServerSeed` | World seed. `0` picks a random seed. |
| `Cron` | When the wipe runs, as a 5-field cron expression (minute, hour, day, month, weekday) in UTC. |
| `Temp` | If `true`, this wipe is removed from the list after it runs once. |
| `Type (0=fullwipe 1=mapwipe)` | `0` uses the `FullWipe` settings, `1` uses the `MapWipe` settings. |
| `Commands` | Console commands to run when the cron time comes up, before the restart. |

### Map pool entries

| Key | What it does |
| --- | --- |
| `Url` | URL of the map file. |
| `Temp` | If `true`, the map is removed from the pool after it is picked once. |

## Example config

This wipes every Thursday at 18:00 UTC with a random procedural seed. Blueprints are deleted on a full wipe.

```json
{
  "Enabled": true,
  "Config": {
    "WipeChatCommand": "nextwipe",
    "FullWipe": {
      "PostWipeCommands": [],
      "PostWipeDeletes": [
        "server/my_server/player.blueprints.*.db"
      ]
    },
    "MapWipe": {
      "PostWipeCommands": [],
      "PostWipeDeletes": []
    },
    "Maps": [
      {
        "Url": "https://example.com/my-map.map",
        "Temp": false
      }
    ],
    "AvailableWipes": [
      {
        "WipeName": "Weekly Full Wipe",
        "Commands": [
          "say Wipe incoming, restarting in 60 seconds!",
          "restart 60"
        ],
        "MapBrowserName": "",
        "MapUrl": "",
        "MapSize": 4000,
        "ServerSeed": 0,
        "Cron": "0 18 * * 4",
        "Temp": false,
        "Type (0=fullwipe 1=mapwipe)": 0
      }
    ]
  }
}
```

Replace `my_server` with your server identity folder name. To use the map pool instead, set `MapUrl` to `POOL`.

## Commands

All console commands need auth level 2 (owner).

| Command | What it does |
| --- | --- |
| `autowipe.wipes` | Lists all wipes with their number, settings and cron. |
| `autowipe.add "<WipeName>" "<MapBrowserName>" "<MapUrl>" "<MapSize>" "<ServerSeed>" "<Type>" "<Temp>" "<Cron>" "<Commands>"` | Adds a wipe. Separate multiple commands with `\|`. |
| `autowipe.delete <number>` | Deletes a wipe. Use the number from `autowipe.wipes`. |
| `autowipe.maps` | Lists the map pool. |
| `autowipe.addmap "<MapUrl>" <Temp>` | Adds a map to the pool. |
| `autowipe.wipechat <name>` | Changes the wipe chat command until the next restart. |

Players use the chat command set in `WipeChatCommand`, for example `/nextwipe`. It replies with the time until the next wipe.

The chat command is set up when the server starts. If the server restarts within an hour of a wipe, it is not set up until the next restart after that hour.

::: warning Remove pool maps in the config file
`autowipe.deletemap` currently removes an entry from the wipe list, not from the map pool. To remove a map, edit `Maps` in the config file and run `c.loadmodule AutoWipe`.
:::

::: tip Make the chat command permanent
`autowipe.wipechat` does not save the new name to the config. Set `WipeChatCommand` in the config file to keep it after a restart.
:::

## Wipe date in your server name

Put these placeholders in your `server.hostname` or `server.description`. The module replaces them with the last wipe's date and time (UTC).

| Placeholder | Replaced with |
| --- | --- |
| `[WIPE_DAY]` | Day of the month |
| `[WIPE_MONTH]` | Month number |
| `[WIPE_YEAR]` | Year |
| `[WIPE_HOUR]` | Hour |
| `[WIPE_MINUTE]` | Minute |

For example, `My Server (WIPED [WIPE_MONTH]/[WIPE_DAY])` becomes `My Server (WIPED 4/23)`.

The replacement happens when the server sends its info to Steam. You will see a warning in the log when the hostname or description is updated. This is expected.

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
- [Commands reference](/references/commands/)
