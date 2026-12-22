---
title: Admin Module
description: The in-game Carbon admin panel for managing players, entities, plugins, modules and server settings.
---

# Admin Module

The Admin module adds an in-game admin panel to your server. Use it to manage players, entities, permissions, plugins, modules and Carbon settings without typing console commands.

## Quick start

1. In the server console (or RCON), make yourself an owner:
   ```bash
   ownerid <your-steam-id>
   server.writecfg
   ```
2. Reconnect to the server so your new auth level applies.
3. Type `/cp` or `/cpanel` in chat (or `cp` in the F1 console).

The first time you open it, a welcome screen appears. After that you land on the first tab you have access to. Run the command again to close the panel.

## Overview

| | |
|---|---|
| Module ID | `Admin` |
| Enabled by default | Yes |
| Can be disabled | Yes (`c.setmodule Admin false`) |
| Marks server as modded | No |
| Config file | `carbon/modules/Admin/config.json` |
| Data file | `carbon/modules/Admin/data.json` |

::: info Minimal builds
The admin panel isn't included in the [Minimal](/owners/features/minimal) build of Carbon.
:::

## Who can open the panel

By default only players with auth level 2 (`ownerid`) can open the panel. You can change this with `MinimumAuthLevel` and `MaximumAuthLevel` in the config. For example, set `MinimumAuthLevel` to `1` to let moderators (`moderatorid`) in.

Anyone inside that auth level range can use **every tab**.

::: danger
Don't set `MinimumAuthLevel` to `0`. Every player has auth level 0, so every player would get full access to the panel.
:::

