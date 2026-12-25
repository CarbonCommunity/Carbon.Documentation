---
title: Install Carbon
description: Put Carbon on a Rust server on Windows or Linux, check that it runs and make yourself an owner.
---

# Install Carbon

Unpack one archive into the folder of your Rust server and start it. It takes about five minutes, and your map and players stay as they are.

<div id="no-rust-server-yet">

::: details No Rust server yet? Set one up first

You install Rust’s server with SteamCMD, Valve’s download tool. It’s free and you don’t need to own the game for it. You do need the game to join.

<For os="windows">

1. Make the folder `C:\steamcmd`, download [steamcmd.zip](https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip) and unpack it there.
2. Open PowerShell and download the server into `C:\rustserver`:

```powershell
C:\steamcmd\steamcmd.exe +force_install_dir C:\rustserver +login anonymous +app_update 258550 validate +quit
```

</For>
<For os="linux">

1. Install SteamCMD the way [Valve describes for your distribution](https://developer.valvesoftware.com/wiki/SteamCMD#Linux). On 64-bit Debian or Ubuntu, by hand it is:

```bash
sudo apt update && sudo apt install -y lib32gcc-s1 curl ca-certificates
mkdir -p ~/steamcmd && cd ~/steamcmd
curl -sSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | tar -xz
```

2. Download the server into `~/rustserver`:

```bash
~/steamcmd/steamcmd.sh +force_install_dir ~/rustserver +login anonymous +app_update 258550 validate +quit
```

</For>

`Success! App '258550' fully installed.` means it’s there. SteamCMD updates itself the first time, so if it ends with an error, run the same line again. Use that folder wherever this page says “server folder”.

:::

</div>

<Steps>

### Stop the server and update Rust

Carbon is built for the current version of Rust. If you updated the server today, skip the update and only stop it.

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

If Oxide is on this server, read [Move from Oxide](/owners/from-oxide) now. The order matters there.

### Download Carbon

<Downloads />

### Unpack it into the server folder

<For os="windows">

The server folder is the one with `RustDedicated.exe` in it. Unpack the archive **right there**, not into a new folder. Afterwards it looks like this:

```text{3-6}
C:\rustserver\
  RustDedicated.exe
  carbon\
  winhttp.dll
  doorstop_config.ini
  Carbon.targets
  RustDedicated_Data\
```

Windows likes to add a folder named after the archive. If you see `C:\rustserver\Carbon.Windows.Release\carbon`, move what’s inside one level up.

</For>
<For os="linux">

The server folder is the one with `RustDedicated` in it. Put the archive there. On a server without a browser, copy the address of the download button above and run `curl -LO` followed by that address in this folder. Then unpack it:

```bash
cd ~/rustserver
tar -xzf Carbon.Linux.*.tar.gz
```

Afterwards `ls` shows these next to `RustDedicated`:

```text
carbon/  carbon.sh  Carbon.targets  libdoorstop.so
```

</For>

### Start the server

<For os="windows">

Start it the way you always do. Your start command stays the same. If you don’t have one yet:

```powershell
cd C:\rustserver
.\RustDedicated.exe -batchmode +server.identity "myserver" +server.hostname "My Rust server" +server.port 28015
```

</For>
<For os="linux">

Start `carbon.sh` where you used to start `RustDedicated`. Everything after it stays the same:

```bash
cd ~/rustserver
bash ./carbon.sh -batchmode +server.identity "myserver" +server.hostname "My Rust server" +server.port 28015
```

::: warning
`./RustDedicated` on its own still starts the server, only without Carbon and without an error.
:::

</For>

The first start draws a new map, so give it a few minutes. `Server startup complete` means players can join.

### Check that Carbon runs

Type this in the server console:

```console
c.version
```

Carbon answers with its version and the one of Rust:

```console
Carbon 3.0.…/windows/2027.01.07.0 [production] [production_build] on Rust …
```

<For os="linux">

The console of a Linux server usually takes no input. Use your RCON tool, or join the server, press F1 and type it there.

</For>

No answer, or the console doesn’t know the command? See [when it doesn’t load](#it-doesn-t-load).

### Make yourself an owner

Rust decides who’s in charge by SteamID, a 17-digit number. [Sign in with Steam](/steam) to see yours, or look in Steam under **Account details**, below your account name. In the server console:

```console
ownerid 76561198000000000 "YourName" "me"
server.writecfg
```

The second command saves it. If you can’t type in the console, stop the server and put the first line into `server/myserver/cfg/users.cfg` with a text editor. `myserver` is the `+server.identity` from your start command.

Then join. On the same computer, press F1 in Rust and type `client.connect localhost:28015`. From anywhere else, use the address of the server and let UDP port 28015 through its firewall or router. If you were already on the server, leave and come back once.

### See it in the game

<For edition="carbon vanilla">

Type `/cp` in the chat. A window with your server, players and plugins opens. That’s Carbon, [and this is what the panel can do](/owners/admin-panel).

</For>
<For edition="minimal">

Type `c.plugins` in the console. You get a list of plugins, which is short for now. The admin panel isn’t part of Minimal. If you want it, [download Carbon + Oxide](#download-carbon) and unpack it over this one.

</For>

</Steps>

Now [add your first plugin](/owners/plugins).

## It doesn’t load

Look for the file `carbon/logs/Carbon.Preloader.log` in the server folder.

**It isn’t there.** Carbon never got the chance to start. It’s one of these:

<For os="windows">

- `winhttp.dll` isn’t next to `RustDedicated.exe`. The archive went into the wrong folder, or a virus scanner removed the file.
- `doorstop_config.ini` says `enabled = false`.
- You downloaded the Linux archive.

</For>
<For os="linux">

- The server was started with `RustDedicated` and not with `carbon.sh`. Check the script, service or panel that starts it.
- `libdoorstop.so` isn’t next to `RustDedicated`. The archive went into the wrong folder.
- You downloaded the Windows archive.

</For>

**It is there.** Then Carbon started and something stopped it. The last lines of the console say what. Paste them into [Fix a problem](/owners/troubleshooting).

## Make a start script

A script saves you from typing the long command, updates Rust before each start and brings the server back after a crash. Fill this in and put the file into your server folder.

<StartScript />

<For os="windows">

Double-click `start.bat` to start the server. The RCON password is in the file in plain text, so don’t post it anywhere.

</For>
<For os="linux">

Run it with `bash start.sh`. The RCON password is in the file in plain text, so don’t post it anywhere.

</For>

## What Carbon puts on your server

Click a file to see what it’s for. Some appear only after the first start, or once you use the feature they belong to.

<CarbonFolder />

## Take Carbon off again

Stop the server and delete:

<For os="windows">

- `winhttp.dll`
- `doorstop_config.ini`
- `Carbon.targets`
- the folder `carbon`, after you’ve copied out what you want to keep

</For>
<For os="linux">

- `libdoorstop.so`
- `carbon.sh`
- `Carbon.targets`
- the folder `carbon`, after you’ve copied out what you want to keep

Start the server with `./RustDedicated` again.

</For>

Carbon changes Rust in memory and never in its files, so the next start is the plain game. Your map, `HarmonyMods` and the small files `carbon.id` and `carbon.vault` in `server/<identity>` stay.

<For os="windows">

To leave Carbon out for one start, write `enabled = false` in `doorstop_config.ini`.

</For>
<For os="linux">

To leave Carbon out for one start, run `./RustDedicated` and not `carbon.sh`.

</For>
