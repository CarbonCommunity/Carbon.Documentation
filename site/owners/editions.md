---
title: Pick an edition
description: Carbon + Oxide, Carbon Vanilla or Carbon Minimal. Answer two questions, compare them in a table and switch later.
---

# Pick an edition

Take Carbon + Oxide if you’re not sure. It runs every plugin the other two run. The others leave parts out for servers that don’t need them.

<EditionPicker />

## Side by side

Click a name to set the whole site to that edition.

<EditionTable />

Image Database, Hammer, the color, date and file pickers and the dialogs are in all three, because plugins build on them.

## Will this plugin run on Vanilla?

Open its file and look at the word after the colon:

| The line says | Carbon + Oxide, Minimal | Vanilla |
| --- | --- | --- |
| `class Kits : RustPlugin` | runs | doesn’t run |
| `class Kits : CovalencePlugin` | runs | doesn’t run |
| `class Kits : CarbonPlugin` | runs | doesn’t run |
| `class Kits : VanillaPlugin` | runs | runs |

The third line surprises people. A `CarbonPlugin` is made for Carbon, but it builds on Oxide’s plugin class to get permissions, timers and config files. Vanilla doesn’t have that class.

Vanilla has no permissions to hand out. Module commands such as `/vanish` therefore work for server owners only. The admin panel goes by Rust’s auth level, so you can still [let moderators in](/owners/admin-panel#let-moderators-in).

## Switch later

Your plugins and settings stay when you change editions.

**From Vanilla or Minimal to Carbon + Oxide:** stop the server, [download the archive](/owners/install#download-carbon) and unpack it over the old one.

**To Vanilla or Minimal:** updates and archives add files but never delete any, so the parts you want to lose would stay. Stop the server, delete the folder `carbon/managed`, then unpack the new archive.

Carbon then updates within the edition you unpacked.

<For edition="vanilla">

A config file or a permission from before is still on disk after the switch to Vanilla. Nothing reads it until you go back.

</For>

## Which build of it?

The download also asks for a build. **Stable** is for every normal server.

- **Edge** has what changed in Carbon in the last few days. It’s for a test server, and for trying a fix that isn’t in Stable yet.
- **Rust Staging, Release and Aux** are for servers on one of Rust’s test branches. Those need a build made for the same branch.

Some of these come as `Debug`. That’s the same Carbon with extra tools for plugin authors and without the speed optimizations.

Files with `Ferrite` in the name are for Rust’s new server that runs on .NET and not on Unity. If you didn’t choose that branch on purpose, you don’t have it.
