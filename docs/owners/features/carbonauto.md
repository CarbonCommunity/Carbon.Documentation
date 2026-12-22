---
title: CarbonAuto
description: Extra server settings that Carbon adds on top of Rust's own convars, such as crafting speed, oven speed and the server browser map name.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { DatabaseIcon } from 'lucide-vue-next'
</script>

# CarbonAuto

CarbonAuto is a set of extra server settings that Carbon adds on top of Rust's own convars. They let you change things Rust doesn't expose, like crafting speed, recycler speed or the map name in the server browser.

Every CarbonAuto setting starts with `c.`. All of them are off by default, so Rust behaves as normal until you change one.

## Quick start

1. Open your server console (or RCon).
2. Run a setting with a value, for example:

   ```bash
   c.craftingspeedmultiplier_nowb 0.5
   c.custommapname "My Awesome Map"
   ```

3. The change applies right away. Carbon saves it to `carbon/config.auto.json` on the next server save.

To turn a setting off again, set it back to `-1`:

```bash
c.craftingspeedmultiplier_nowb -1
```

::: tip Full list
The [Carbon ConVars](/references/convars/) reference always has the current list of settings with their descriptions.

<CarbonButton :icon="DatabaseIcon" href="/references/convars/" text="Carbon ConVars"/><p></p>
:::

## Three ways to change settings

| Where | How |
| --- | --- |
| Server console or RCon | Run `c.<setting> <value>`. Requires admin (auth level 2). |
| Admin panel | Open the in-game [Admin module](/owners/modules/admin-module), go to **Configuration**, then **Carbon Auto**. |
| File | Edit `carbon/config.auto.json` while the server is **stopped**. Carbon reads it on startup. |

::: warning Edit the file only while the server is off
Carbon writes `config.auto.json` every time the server saves. Changes you make to the file while the server runs get overwritten.
:::

## The value `-1` means "off"

Every setting except `c.ovenblacklist` uses `-1` as its default. A setting at `-1` does nothing, and Rust behaves as normal. `c.ovenblacklist` is a list of oven names, so it has a real default (see below). It only matters once you set one of the oven speed settings.

For on/off settings (like `c.nogivenotices`), use `1` to turn them on and `-1` to turn them off.

## Settings that make your server "modded"

Some settings change gameplay a lot. If you set any of them to something other than `-1`, Carbon marks your server as **modded**. Modded servers are listed under the Modded tab in the Rust server browser instead of Community.

These settings have `(*)` after their name in the Admin panel.

To see why your server is modded, and how to fix it, run:

```bash
c.whymodded
```

To undo every change that makes your server modded in one go, run `c.gocommunity`. It resets the modded settings below to `-1`, disables modules that force modded, and turns off the `IsModded` config option (the same as `c.modding 0`).

`c.isforcemodded` shows `True` if a CarbonAuto setting is currently making your server modded.

## All settings

### Gameplay (makes the server modded)

| Setting | What it does |
| --- | --- |
| `c.recycletickmultiplier` | Recycler tick speed multiplier. |
| `c.safezonerecycletickmultiplier` | Recycler tick speed multiplier for safe zone recyclers. |
| `c.researchdurationmultiplier` | Multiplier for how long research tables take. |
| `c.vendingbuydurationmultiplier` | Multiplier for the delay when buying from vending machines. |
| `c.craftingspeedmultiplier_nowb` | Crafting time multiplier without a workbench. |
| `c.craftingspeedmultiplier_wb1` | Crafting time multiplier at a level 1 workbench. |
| `c.craftingspeedmultiplier_wb2` | Crafting time multiplier at a level 2 workbench. |
| `c.craftingspeedmultiplier_wb3` | Crafting time multiplier at a level 3 workbench. |
| `c.mixingspeedmultiplier` | Mixing table speed multiplier. |
| `c.exacavatorresourcetickratemultiplier` | Excavator resource tick rate multiplier. The name has a typo ("exacavator"); type it exactly like this. |
| `c.excavatortimeforfullresourcesmultiplier` | Excavator time multiplier for processing full resources. |
| `c.excavatorbeltspeedmaxmultiplier` | Excavator belt maximum speed multiplier. |
| `c.ovenspeedmultiplier` | Smelting speed multiplier for ovens (furnaces, campfires, and so on). |
| `c.ovenblacklistspeedmultiplier` | Smelting speed multiplier for ovens listed in `c.ovenblacklist`. |

### Other settings

| Setting | Default | What it does |
| --- | --- | --- |
| `c.ovenblacklist` | `furnace,bbq.static,furnace.large` | Comma-separated oven prefab names (partial matches count) that ignore `c.ovenspeedmultiplier`. They use `c.ovenblacklistspeedmultiplier` instead, or stay at normal speed while that is `-1`. |
| `c.notechtreeunlock` | `-1` | Set to `1` to stop players from unlocking anything in tech trees. |
| `c.nogivenotices` | `-1` | Set to `1` to hide the "gave" chat message when an admin gives items. |
| `c.noadminchatcolor` | `-1` | Set to `1` to show admin names in chat with the normal player color instead of green. |
| `c.nodevchatcolor` | `-1` | Set to `1` to show Facepunch developer names in chat with the normal player color instead of orange. |
| `c.defaultserverchatname` | `-1` | Name shown on server chat messages. |
| `c.defaultserverchatcolor` | `-1` | Color of the name on server chat messages. |
| `c.defaultserverchatid` | `-1` | SteamID whose avatar is used as the icon for server chat messages. |
| `c.custommapname` | `-1` | Map name shown in the Rust server browser. Longer names are cut to 64 characters. |

## The config file

Despite the `.json` name, `carbon/config.auto.json` is a plain text list, one setting per line, in the same `c.<setting> "value"` form you'd type in the console. Carbon reads it on startup. A fresh file looks like this:

```ini
c.recycletickmultiplier "-1"
c.safezonerecycletickmultiplier "-1"
c.researchdurationmultiplier "-1"
c.vendingbuydurationmultiplier "-1"
c.craftingspeedmultiplier_nowb "-1"
c.craftingspeedmultiplier_wb1 "-1"
c.craftingspeedmultiplier_wb2 "-1"
c.craftingspeedmultiplier_wb3 "-1"
c.mixingspeedmultiplier "-1"
c.exacavatorresourcetickratemultiplier "-1"
c.excavatortimeforfullresourcesmultiplier "-1"
c.excavatorbeltspeedmaxmultiplier "-1"
c.ovenspeedmultiplier "-1"
c.ovenblacklistspeedmultiplier "-1"
c.defaultserverchatname "-1"
c.defaultserverchatcolor "-1"
c.defaultserverchatid "-1"
c.ovenblacklist "furnace,bbq.static,furnace.large"
c.notechtreeunlock "-1"
c.nogivenotices "-1"
c.noadminchatcolor "-1"
c.nodevchatcolor "-1"
c.custommapname "-1"
```

The line order may differ on your server. That's fine.

::: info Not in Minimal
CarbonAuto isn't included in the [Minimal](/owners/features/minimal) build.
:::

## Related

- [Carbon ConVars reference](/references/convars/)
- [Configuring Carbon](/owners/configuring-carbon)
- [Admin module](/owners/modules/admin-module)
