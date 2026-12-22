---
title: The admin panel
description: Open Carbon's in-game admin panel, find your way around it and decide who else gets in.
---

# The admin panel

Type `/cp` in the game chat and you get a window with your players, plugins, permissions and settings. It ships with Carbon, so there is nothing to install.

<For edition="minimal">

::: info Not in Carbon Minimal
You picked Carbon Minimal, which has no in-game panel. Use the [browser panel](/owners/web-panel) instead, it works on every edition. To get this one, [switch to another edition](/owners/updates#switch-to-another-channel-or-edition).
:::

</For>

## Get in for the first time

The panel opens for server owners only. If you haven't made yourself one yet, type this in the server console, with your own [Steam ID](https://steamid.io):

```console
ownerid 76561198000000000 YourName
server.writecfg
```

Leave the server, join again, and type `/cp`. The same command closes the panel. From the F1 console it is `cp`.

If you see `Your auth level is not high enough to use this feature.`, the server doesn't know you as an owner yet. Check the ID and that you reconnected.

## Where to click

| You want to | Open |
| --- | --- |
| Kick, ban or teleport to someone, look in their inventory | **Players**, pick the name |
| Black out a player's screen or lock their inventory | **Players**, pick the name |
| Find every box, turret or vehicle near you, or remove one | **Entities**, then a filter and a range |
| Give a group access to a plugin | **Permissions** |
| Install or update a plugin | **Plugins** |
| Turn on vanish, whitelist, stack sizes | **Modules** |
| Change its settings | **Modules**, then **Edit Config** |
| Make it day, stop the rain | **Environment** |
| Rename the server, run a console command | **Carbon** |
| Give yourself an item | The gear at the top right, then **Items** |
| See what costs you frames | The purple button at the top right. [How to read it](/owners/performance) |

<For edition="vanilla">

::: info In Carbon Vanilla
There is no **Permissions** tab, because Vanilla has no permission system. Everything else is there.
:::

</For>

## Install plugins from Codefling

The **Plugins** tab lists what is on your server and what you can get from [Codefling](https://codefling.com). Free plugins install with one click. For the ones you bought, press **Log in** and scan the code, then they show up under the **Owned** filter.

<For edition="carbon">

OxideMod (formerly uMod) is there too, switched off. Open the gear at the top right and untick **Disable external vendor (Plugins tab)**.

</For>

A plugin from anywhere else goes into the `carbon/plugins` folder by hand. [Add your first plugin](/owners/plugins) shows how.

## Let moderators in

Open `carbon/modules/Admin/config.json` and lower the first of these two numbers:

```json
"MinimumAuthLevel": 1,
"MaximumAuthLevel": 2
```

Then load it:

```console
c.reloadmodule Admin
```

`1` is a moderator, added with `moderatorid`, and `2` an owner.

::: warning Everyone who gets in gets everything
Inside that range the whole panel is open: bans, plugins, the server console. Never set the minimum to `0`, that is every player.
:::

The `adminmodule.` permissions don't open the panel for a player outside the range. They only matter when a plugin lets that player in through the `CanAccessAdminModule` hook. The [Admin module page](/modules/admin) lists all of them.

To let someone read the chat and see the players but nothing else, make them an account in the [browser panel](/owners/web-panel#give-each-person-their-own-account). There you choose every right yourself.

## Put your own buttons on it

The **Carbon** tab has a **Quick Actions** section. Press **Edit**, give the button a name and a command, press **Add**. One button can run several commands, separated by `|`:

```console
say Restarting in one minute|server.save
```

Turn on **Confirm Dialog** for anything you wouldn't want to press by accident.

## Change the command

If `/cp` clashes with a plugin, change `OpenCommands` in the same file and restart the server:

```json
"OpenCommands": ["admin"]
```
