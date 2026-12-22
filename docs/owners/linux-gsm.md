---
title: LinuxGSM
description: How to install, update and remove Carbon on a Rust server managed by LinuxGSM.
slug: linux-gsm
---

# LinuxGSM
![LinuxGSM](/misc/linuxgsm.webp){width=1640px height=502px}

[LinuxGSM](https://linuxgsm.com) is a command-line tool for running game servers on Linux. Its Rust server script (`rustserver`) can install and update Carbon for you. Use this page if you already run your Rust server with LinuxGSM.

## Quick start

1. Stop your server: `./rustserver stop`.
2. Run the mod installer and pick `rustcarbon` from the list:

   ```bash
   ./rustserver mods-install
   ```

3. Start your server: `./rustserver start`.

LinuxGSM downloads the Linux production build of Carbon (`Carbon.Linux.Release.tar.gz`) and extracts it into your server files.

::: warning Coming from Oxide?
Don't install `rustoxide` and `rustcarbon` together. Remove Oxide first and validate your Rust files. See [Moving from Oxide](/owners/oxide-porting).
:::

## Commands

| Command | Short | What it does |
| --- | --- | --- |
| `./rustserver mods-install` | `mi` | Shows available mods and installs the one you pick. Pick `rustcarbon`. |
| `./rustserver mods-update` | `mu` | Updates installed mods, including Carbon. |
| `./rustserver mods-remove` | `mr` | Shows installed mods and removes the one you pick. |

For everything else LinuxGSM can do, see the [LinuxGSM Rust server docs](https://linuxgsm.com/servers/rustserver/).

## How Carbon starts under LinuxGSM

On Linux, Carbon needs a few environment variables set before Rust starts (they load the Unity Doorstop loader). Carbon ships these in `carbon/tools/environment.sh`.

LinuxGSM handles this for you. When it starts Rust and finds `carbon/tools/environment.sh` in your server files, it loads that file first. You'll see `Running Carbon environment.sh` in the LinuxGSM output.

## Updates

Carbon updates itself every time the server boots, so you usually don't need `mods-update`. After a Rust update, update and validate the game with LinuxGSM, then start the server. Carbon will fetch the matching build. See [Auto updates](/owners/auto-updates).

## Related

- [Installing Carbon](/owners/installing-carbon)
- [Moving from Oxide](/owners/oxide-porting)
- [Troubleshooting](/owners/troubleshooting)
