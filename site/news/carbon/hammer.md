---
layout: landing
title: Carbon Hammer
description: Look at anything in creative mode, see what it is, and move, toggle, repair or remove it.
date: 2026-02-01
author: Raul
cover: /news/hammer-update.webp
scene: hammer-header
tags: [carbon, creative, hammer, mode, rust]
---

<NewsPost>
<NewsSection>

Rust's creative mode lets you build for free. Hammer fills in the rest: hold a hammer, look at something, and you see what it is and can change it.

![The panel next to a deployable, with its name, owner and health](/news/hammer-firstlook1.webp){width=1600 height=900}

![The panel on a building block](/news/hammer-firstlook2.webp){width=1600 height=900}
![The panel on an electrical item](/news/hammer-firstlook3.webp){width=1600 height=900}

</NewsSection>
<NewsSection scene="rifle">

## Turn it on

```console
c.setmodule Hammer 1
togglecreativemodeuser YourName 1
```

Then hold a **Hammer** or the **Garry's Mod Tool Gun**.

Moderators and admins can skip either requirement for themselves. Type this in the F1 console:

```console
hammer creativebypass 1
hammer hammerbypass 1
```

The first shows the panel without creative mode, the second without a hammer in your hand.

</NewsSection>
<NewsSection scene="ghost-ship">

## Move things

Press the right mouse button to pick something up and again to put it down.

<video controls preload="none" poster="/news/hammer-move.webp" src="/news/hammer-move.mp4" width="1280" height="720"></video>

Things snap to what they fit on. Hold sprint to place them freely, and press R to turn them.

<video controls preload="none" poster="/news/hammer-movesnapping.webp" src="/news/hammer-movesnapping.mp4" width="1280" height="720"></video>

</NewsSection>
<NewsSection scene="minifridge">

## Toggle things

The middle mouse button does what makes sense for the thing you look at. With sprint held, it locks or unlocks.

<video controls preload="none" poster="/news/hammer-interacts.webp" src="/news/hammer-interacts.mp4" width="1280" height="720"></video>

| Looking at | You see | Middle mouse |
| --- | --- | --- |
| Most things | Name, owner, health | On or off, open or closed |
| Sleeping bag | Who it is assigned to | |
| Quarry, pump jack | What it digs up | The next resource |
| Quarry engine switch | | Starts or stops the quarry |
| Door, modular car | The code, after you press **Show extra settings** | Opens or closes |
| Electrical item | The power going through | On or off |
| Planter box | Temperature of the plants | |
| Vending machine | | Turns it around |
| Building block | | Rotates it, if it can |

</NewsSection>
<NewsSection>

## Repair or remove a building

Hit a building block and the whole building is repaired. To destroy all of it, look at a block, press **Show extra settings** and then **Destroy Building**. Put the hammer away to stop either one halfway.

![Progress while a building is destroyed](/news/hammer-builddestroy.webp){width=651 height=106}
![Progress while a building is repaired](/news/hammer-buildrepair.webp){width=651 height=106}

</NewsSection>
<NewsSection>

## Set it up your way

`hammer` in the F1 console lists your own settings, like how far away you can pick things up. They are per player.

![The list of options in the console](/news/hammer-commands.webp){width=1411 height=233}

You can also drag the panel somewhere else on the screen.

<video controls preload="none" poster="/news/hammer-moveui.webp" src="/news/hammer-moveui.mp4" width="1280" height="720"></video>

Settings for the whole server are on the [Hammer page](/modules/hammer).

</NewsSection>
</NewsPost>
