---
title: Move from Oxide
description: Switch a server from Oxide to Carbon and keep plugins, settings, data and permissions. What moves by itself, what to type now and how to go back.
---

# Move from Oxide

Clean Rust’s files, unpack Carbon, start. Your plugins, their settings, their data and all permissions come along by themselves.

<For edition="vanilla">

::: warning Carbon Vanilla is the wrong edition for this
It can’t run Oxide plugins and copies nothing over. Take [Carbon + Oxide or Minimal](/owners/editions).
:::

</For>

<Steps>

### Stop whatever installs Oxide

Many panels and start scripts put Oxide back on every start. Turn that off first: look for a setting called Oxide, OxideMod, uMod or modding framework, or for a download line in your script. [Hosting](/owners/hosting) has more on panels.

### Stop the server and make a copy

Copy the folder `oxide`, and `server` with your map. Nothing below deletes them. It’s your way back if you change your mind next week.

### Restore Rust’s own files

Oxide replaced some of Rust’s files on disk. Carbon needs the originals and can’t restore them for you.

<For os="windows">

```powershell
C:\steamcmd\steamcmd.exe +force_install_dir C:\rustserver +login anonymous +app_update 258550 validate +quit
```

</For>
<For os="linux">

```bash
~/steamcmd/steamcmd.sh +force_install_dir ~/rustserver +login anonymous +app_update 258550 validate +quit
```

</For>

`validate` is the important word. Without it SteamCMD only looks for a newer version.

### Unpack Carbon and start

Do steps 2 to 5 of [Install Carbon](/owners/install#download-carbon). Don’t put anything into `carbon/plugins` yet. Carbon copies your old files only while its own folders are empty.

On the first start the console says:

```console
 Fresh Carbon installation detected. Migrating existing directories.
 Copied …/oxide/config -> carbon/configs
 Copied …/oxide/data -> carbon/data
 Copied …/oxide/plugins -> carbon/plugins
 Copied …/oxide/lang -> carbon/lang
```

### Compare

`c.plugins` lists what runs, and at the end every plugin that failed with the line and the reason. `c.show groups` lists your groups.

</Steps>

## Where everything went

| On Oxide | On Carbon | How |
| --- | --- | --- |
| `oxide/plugins` | `carbon/plugins` | copied once |
| `oxide/config` | `carbon/configs`, with an s | copied once |
| `oxide/data` | `carbon/data` | copied once |
| `oxide/lang` | `carbon/lang` | copied once |
| `oxide.users.data`, `oxide.groups.data` | `carbon.users.data`, `carbon.groups.data` | read once, the old files stay |
| `RustDedicated_Data/Managed/Oxide.Ext.*.dll` | `carbon/extensions` | moved, on every start |
| `oxide/oxide.config.json` | `carbon/config.json` | not copied, [set it again](/owners/config) |
| `oxide/logs` | `carbon/logs` | not copied |

After the first start Carbon doesn’t look into `oxide` again. A plugin you add there does nothing.

## It copied nothing

One file in any of `carbon/plugins`, `configs`, `data` or `lang` is enough to call off the whole copy, so that nothing of yours gets overwritten. Do it by hand while the server is off:

<For os="windows">

```powershell
cd C:\rustserver
Copy-Item oxide\plugins\* carbon\plugins -Recurse -Force
Copy-Item oxide\config\* carbon\configs -Recurse -Force
Copy-Item oxide\data\* carbon\data -Recurse -Force
New-Item -ItemType Directory -Force carbon\lang
Copy-Item oxide\lang\* carbon\lang -Recurse -Force
```

</For>
<For os="linux">

```bash
cd ~/rustserver
mkdir -p carbon/lang
cp -r oxide/plugins/. carbon/plugins/
cp -r oxide/config/. carbon/configs/
cp -r oxide/data/. carbon/data/
cp -r oxide/lang/. carbon/lang/
```

</For>

Did the server run on Carbon before you did this? Then Carbon has already made empty permission files. Delete `carbon/data/carbon.users.data` and `carbon/data/carbon.groups.data`, and the next start reads the Oxide ones.

## What you type now

The commands are the same with `c.` in front:

| Oxide | Carbon |
| --- | --- |
| `o.plugins` | `c.plugins` or `plugins` |
| `o.reload Kits` | `c.reload Kits` or `reload Kits` |
| `o.load`, `o.unload` | `c.load`, `c.unload` |
| `o.grant user 7656… kits.vip` | `c.grant user 7656… kits.vip` |
| `o.usergroup add 7656… vip` | `c.usergroup add 7656… vip` |
| `o.show groups` | `c.show groups` |
| `o.version` | `c.version` |

If your fingers or your RCON tool insist on the old ones, teach Carbon each of them once:

```console
c.assignalias o.reload c.reload
c.assignalias o.grant c.grant
```

## A plugin doesn’t work on Carbon

Get its newest version first. Plugins made for an older Rust fail on Oxide and Carbon alike. If the error stays, look it up in [Fix a problem](/owners/troubleshooting#plugins-that-don-t-load).

A plugin that needs an extension, a file named `Oxide.Ext.something.dll`, needs that file in `carbon/extensions`.

## Back to Oxide

1. Do you keep permissions in SQL? Run `c.migrate_perms_proto` first, so that they’re in files again.
2. Stop the server and [take Carbon’s loader files off](/owners/install#take-carbon-off-again). Keep the folder `carbon`.
3. Copy `carbon/plugins`, `carbon/data` and `carbon/lang` back into `oxide`, and `carbon/configs` into `oxide/config`.
4. In `oxide/data`, delete `oxide.users.data` and `oxide.groups.data`, then rename `carbon.users.data` and `carbon.groups.data` to those names. Without this you get the permissions from the day you left.
5. Move `Oxide.Ext.*.dll` from `carbon/extensions` back to `RustDedicated_Data/Managed`.
6. Run SteamCMD with `validate` and install Oxide.
