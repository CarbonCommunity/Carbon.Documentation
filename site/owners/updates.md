---
title: Updates
description: Carbon updates itself every time the server starts. What to do on wipe day and how to change to another channel or edition.
---

# Updates

Restart the server and Carbon is up to date. It checks for a new version before the game loads, and your plugins, configs and data stay as they are.

## On wipe day

<Steps>

### Update Rust

<For os="windows">

```powershell
C:\steamcmd\steamcmd.exe +force_install_dir C:\rustserver +login anonymous +app_update 258550 +quit
```

</For>
<For os="linux">

```bash
~/steamcmd/steamcmd.sh +force_install_dir ~/rustserver +login anonymous +app_update 258550 +quit
```

</For>

Use your own folders if they differ. On a hosting panel this is the update button, or it happens on every restart.

### Start the server

Carbon sees that Rust is new and installs the version made for it. The console says:

```console
Carbon Release finished self-updating 58 files. You're now running the latest Production build.
```

The number of files differs from update to update.

### Check your plugins

```console
c.plugins
```

Plugins that no longer compile are listed at the bottom, with the line that broke. Update those from where you got them.

</Steps>

If you restart before updating Rust, nothing breaks. Carbon keeps the version that fits and tells you what it waits for:

```console
Skipped self-updating since the pending Carbon update needs Rust protocol 2638 and the server is on 2637. Update the Rust server to self-update!
```

Hooks have their own small update at every start, so a hook that broke with a Rust patch can be repaired without a new Carbon.

## What an update touches

| Replaced | Never touched |
| --- | --- |
| `carbon/managed` | `carbon/plugins`, `carbon/configs`, `carbon/data`, `carbon/lang` |
| `carbon/native` | `carbon/modules`, `carbon/extensions` |
| | `carbon/config.json` and the other config files |
| | The loader files next to the server |

If the download fails, the server starts with the version it has.

## Switch to another channel or edition

A channel is a line of releases. You almost always want Production.

<UpdateChannels />

Type the command in the server console, then restart. Before the restart you can take it back with `c.changeversion reset`. From then on Carbon keeps updating on the channel you moved to.

Your Rust server has to run the version the build was made for. A switch skips the check that protects you on wipe day.

::: warning From Carbon + Oxide to Vanilla
Don't use the command for this. It adds and replaces files but removes none, so the Oxide parts would stay and keep loading. Stop the server, delete the folder `carbon/managed`, and unpack the Vanilla archive from the [install page](/owners/install) over your server.
:::

## Stay on the version you have

Set this in `carbon/config.json`:

```json
"SelfUpdating": {
	"Enabled": false,
	"HookUpdates": false,
	"RedirectUri": null
}
```

The next Rust update will need a new Carbon, so turn it on again before wipe day. `c.changeversion` turns it on by itself.

To install your own build on every start, put the address of its archive in `RedirectUri` and leave `Enabled` on.

## Which version do I have?

```console
c.version
```

This prints the Carbon version, the operating system and the Rust version. What changed in each one is in the [release notes](/references/release-notes/).
