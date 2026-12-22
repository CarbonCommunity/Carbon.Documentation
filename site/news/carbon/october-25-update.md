---
layout: landing
title: October Update
description: Drag and drop in player interfaces, custom vitals, entity scaling, and accounts for the Control Panel.
date: 2025-10-01
author: Raul
cover: /news/october-25-update.webp
scene: october-header
tags: [carbon, control, panel, cui, rust, update]
---

<NewsPost>
<NewsSection>

Facepunch merged several long-awaited changes from the community into Rust, and Carbon supports them from day one. On our side, the Control Panel now has accounts.

</NewsSection>
<NewsSection scene="wall-cabinet">

## Drag and drop in interfaces

A panel can be made draggable, and your plugin hears where the player put it. Kulltero added this to Rust in [#55](https://github.com/Facepunch/Rust.Community/pull/55).

<video controls preload="none" poster="/news/draggables-demo.webp" src="/news/draggables-demo.mp4" width="1280" height="720"></video>

You can also rotate any element, thanks to 0xF in [#69](https://github.com/Facepunch/Rust.Community/pull/69). [Interfaces with CUI](/devs/cui) shows how to use both.

</NewsSection>
<NewsSection>

## Custom vitals

Jake Rich added a way to put your own bars next to health, food and water, with your colors, texts and icon. This is all you can set:

```cs
public Color backgroundColor;
public Color leftTextColor;
public Color rightTextColor;
public Color iconColor;
public string leftText;
public string rightText;
public string icon;
public bool active;
public int timeLeft;
```

`icon` is a string, but takes the CRC of a picture in `FileStorage`. For a countdown, set `timeLeft` and write `{timeleft:ss}` in `rightText`. It only counts on the player's screen, nothing happens at zero.

Carbon has a manager that sends them for you: [Custom vitals](/devs/vitals).

</NewsSection>
<NewsSection scene="community">

## Bigger and smaller entities

Set `networkEntityScale` to `true` on an entity, change `transform.localScale` and call `SendNetworkUpdate()`. Players see the new size.

To try it, look at something in the game and type `ent scale 2`. `ent scale 1` puts it back.

</NewsSection>
<NewsSection>

## Your own item icons

Put the CRC of a picture from `FileStorage` in `item.itemImageId` and call `item.MarkDirty()`. The item shows it right away.

</NewsSection>
<NewsSection>

## Smaller things that now work

- Dropped items show their custom name.
- The drone fee you set is the one players see.
- Melee weapons can be made impossible to throw.
- A changed maximum health scales correctly on the player's screen.

</NewsSection>
<NewsSection scene="spotlight">

## Accounts for the Control Panel

Until now the [Control Panel](/tools/control-panel/) connected through Rust's RCON, with one password that could do everything. Carbon now has its own connection, and every person can have a password with only the rights they need. They see the tabs they have rights for and nothing else.

It is off until you configure it. [Manage it from a browser](/owners/web-panel) walks you through it.

The full list of changes is in the [release notes](/references/release-notes/) of 2.0.211.

</NewsSection>
</NewsPost>
