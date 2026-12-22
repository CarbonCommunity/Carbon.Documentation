---
title: Carbon 3.0
description: What changes for server owners in Carbon 3.0, which download to pick, and how to try it.
---

# Carbon 3.0

Carbon 3.0 is a big internal rebuild of Carbon. This page explains what changes for server owners and which download to pick.

::: warning Not on production yet
Carbon 3.0 is only available as **edge** builds (built from the `main` branch). The production build you get from LinuxGSM, hosting panels and the default download is still Carbon 2.x. Try 3.0 on a test server first.
:::

## Quick start

1. Make a backup of your server's `carbon` folder.
2. Open the [edge build release](https://github.com/CarbonCommunity/Carbon/releases/tag/edge_build) on GitHub.
3. Download the archive for your system (see [Which file to download](#which-file-to-download)). If you run Oxide plugins, pick the one **without** `Vanilla` in the name.
4. Stop your server and extract the archive into your server root, on top of your existing files.
5. Start your server.

## Two flavors

Carbon 3.0 comes in two flavors. Pick one; Carbon keeps updating the flavor you installed.

| Flavor | Runs Oxide plugins | Who it's for |
| --- | --- | --- |
| **Carbon** (default) | Yes | Almost everyone. Works like Carbon 2.x does today. |
| **Carbon Vanilla** | No | Servers that only run plugins built on `VanillaPlugin`. Regular Carbon plugins (`CarbonPlugin`) are built on Oxide's plugin class, so they need the default flavor. |

Carbon Vanilla leaves out everything Oxide-related: Oxide plugins, Oxide's permission system and the `c.grant` / `c.revoke` style permission commands, plugin configs and data files, and the uMod plugin browser. Without a permission system, Carbon's own features (like the admin panel and modules) are limited to server owners.

## Which file to download

| Your server | Carbon (default) | Carbon Vanilla |
| --- | --- | --- |
| Windows | `Carbon.Windows.Debug.zip` | `Carbon.Windows.Debug.Vanilla.zip` |
| Linux | `Carbon.Linux.Debug.tar.gz` | `Carbon.Linux.Debug.Vanilla.tar.gz` |

Edge builds are published as `Debug` and `Minimal` builds. There is no `Release` archive on the edge release. `Minimal` builds follow the same naming, with `Minimal` in place of `Debug`.

## What changes for you

### Permissions are stored in new files

Carbon 2.x keeps permissions in `carbon/data/oxide.users.data` and `oxide.groups.data`. Carbon 3.0 uses `carbon.users.data` and `carbon.groups.data` instead.

On the first start, Carbon imports the old `oxide.*` files once. It only does this if the new files don't exist yet, and it leaves the old files where they are. After that, all changes go to the `carbon.*` files.

::: tip Going back to 2.x
Changes you make on 3.0 are only in the `carbon.*` files. If you downgrade, Carbon 2.x reads the old `oxide.*` files again.
:::

### Admin panel

The uMod plugin browser in the admin panel's **Plugins** tab is part of the Oxide package, so Carbon Vanilla doesn't have it. The setting that turned it off, "Disable uMod", is now called **Disable external vendor (Plugins tab)**.

### Coming from Oxide

The default Carbon flavor cleans up an old Oxide install on start, the same way 2.x does (see [Moving from Oxide](/owners/oxide-porting)). Carbon Vanilla does **not**. If you install Carbon Vanilla on a former Oxide server, verify your Rust files with SteamCMD first.

### Plugins and extensions

- Regular Oxide plugins (`.cs` files) work as before on the default flavor.
- Precompiled plugins and extensions (`.dll`) built against Carbon 2.x may need an update from their author, because Carbon's internals moved.

## Ferrite builds

Ferrite is Facepunch's new Rust server that runs on modern .NET instead of Unity's Mono. It's only available on certain Rust branches. Carbon 3.0 has separate builds for it.

| | Unity (normal Rust) | Ferrite |
| --- | --- | --- |
| Edge release | `edge_build` | `edge_ferrite_build` |
| Windows file | `Carbon.Windows.Debug.zip` | `Carbon.Windows.Debug.Ferrite.zip` |
| Linux file | `Carbon.Linux.Debug.tar.gz` | `Carbon.Linux.Debug.Ferrite.tar.gz` |

Ferrite builds also come in a Vanilla flavor (`.Ferrite.Vanilla`).

To install on a Ferrite server:

1. Extract the archive into the server root. It contains a `carbon` folder and `preload/Carbon.Ferrite.dll`.
2. Start the server with `RustDedicated` as usual. On Linux, `carbon.sh` is included for panels that expect it; it only runs `RustDedicated` with the same arguments.

Good to know:

- Carbon never changes Ferrite's own files. It only writes to `carbon/` and `preload/Carbon.Ferrite.dll`.
- Start with `-carbon.disable` to run the server without Carbon.
- If Carbon fails while loading, the server stops (exit code 70) instead of running half-patched.
- To remove Carbon, delete `carbon/` and `preload/Carbon.Ferrite.dll`. You don't need to verify game files.
- Ferrite builds update themselves from their own release, separate from the Unity builds.

## Related

- [Installing Carbon](/owners/installing-carbon)
- [Auto updates](/owners/auto-updates)
- [Moving from Oxide](/owners/oxide-porting)
- [Release notes](/references/release-notes/)
- For developers: [Carbon 3.0 migration](/devs/project/carbon-3-migration) and [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
