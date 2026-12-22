---
title: Moving from Oxide
description: How to switch an existing Oxide server to Carbon, what moves over automatically, and how to switch back.
---

# Moving from Oxide
![Oxide Porting](/misc/oxide-to-carbon.webp){width=1640px height=502px}

This page is for server owners who run Oxide today and want to switch to Carbon. Carbon runs Oxide plugins, so most servers move over without changing any plugin.

## Quick start

1. Stop your server.
2. Turn off any tool or panel feature that installs or updates Oxide for you.
3. Verify your Rust files with SteamCMD. This removes Oxide's modified game files.
4. Extract the Carbon archive into your server's root folder (where `RustDedicated` is). See [Installing Carbon](/owners/installing-carbon).
5. Start your server. Carbon copies your Oxide plugins, configs, data and lang files over on the first start.

::: danger Oxide and Carbon can't run together
Both do the same job in different ways. If Oxide gets reinstalled on top of Carbon (for example by a panel's auto-update), your server will break.
:::

## Before you start

### Turn off Oxide auto-install

Many hosting panels and startup scripts reinstall Oxide on every boot. Turn that off first. Every panel does it differently, so check your host's settings.

Carbon updates itself on boot, so you don't need a separate updater. See [Auto updates](/owners/auto-updates).

### Verify your Rust files

Oxide replaces some of Rust's own files in `RustDedicated_Data/Managed`. Carbon needs the original ones, because it patches the game in memory instead of on disk.

Run a SteamCMD update with `validate`. This is an example; your install path and branch may differ:

```bash
steamcmd +force_install_dir /path/to/your/server +login anonymous +app_update 258550 validate +quit
```

::: tip If validate doesn't fix it
Delete the `steamapps` folder in your server root and run it again. For a full clean, you can also delete `RustDedicated_Data/Managed` before validating. Copy any `Oxide.Ext.*.dll` files out of it first, or you'll lose them.
:::

## What moves over automatically

When Carbon starts, it checks for an `oxide` folder in your server root. If one exists and Carbon's own folders are still empty, it copies:

| From | To |
| --- | --- |
| `oxide/plugins` | `carbon/plugins` |
| `oxide/config` | `carbon/configs` |
| `oxide/data` | `carbon/data` |
| `oxide/lang` | `carbon/lang` |

Carbon also does this on every start:

- Moves Oxide extensions (`Oxide.Ext.*.dll`) from `RustDedicated_Data/Managed` to `carbon/extensions`.
- Deletes Oxide's own DLLs from `RustDedicated_Data/Managed` (such as `Oxide.Core.dll`, `Oxide.Rust.dll` and `Oxide.CSharp.dll`).

The copy only happens once. If any of `carbon/plugins`, `carbon/configs`, `carbon/data` or `carbon/lang` already has files in it, Carbon skips the whole copy so it never overwrites your Carbon setup. Your `oxide` folder is copied, not moved, so it stays as a backup.

### Permissions

Oxide keeps users and groups in `oxide.users.data` and `oxide.groups.data` inside its `data` folder. These get copied to `carbon/data` with everything else, and Carbon reads them under the same names. Your groups and permissions work right away.

::: info Carbon 3.0
Carbon 3.0 saves permissions to `carbon.users.data` and `carbon.groups.data`. On first start it imports the `oxide.*` files once and leaves them in place. [Learn more](/owners/carbon-3)
:::

## What doesn't move over

| Thing | What to do |
| --- | --- |
| Oxide's modified game files | Verify your Rust files (see above). |
| `oxide.config.json` (Oxide's own settings) | Not copied. Carbon's settings live in `carbon/config.json`. See [Configuring Carbon](/owners/configuring-carbon). |
| Oxide logs | Not copied. Carbon writes its logs to `carbon/logs`. |
| `o.` and `oxide.` console commands | Use Carbon's `c.` commands instead (see below). |

## Doing it by hand

Use this if the automatic copy was skipped (for example, because you had already started Carbon once).

1. Stop the server.
2. Copy `oxide/plugins`, `oxide/data` and `oxide/lang` into the matching folders in `carbon`.
3. Copy the contents of `oxide/config` into `carbon/configs`. Note the different name: `config` becomes `configs`.
4. Move any `Oxide.Ext.*.dll` files from `RustDedicated_Data/Managed` to `carbon/extensions`.
5. Start the server.

## After you switch

### Commands

Oxide's `o.` commands don't exist in Carbon. Carbon commands start with `c.`, for example:

| Oxide | Carbon |
| --- | --- |
| `o.plugins` | `c.plugins` |
| `o.reload MyPlugin` | `c.reload MyPlugin` |
| `o.grant user Steam64ID perm.name` | `c.grant user Steam64ID perm.name` |
| `o.version` | `c.version` |

Carbon ships with a few aliases already: `plugins`, `reload`, `load` and `unload` run the matching `c.` command, and `carbon` runs `c.version`.

You can map other old names to Carbon commands with your own alias, for example `c.assignalias o.plugins c.plugins`. Use `c.aliases` to list them and `c.unassignalias` to remove one. Aliases can't start with `c.` or `carbon.`. See the full [command list](/references/commands/).

### The old oxide folder

Carbon doesn't use the `oxide` folder after the first start. You can keep it as a backup or delete it.

### Plugin authors

Plugins can check for Carbon with `#if CARBON`, which Carbon always defines when compiling plugins.

## Switching back to Oxide

1. Stop the server.
2. Remove Carbon's loader files from the server root:
   - Windows: `winhttp.dll` and `doorstop_config.ini`.
   - Linux: stop sourcing `carbon/tools/environment.sh` (or stop using `carbon.sh`), and delete `libdoorstop.so`.
3. Verify your Rust files with SteamCMD.
4. Install Oxide.
5. Copy your files back: `carbon/plugins`, `carbon/data` and `carbon/lang` to the matching `oxide` folders, and `carbon/configs` to `oxide/config`.
6. Move any `Oxide.Ext.*.dll` files from `carbon/extensions` back to `RustDedicated_Data/Managed`.

::: warning Using SQLite permissions?
If you switched Carbon's permissions to SQLite, your changes are in a database, not in `oxide.users.data`. Run `c.migrate_perms_proto` before you leave, so the data files are up to date.
:::

You can keep the `carbon` folder until you're sure you don't need it.

## Why Carbon

| Feature | What it means for you |
| --- | --- |
| Hooks on demand | Carbon only patches the Rust methods your plugins actually use. Unused hooks cost nothing. See [Hooks](/references/hooks/). |
| Self-updating | Carbon updates itself on boot. After a Rust update, verify your files and restart. See [Auto updates](/owners/auto-updates). |
| Hook updates without a full update | On boot, Carbon downloads the latest hook fixes. A restart picks them up. |
| Built-in profiler | Find which plugin or module slows your server down. See [Profiler](/owners/features/profiler). |
| SQLite permissions | Optional. Stores permissions in a database for large servers. [Read more](/news/carbon/sql-permissions). |
| Admin panel | Manage plugins, players, permissions and configs in game. See [Admin module](/owners/modules/admin-module). |

## Related

- [Installing Carbon](/owners/installing-carbon)
- [Configuring Carbon](/owners/configuring-carbon)
- [Troubleshooting](/owners/troubleshooting)
- [Carbon 3.0](/owners/carbon-3)
- [Carbon 3.0 migration (developers)](/devs/project/carbon-3-migration)