The `adminmodule.*` permissions (listed [below](#permissions)) only matter for players who can already open the panel. Giving a permission to a normal player does not let them open it. Only the auth level check decides that, unless a plugin overrides it with the `CanAccessAdminModule` hook.

## Tabs

### Carbon

![Carbon Tab](/misc/admin_a.webp){width=1640px height=502px}

Live server information and settings:

- **Server settings:** host name, maximum players, map level.
- **Info:** Carbon version, hook counts, loaded plugins.
- **Console:** recent log lines and a box to run server commands. Hide it with `HideConsole`.
- **Quick Actions:** your own buttons that run commands (see [Quick actions](#quick-actions)).
- **Carbon config:** modded flag, script watchers, logging, language, permission groups, conditionals and more. Changes save to `carbon/config.json` right away.

### Players

![Players Tab](/misc/admin_b.webp){width=1640px height=502px}

Lists online and offline players with a search bar. Select a player to:

- Kick, ban, or mark them hostile.
- Teleport to them, teleport them to you, or to an item they own.
- Loot, strip, or respawn them.
- Lock their main, belt or wear inventory.
- Blind or unblind them, refill their stats ("Empower Stats").
- View and edit their crafting queue, player flags and permissions.

### Entities

![Entities Tab](/misc/admin_c.webp){width=1640px height=502px}

Search the world for entities by name or type. Filters include Players, Containers, Deployables, Collectibles, NPCs and I/O. Select an entity to:

- Kill it (normally or gibbed).
- Teleport to it, or bring it to you.
- Loot containers and open fuel tanks.
- Change its owner, flags, and health.
- Jump to its parent or child entities, or view CCTV cameras.

### Permissions tab

![Permissions Tab](/misc/admin_d.webp){width=1640px height=502px}

Grant or revoke permissions for players and groups. You can also create, edit, duplicate and delete groups, and set parent groups.

::: info Carbon 3.0
The Permissions tab comes from the Oxide compatibility package. It's missing in the Carbon Vanilla flavor. [Learn more](/owners/carbon-3)
:::

### Modules

![Modules Tab](/misc/admin_e.webp){width=1640px height=502px}

Lists core and other modules. Toggle a module on or off, or click **Edit Config** to change its settings in the panel. Saving reloads the module. See [What are Carbon Modules?](/owners/modules/what-are-modules).

### Environment

Change the time of day and in-game date, weather presets, wind, rain, thunder, rainbows, ocean level and scale, atmosphere and clouds.

### Plugins

![Plugins Tab](/misc/admin_f.webp){width=1640px height=502px}

Browse, install, update and remove plugins. It has three sources:

- **Installed:** plugins on your server.
- **Codefling:** free plugins, plus paid plugins you own once you link your Codefling account.
- **uMod:** free uMod plugins. This source is **off by default**.

To turn on the uMod source, open the panel's **Configuration** page (gear button, top right) and untick **Disable uMod (Plugins tab)**.

::: info Carbon 3.0
The uMod toggle is renamed to **Disable external vendor**. The Carbon Vanilla flavor has no uMod browser. [Learn more](/owners/carbon-3)
:::

### Profiler

Open it with the purple graph button at the top right. It shows results from the Carbon profiler and lets you start, stop, import and export recordings. See [Profiler](/owners/features/profiler).

### Configuration page

Open it with the green gear button at the top right. Here you can:

- Show or hide tabs, then click **Apply Changes**.
- Toggle the uMod source and plugin icons in the Plugins tab.
- Toggle the two spectating options.
- Customize the panel: background blur, image and opacity, and colors.
- Browse Rust convars and [Carbon Auto](/owners/features/carbonauto) variables.
- Browse items and spawn them into your inventory (amount, skin, custom name, blueprint).

::: tip
Convar changes made here aren't saved. Put them in `server/<identity>/cfg/server.cfg` to keep them.
:::

## Configuration

File: `carbon/modules/Admin/config.json`. Edit it in the **Modules** tab, or by hand and then run `c.reloadmodule Admin`.

```json
{
  "Enabled": true,
  "Config": {
    "OpenCommands": ["cp", "cpanel"],
    "MinimumAuthLevel": 2,
    "MaximumAuthLevel": 2,
    "SpectatingInfoOverlay": true,
    "SpectatingEndTeleportBack": false,
    "QuickActions": [],
    "HideConsole": false,
    "PlayPMSound": true,
    "PMSound": "assets/prefabs/locks/keypad/effects/lock.code.unlock.prefab"
  },
  "Version": "..."
}
```

| Key | Default | What it does |
|---|---|---|
| `OpenCommands` | `["cp", "cpanel"]` | Chat and console commands that open the panel. |
| `MinimumAuthLevel` | `2` | Lowest auth level that can open the panel (0–3). |
| `MaximumAuthLevel` | `2` | Highest auth level that can open the panel (0–3). |
| `SpectatingInfoOverlay` | `true` | Meant to show an info overlay while spectating. Not used by the current panel. |
| `SpectatingEndTeleportBack` | `false` | Meant to teleport you back after spectating. Not used by the current panel. |
| `QuickActions` | `[]` | Custom buttons on the Carbon tab. See below. |
| `HideConsole` | `false` | Hide the console section of the Carbon tab. |
| `PlayPMSound` | `true` | Play a sound when a player gets a private message from the panel. |
| `PMSound` | keypad unlock effect | The effect prefab used for that sound. |

::: warning Auth level range
If your auth level is above `MaximumAuthLevel`, you can't open the panel. Raise `MaximumAuthLevel` if you set it lower than your own level.
:::

Panel appearance (background, colors, hidden tabs) is stored in `carbon/modules/Admin/data.json`. Change it from the Configuration page rather than by hand.

### Quick actions

Quick actions are buttons on the Carbon tab that run commands. Add them in the panel (with `adminmodule.carbon.quickactions.edit`), or in the config:

```json
"QuickActions": [
  {
    "Name": "Save",
    "Command": "server.save",
    "User": false,
    "IncludeUserId": false,
    "ConfirmDialog": true
  }
]
```

| Field | What it does |
|---|---|
| `Name` | Button text. |
| `Command` | Command to run. Separate several commands with `\|`. |
| `User` | Run the command from your own client (as you) instead of from the server console. |
| `IncludeUserId` | Add your Steam ID (the admin who clicked) to the end of the command. |
| `ConfirmDialog` | Ask for confirmation before running. |

## Commands

| Command | Auth | What it does |
|---|---|---|
| `/cp`, `/cpanel` (chat) or `cp`, `cpanel` (console) | See [Who can open the panel](#who-can-open-the-panel) | Opens or closes the panel. Change these with `OpenCommands`. |
| `c.editconfig <file path>` | 2 | Opens a JSON file in the panel's config editor. Run it from the in-game console. |
| `adminmodule.downloadplugin <codefling\|umod> <plugin name>` | 2 | Downloads a plugin from Codefling or uMod. |
| `adminmodule.updatevendor <codefling\|umod>` | 2 | Refreshes the plugin list for Codefling or uMod. |

::: info Carbon 3.0
The vendor names in these two commands are `codefling` and `external`. [Learn more](/owners/carbon-3)
:::

## Permissions

These permissions give access to parts of the panel. See [Who can open the panel](#who-can-open-the-panel) for when they apply. Grant them with `c.grant` or the Permissions tab.

### General permissions

| Permission | Allows |
|---|---|
| `adminmodule.greet` | Seeing the welcome screen. |
| `adminmodule.config.use` | Opening the Configuration page. |
| `adminmodule.carbon.use` | The Carbon tab. |
| `adminmodule.carbon.quickactions` | Using quick action buttons. |
| `adminmodule.carbon.quickactions.edit` | Adding and editing quick actions. |
| `adminmodule.carbon.server_settings` | Viewing and changing server settings. |
| `adminmodule.carbon.server_config` | Changing the Carbon config. |
| `adminmodule.carbon.server_info` | Viewing server information. |
| `adminmodule.carbon.server_console` | Viewing and using the console. |
| `adminmodule.environment.use` | The Environment tab. |
| `adminmodule.modules.use` | The Modules tab. |
| `adminmodule.modules.config_edit` | Editing module configs. |
| `adminmodule.permissions.use` | The Permissions tab. |

### Player permissions

| Permission | Allows |
|---|---|
| `adminmodule.players.use` | The Players tab. |
| `adminmodule.players.inventory_management` | Locking and managing player inventories. |
| `adminmodule.players.craft_queue` | Viewing and editing crafting queues. |
| `adminmodule.players.see_ips` | Seeing player IP addresses. |

### Entity permissions

| Permission | Allows |
|---|---|
| `adminmodule.entities.use` | The Entities tab. |
| `adminmodule.entities.kill_entity` | Killing entities. |
| `adminmodule.entities.tp_entity` | Teleporting to entities, or entities to you. |
| `adminmodule.entities.loot_entity` | Looting containers. |
| `adminmodule.entities.loot_players` | Looting players. |
| `adminmodule.entities.respawn_players` | Respawning players. |
| `adminmodule.entities.blind_players` | Blinding players. |
| `adminmodule.entities.owner_change` | Changing who owns an entity. |

### Plugin permissions

| Permission | Allows |
|---|---|
| `adminmodule.plugins.use` | The Plugins tab. |
| `adminmodule.plugins.setup` | Installing, updating and removing plugins, and linking vendor accounts. |

### Profiler permissions

| Permission | Allows |
|---|---|
| `adminmodule.profiler.use` | The Profiler tab. |
| `adminmodule.profiler.startstop` | Starting, stopping and clearing recordings. |
| `adminmodule.profiler.sourceviewer` | Viewing the source code of profiled methods. |

## For developers

Plugins can add their own tabs to the panel. See [Integrating modules](/devs/modules/integrating-modules).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Configuring Carbon](/owners/configuring-carbon)
- [Profiler](/owners/features/profiler)
