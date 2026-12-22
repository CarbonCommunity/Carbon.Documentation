---
title: What are Carbon Modules?
description: Modules are features built into Carbon that you can turn on, off and configure without installing plugins.
---

# What are Carbon Modules?

Modules are features that ship inside Carbon. They work like plugins, but you don't download or install them. This page is for server owners who want to know which modules exist and how to manage them.

![Modules Tab](/misc/modules_a.webp){width=1640px height=502px}

## Quick start

1. Open the in-game admin panel with `/cp` (see [Admin Module](/owners/modules/admin-module)).
2. Go to the **Modules** tab.
3. Click a module's **Enabled/Disabled** button to toggle it, or **Edit Config** to change its settings.

You can do the same from the server console:

```bash
c.modules                     # list every module and whether it's enabled
c.setmodule StackManager true # enable a module
c.setmodule StackManager false
```

## Core modules

Core modules are always loaded. Most of them are tools that the admin panel and other plugins use behind the scenes.

| Module | Name (ID) | Enabled by default | Can be disabled | What it does |
|---|---|---|---|---|
| [Admin](/owners/modules/admin-module) | `Admin` | Yes | Yes | The in-game admin panel (`/cp`). |
| [Color Picker](/owners/modules/color-picker-module) | `ColorPicker` | Yes | No | A color selection window used by the panel and plugins. |
| [Date Picker](/owners/modules/date-picker-module) | `DatePicker` | Yes | No | A calendar window used by the panel and plugins. |
| [File Picker](/owners/modules/file-picker-module) | `File` | Yes | No | An in-game file browser for plugins. |
| [Image Database](/owners/modules/image-db-module) | `ImageDatabase` | Yes | No | Downloads and caches images for UIs. |
| [Modal](/owners/modules/modal-module) | `Modal` | Yes | No | Pop-up forms used by the panel and plugins. |
| [Hammer](#hammer) | `Hammer` | No | Yes | An admin tool to inspect, move, repair and destroy entities by hitting them with a hammer. |

## Optional modules

Optional modules ship with Carbon but are **disabled by default**. Turn on only the ones you need.

| Module | Name (ID) | Marks server as modded | What it does |
|---|---|---|---|
| [AutoWipe](/owners/modules/optional-modules/autowipe-module) | `AutoWipe` | No | Schedules wipes with cron expressions. |
| [Gather Manager](/owners/modules/optional-modules/gather-manager-module) | `GatherManager` | **Yes** | Changes gather rates. |
| [Selective EAC](/owners/modules/optional-modules/selective-eac-module) | `SelectiveEAC` | No | Turns Easy Anti-Cheat off for chosen players. |
| [Stack Manager](/owners/modules/optional-modules/stack-manager-module) | `StackManager` | **Yes** | Changes item stack sizes. |
| [Vanish](/owners/modules/optional-modules/vanish-module) | `Vanish` | No | Lets admins become invisible with `/vanish`. |
| [Whitelist](/owners/modules/optional-modules/whitelist-module) | `Whitelist` | No | Only lets approved players join. |
| [Admin Extensions](#admin-extensions) | `AdminExtensions` | No | Extra admin chat commands (mute, kick, ban, private message and more). |

::: warning Modded tab
While Gather Manager or Stack Manager is enabled, your server is listed in the **Modded** tab of the Rust server browser.
:::

## Hammer

The Hammer module adds an info panel and editing tools to Rust's creative mode. Enable it with `c.setmodule Hammer true`.

1. Turn on creative mode for yourself.
2. Hold a Hammer (or the Garry's Mod tool gun) and look at an entity.
3. A panel shows details for that entity. Use it to toggle, move, repair or destroy it, or a whole building.

You need at least `hammer.minauthlevel` (default `1`) to use it. Each player can tune their own panel with the `hammer` console command (for example `hammer uidistance 15`).

| Convar | Default | What it does |
|---|---|---|
| `hammer.minauthlevel` | `1` | Lowest auth level that can use the Hammer panel. |
| `hammer.uidistance` | `10` | How far away (meters) an entity can be to show the panel. |
| `hammer.uidistanceflymultiplier` | `2.5` | Multiplies that distance while flying. |
| `hammer.uirefreshrate` | `0.1` | Seconds between panel updates. Lower is smoother but costs more. |
| `hammer.uix` / `hammer.uiy` | `0.75` / `0.25` | Default panel position on screen. |
| `hammer.movedistance` | `5` | How far in front of you a moved entity is held. |
| `hammer.movelerp` | `10` | Smoothing for moved entities. |
| `hammer.moveeverything` | `false` | Skips the safety checks that stop you moving important entities. Use with care. |
| `hammer.brepairbatch` | `50` | Building blocks repaired per batch. |
| `hammer.bdestroybatch` | `15` | Building blocks destroyed per batch. |
| `hammer.bbatchrefreshrate` | `0.25` | Seconds between repair or destroy batches. |

## Admin Extensions

Admin Extensions adds chat commands for admins and an optional player name filter. Enable it with `c.setmodule AdminExtensions true`. It is not available on [Minimal](/owners/features/minimal).

Each command needs its own permission. Grant them with `c.grant`, for example `c.grant group admin adminextensions.kick`. You can rename any command or permission in `carbon/modules/AdminExtensions/config.json`.

| Chat command | Permission | What it does |
|---|---|---|
| `/kick <player> [reason]` | `adminextensions.kick` | Kicks a player. |
| `/ban <player> [reason]` | `adminextensions.ban` | Bans a player. |
| `/unban <player>` | `adminextensions.unban` | Removes a ban. |
| `/mute <player> [reason]` | `adminextensions.mute` | Mutes or unmutes a player. |
| `/mutelist` | `adminextensions.mutelist` | Lists muted players. |
| `/cpm <player> <message>` | `adminextensions.pm` | Sends a private message. |
| `/lock <player> <main\|wear\|belt\|all> [true\|false]` | `adminextensions.lock` | Locks or unlocks a player's inventory containers. |
| `/blind <player>` | `adminextensions.blind` | Blinds or unblinds a player. |
| `/empower <player>` | `adminextensions.empower` | Refills a player's vitals (health, food, water and so on). |
| `/tpm` | `adminextensions.tpm` | Toggles teleporting to map markers you place. |
| `/cadmin` | `adminextensions.cadmin` | Toggles the developer (cadmin) flag on yourself. |

**Name filter.** Set `"Mode (0=None 1=Kick 2=Rename)"` under `NameFilter` to kick or rename players whose names contain anything other than letters, digits and the characters in `CharacterWhitelist` (default `._- `). Players with `adminextensions.namefilter.bypass` are skipped.

::: warning
In the current code, Kick mode (`1`) refuses **every** player without the bypass permission, not only players with invalid names. Use Rename mode (`2`) unless you grant the bypass permission to everyone allowed in.
:::

## Where module files live

Each module has its own folder inside `carbon/modules`, named after the module ID:

```text
carbon/modules/<ModuleName>/config.json   # settings
carbon/modules/<ModuleName>/data.json     # saved data (only some modules)
```

A `config.json` looks like this:

```jsonc
{
  "Enabled": true,
  "Config": {
    // the module's own settings go here
  },
  "Version": "..."
}
```

- `Enabled` turns the module on or off. Core modules that can't be disabled ignore it.
- `Config` holds the module's settings. Each module page lists them.
- `Version` is managed by Carbon. Don't edit it.

After editing a file by hand, run `c.reloadmodule <name>` so Carbon reads it again and restarts the module.

::: tip
To keep modules somewhere else, start the server with `-carbon.moduledir "path/to/folder"`.
:::

## Module commands

All commands need auth level 2 (owner). Module names are not case-sensitive.

| Command | What it does |
|---|---|
| `c.modules` | Lists all modules. Sort with `-abc` (name), `-t` (hook time), `-m` (memory), `-f` (hook fires) or `-ls` (lag spikes). Add `-asc` to sort lowest first. |
| `c.setmodule <name> <true\|false>` | Enables or disables a module and saves its config. |
| `c.loadmodule <name>` | Reads the module's config and data from disk again, without restarting the module. |
| `c.savemodule <name>` | Saves the module's config and data to disk. |
| `c.reloadmodule <name>` | Disables the module, reads its files again, and enables it again if it's enabled. Use this after editing a config by hand. |
| `c.moduleinfo <name>` | Shows which hooks a module uses and how much time and memory they take. |
| `c.openmodules` | Opens the modules folder on the machine running the server. |

::: info Minimal builds
The [Minimal](/owners/features/minimal) build of Carbon doesn't include the admin panel. The Admin module is always disabled there.
:::

## Related

- [Admin Module](/owners/modules/admin-module)
- [Configuring Carbon](/owners/configuring-carbon)
- [Integrating modules (developers)](/devs/modules/integrating-modules)
