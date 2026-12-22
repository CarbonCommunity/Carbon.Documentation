---
title: Hosting and Linux
description: Get Carbon onto a rented server, LinuxGSM, Pterodactyl, Docker or your own Linux start script, and move its folders.
---

# Hosting and Linux

Carbon runs wherever you can put files next to `RustDedicated` and, on Linux, have a say in how it starts. Find your setup below.

| You have | Do this |
| --- | --- |
| A panel with a switch for Carbon | [Use the switch](#a-rented-server-with-a-panel) |
| A panel with only a file manager or FTP | [Upload it](#upload-it-yourself) |
| LinuxGSM | [`./rustserver mods-install`](#linuxgsm) |
| Pterodactyl or Pelican | [Set the framework to `carbon`](#pterodactyl-and-pelican) |
| Your own Linux script, systemd or Docker | [Add one line](#keep-your-own-linux-start-script) |
| Your own Windows or Linux machine, nothing special | [Install Carbon](/owners/install) |

## A rented server with a panel

Look in the settings for “Carbon”, “modding framework”, “mods” or “Oxide / uMod”. If Carbon is on the list, pick it, restart and type `c.version` in the console of the panel.

Two things to check:

- **Oxide has to be off.** A panel that installs Oxide on every start breaks Carbon each time.
- **Which edition you got.** Panels usually install Carbon + Oxide. For another one, ask the host or upload it.

### Upload it yourself

<For os="windows">

This is all it takes on a Windows host. Stop the server, open the file manager or FTP and find the folder with `RustDedicated.exe`. Upload the [Windows archive](/owners/install#download-carbon) and unpack it there. If the file manager can’t unpack, unpack it on your computer and upload what’s inside. Start the server.

</For>
<For os="linux">

Stop the server, open the file manager or FTP and find the folder with `RustDedicated`. Upload the [Linux archive](/owners/install#download-carbon) and unpack it there.

That’s half of it. The host also has to start the server through `carbon.sh`, and only some let you change that. If your panel shows the start command, replace `./RustDedicated` with `bash ./carbon.sh` and leave the rest. If it doesn’t, ask support this:

> Can you start my Rust server with carbon.sh, or run `source ./carbon/tools/environment.sh` before RustDedicated? Carbon needs LD_PRELOAD to be set to libdoorstop.so.

</For>

Rented a server and don’t know its system? If the folder has `RustDedicated.exe` in it, it’s Windows. Switch the site to it at the top.

## LinuxGSM

```bash
./rustserver stop
./rustserver mods-install
./rustserver start
```

Pick `rustcarbon` from the list. LinuxGSM installs Carbon + Oxide, and reads `carbon/tools/environment.sh` before each start. You see `Running Carbon environment.sh` when it does.

- **For Vanilla or Minimal**, unpack [the archive](/owners/install#download-carbon) into `serverfiles` and don’t use the mod installer. The start works the same, since LinuxGSM only looks for that one file.
- **Updates** come from Carbon itself on every start. You don’t need `mods-update`.
- **Coming from Oxide?** Run `./rustserver mods-remove` for `rustoxide`, then `./rustserver validate`, and only then install Carbon.

## Pterodactyl and Pelican

The Rust egg has a variable called **Modding Framework**. Set it to `carbon` on the Startup page and restart.

The container then downloads the newest stable Carbon + Oxide on every start and unpacks it over your files. Plugins, settings and data stay. It also means that Vanilla, Minimal and Edge don’t last here: the next start puts Carbon + Oxide back over them. For those you need an egg that starts the server through `carbon.sh`.

Coming from Oxide, the container updates Rust without checking its files. Run `validate` once, or reinstall the server from the panel after you’ve downloaded a backup of `oxide` and `server`.

## Keep your own Linux start script

Add one line before the server starts:

```bash{2}
cd /home/rust/rustserver
source ./carbon/tools/environment.sh
./RustDedicated -batchmode +server.identity "myserver"
```

That’s all `carbon.sh` does too. The file sets `LD_PRELOAD` and `LD_LIBRARY_PATH` and replaces what was in them. If you need values of your own there, add them after this line. SteamCMD belongs before it, so that it runs without Carbon’s settings.

As a systemd service:

```ini
[Service]
User=rust
WorkingDirectory=/home/rust/rustserver
ExecStart=/usr/bin/env bash ./carbon.sh -batchmode +server.identity "myserver"
Restart=always
```

### In your own Docker image

The same line goes into your entrypoint. Two things are easy to miss:

- `curl` has to be in the image. Carbon downloads its updates with it.
- Keep `carbon` and `server` on a volume. The first has your plugins, the second your map.

## One set of plugins for several servers

Each of Carbon’s folders can be somewhere else. Add the switch to the start command:

```bash
bash ./carbon.sh -batchmode -carbon.scriptdir "/home/rust/shared/plugins"
```

| Switch | Moves |
| --- | --- |
| `-carbon.scriptdir` | `carbon/plugins` |
| `-carbon.configdir` | `carbon/configs` |
| `-carbon.langdir` | `carbon/lang` |
| `-carbon.extdir` | `carbon/extensions` |
| `-carbon.logdir` | `carbon/logs` |

Give each server its own `carbon/data`. Two servers writing to the same files lose data. [All switches](/references/switches/)

## Graphs over weeks

To watch frame rate, players and the cost of each plugin over a long time in Grafana, there’s [Carbon.RSM](https://github.com/CarbonCommunity/Carbon.RSM). It sends the numbers to an InfluxDB database you run. For one slow evening, [the profiler](/owners/performance) is quicker.
