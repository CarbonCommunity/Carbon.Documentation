---
title: Gameplay tweaks
description: Make furnaces, recyclers and crafting faster without a plugin, and find out what lists your server as Modded.
---

# Gameplay tweaks

Pick what should go faster and copy the command. Carbon changes these things itself, you don't need a plugin for them.

<For edition="minimal">

::: info Not in Carbon Minimal
Minimal doesn't have these commands. Use a plugin for the same effect, or [switch to another edition](/owners/updates#switch-to-another-channel-or-edition).
:::

</For>

<AutoTuner />

The change applies right away, except for the excavator. Carbon saves it with the next server save, so run `server.save` if you want to restart straight after.

## Read the numbers

Most of these values multiply **time**. Smaller is faster:

| Value | A 10 second job takes |
| --- | --- |
| `0.1` | 1 second |
| `0.5` | 5 seconds |
| `2` | 20 seconds |
| `-1` | 10 seconds. Carbon leaves it to Rust |

`c.mixingspeedmultiplier` is the exception: there `2` is twice as fast.

To undo one, set it to `-1`. `1` changes nothing in the game either, but still counts as a change and lists you as Modded.

## Furnaces have a value of their own

`c.ovenspeedmultiplier` doesn't touch furnaces. They are on a list, and everything on that list follows `c.ovenblacklistspeedmultiplier`. This is the list as it comes:

```console
c.ovenblacklist "furnace,bbq.static,furnace.large"
```

Each entry matches any oven with that text in its prefab name, so `furnace` covers the electric one as well. Empty the list with `c.ovenblacklist ""` and one value rules everything that burns.

## Crafting has four values

They depend on how far your workbench is above what the item needs:

| Command | Used when the workbench is |
| --- | --- |
| `c.craftingspeedmultiplier_nowb` | exactly the level the item needs, or no workbench for an item that needs none |
| `c.craftingspeedmultiplier_wb1` | one level higher |
| `c.craftingspeedmultiplier_wb2` | two levels higher |
| `c.craftingspeedmultiplier_wb3` | three levels higher |

Rust already speeds up crafting at a better workbench. Your value multiplies on top of that. Set all four to the same number, as the builder above does, and everything speeds up evenly.

## Name the server, the chat and the map

None of these make you Modded:

```console
c.defaultserverchatname "My Server"
c.defaultserverchatcolor "#ff5b38"
c.defaultserverchatid 76561198000000000
c.custommapname "Two islands"
```

The first three change who messages from the server come from. The ID is a Steam account whose picture shows next to them. The map name appears in the server browser and can be 64 characters long.

## Be listed as Community

A fresh Carbon lists your server as Modded. To change that:

```console
c.modding 0
```

That is enough if you changed nothing else. If the server is still under Modded, ask why:

```console
c.whymodded
```

It prints every reason with the command that fixes it. There are three kinds:

| Reason | Fix |
| --- | --- |
| Carbon's own setting is on | `c.modding 0` |
| A speed value on this page is changed | Set it to `-1` |
| [Gather Manager](/modules/gather-manager) or [Stack Manager](/modules/stack-manager) is on | `c.setmodule GatherManager 0`, `c.setmodule StackManager 0` |

Carbon doesn't look at what your plugins do. A plugin with ten times the resources on a Community server is against Facepunch's rules, and keeping to them is up to you.

## Edit the file instead

All values are in `carbon/config.auto.json`. Despite the name it is a list of commands, one per line. Stop the server before you edit it, because every server save writes the file again.

More changes than these, like gather rates and stack sizes, are in the [modules](/modules/).
