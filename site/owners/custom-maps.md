---
title: Use your own map
description: Make a map in the Map Editor, load it on your server, and let Carbon add ship routes, Bradleys, wiring, loot and shops to it.
---

# Use your own map

Rust can load any `.map` file instead of making one from a seed. Make yours in the [Map Editor](/tools/map-editor/), or open one the game made and change it.

## Load it on your server

1. Save the map in the editor.
2. Upload the file to a place anyone can download it from with a direct link. Players download it from there too when they join.
3. Add the link to your start command, and restart:

```console
+server.levelurl "https://example.com/my-map-1.map"
```

With a link set, Rust ignores `server.seed` and `server.worldsize`.

::: warning Give every version a new name
The server and your players keep the file they downloaded for a link. If you replace the file and keep the link, some of them still have the old map and can't join. Call the next one `my-map-2.map`.
:::

## What Carbon adds

These are saved inside the map file. A server without Carbon loads the same map and ignores them.

| In the editor | On your server |
| --- | --- |
| Logic, **Cargo ship** | The cargo ship follows the route you drew |
| Logic, **Bradley** | A Bradley patrols the path you drew, and a new one comes some time after it was destroyed |
| Logic, **Wires** | Switches, doors, lights and pumps on the map are connected when the server starts |
| Logic, **Loot** | Crates and barrels hold the items you chose, and fill up again if you want them to |
| Logic, **Shops** | Vending machines sell what you chose, for the price you chose |
| Logic, **Rules** | Loot, resources, junk piles, NPCs and vehicles you placed come back after the time you set |
| Logic, **Rules**, **Where players start** | Players start only at the spawn points you placed |
| Properties, **On a Carbon server** | A thing can't be damaged or picked up, runs without power, starts switched on, has a code lock, or wears the Steam skin whose ID you typed |
| Properties, **Scale** | Doors, crates, furniture and everything else the server spawns has the size you gave it. Without Carbon, players see it at full size |

When the server has started, its console says what it found:

```console
Map extras: 12 cargo ship points, 1 Bradley patrols, 2 of 2 connections, 3 of 3 entities, 40 that come back, 6 spawn points
```

If it says fewer than the map has, or nothing at all, [update Carbon](/owners/updates) first.

Doors, lights, furniture and other things you place don't decay, and players can't pick them up. The arm of a giant excavator points the way you turned the excavator.

## Maps made with RustEdit

RustEdit keeps wires, loot, shops, NPCs and routes in the map in its own way, and only its extension for the server reads them. You can go on using it: when you move, copy or delete something here, its wires follow.

Some maps made with RustEdit 2 are locked. They work as before, but nobody can change what is locked.

## The size and seed of the editor

A size and a seed make the same map in the editor every time. It isn't the map a Rust server makes from them: the editor has its own generator. To change a map your server made, open its `.map` file in the editor. It's in your server's `server/<identity>` folder.

## Keep the ship off the land

The cargo ship is 150 meters long and turns slowly. It goes exactly where you drew the route, through islands and monuments as well. Draw it far out, with wide corners.
