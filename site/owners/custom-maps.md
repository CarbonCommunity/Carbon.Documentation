---
title: Use your own map
description: Make a map in the Map Editor, load it on your server, and let Carbon add ship routes, Bradleys, wiring, loot, shops and zones to it.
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
| Logic, **Zones** | Areas have their own rules: no building, no PvP, radiation, NPCs, teleporters and more. [See below](#give-an-area-its-own-rules). |
| Logic, **Rules** | Loot, resources, junk piles, NPCs and vehicles you placed come back after the time you set |
| Logic, **Rules**, **Where players start** | Players start only at the spawn points you placed |
| Properties, **On a Carbon server** | A thing can't be damaged or picked up, runs without power, starts switched on, or has a code lock |
| Properties, **Scale** | Doors, crates, furniture and everything else the server spawns has the size you gave it. Without Carbon, players see it at full size |

When the server has started, its console says what it found:

```console
Map extras: 12 cargo ship points, 1 Bradley patrols, 2 of 2 connections, 3 of 3 entities, 40 that come back, 6 spawn points, 4 of 4 zones
```

If it says fewer than the map has, or nothing at all, [update Carbon](/owners/updates) first.

Doors, lights, furniture and other things you place don't decay, and players can't pick them up. The arm of a giant excavator points the way you turned the excavator.

## Give an area its own rules

1. In the editor, pick **Logic** and then **Zones**.
2. Choose a shape, and what the zone starts as, such as **Safe zone** or **Radiation**.
3. Click **Draw a zone** and drag on the map. For an outline, click its corners one after another and press Enter.
4. Drag the white handles to change the zone, and set the rest in the panel.

| Setting | What it does on your server |
| --- | --- |
| **No building** | Players can't build or place anything |
| **No PvP** | Players can't hurt each other when one of them is in the zone. NPCs still can. |
| **No raiding** | Players can't damage what others built |
| **No decay** | What players built stays without upkeep |
| **No sleeper looting** | Nobody can loot players who are asleep |
| **No vehicles** | Nobody can get into one, and whoever drives in has to get out. Helicopters can fly through. |
| **Safe zone** | Works like the Outpost |
| **Radiation**, **Comfort**, **Fixed temperature** | What the air is like. Clothes help against radiation as they do elsewhere. |
| **Coming in**, **Leaving** | A message for the player. `{player}` and `{zone}` turn into their names. |
| **On the map** | The name, a circle, or both on the map players open. The circle is about as large as the zone, whatever its shape. |
| **Name above the health** | Players see the name as long as they're in the zone |
| **Sends players to** | Takes players who stay for some seconds to the middle of another zone. People in a vehicle have to get out first. |
| **NPCs** | Scientists or animals live in the zone and come back some time after they died |

For a teleporter, draw two zones that start as **Teleporter**. They lead to each other. Players who arrive only go back after they stepped out of the zone once.

Type `c.mapzones` in the server console to see every zone and how many players are in it. Plugins can [use the zones too](/devs/map-zones).

## Maps made with RustEdit

RustEdit keeps wires, loot, shops, NPCs and routes in the map in its own way, and only its extension for the server reads them. You can go on using it: when you move, copy or delete something here, its wires follow.

Carbon can also take over, so you don't need the extension:

1. Open the map in the editor, and pick **File**, **Check the map**.
2. Click **Use it with Carbon** where it says what RustEdit has in the map.
3. Read what it says afterwards. Anything that couldn't come along is named there.
4. Save the map under a new name.

Wires, loot, shops and Bradley routes are then under **Logic**. NPCs stand on the map like anything else you place, and come back after the time RustEdit had for them. RustEdit's own data is no longer in the map, so nothing happens twice if the extension is still there.

Some maps made with RustEdit 2 are locked. They work as before, but nobody can change or take over what is locked.

## The size and seed of the editor

A size and a seed make the same map in the editor every time. It isn't the map a Rust server makes from them: the editor has its own generator. To change a map your server made, open its `.map` file in the editor. It's in your server's `server/<identity>` folder.

## Keep the ship off the land

The cargo ship is 150 meters long and turns slowly. It goes exactly where you drew the route, through islands and monuments as well. Draw it far out, with wide corners.
