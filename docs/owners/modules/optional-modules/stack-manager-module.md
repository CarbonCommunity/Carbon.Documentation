---
title: Stack Manager Module
description: Change item stack sizes by category or per item, with global multipliers and a blacklist.
---

# Stack Manager Module

Stack Manager changes how many items fit in one inventory slot. You can scale whole categories, set exact sizes for single items, and exclude items you don't want touched.

It is off by default. Use it for higher-rate servers or to reduce inventory clutter.

![Stack Manager Module](/misc/stackmanager_a.webp){width=1640px height=502px}

## Quick start

1. In the server console, run `c.setmodule StackManager 1`.
2. Open `carbon/modules/StackManager/config.json`.
3. Change the category values, for example `"Resources": 2.0` to double resource stacks.
4. Run `c.loadmodule StackManager` to apply your changes.

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule StackManager 1` |
| Turn off | `c.setmodule StackManager 0` (restores vanilla stack sizes) |
| Config file | `carbon/modules/StackManager/config.json` |
| Data file | `carbon/modules/StackManager/data.json` (the original vanilla stack sizes) |
| Reload config | `c.loadmodule StackManager` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

::: info Modded tag
This module changes gameplay, so Carbon lists it as a reason your server is modded. Run `c.whymodded` to see all the reasons.
:::

## How stack sizes are worked out

The module remembers each item's vanilla stack size in its data file. It then sets the new size like this:

- **Item in `Items`:** new size = the value you set × `GlobalItemsMultiplier`. Categories and the blacklist are ignored for these items.
- **Otherwise, item in a listed category:** new size = vanilla size × category value × `GlobalMultiplier`.
- **Item in `Blacklist`:** category and global multipliers are not applied.

Stack sizes are never set below 1.

Some items are always skipped, whatever you set:

- Photos.
- Items that hold other items, when `ProhibitItemContainerStacking` is `true`.
- Items with contents you can consume (like water bottles), when `ProhibitItemConsumableContainerStacking` is `true`.
- Fishable items, when `ProhibitItemFishableStacking` is `true`.

## Config keys

| Key | Default | What it does |
| --- | --- | --- |
| `GlobalMultiplier` | `1.0` | Multiplies every category value. |
| `GlobalItemsMultiplier` | `1.0` | Multiplies every value in `Items`. |
| `ProhibitItemContainerStacking` | `false` | Don't change items that contain other items. |
| `ProhibitItemConsumableContainerStacking` | `true` | Don't change items with consumable contents. |
| `ProhibitItemFishableStacking` | `false` | Don't change fishable items. |
| `Categories` | every category at `1.0` | Multiplier per item category. |
| `Items` | empty | Exact stack size per item short name. |
| `Blacklist` | `water`, `water.salt`, `water.radioactive` | Item short names to leave out of category scaling. |

Category names: `Ammunition`, `Attire`, `Component`, `Construction`, `Electrical`, `Food`, `Fun`, `Items`, `Medical`, `Misc`, `Resources`, `Tool`, `Traps`, `Weapon`.

Find item short names in the [items reference](/references/items/).

## Example config

Resources stack 5x, food 3x, and scrap is set to exactly 5000.

```json
{
  "Enabled": true,
  "Config": {
    "GlobalMultiplier": 1.0,
    "GlobalItemsMultiplier": 1.0,
    "ProhibitItemContainerStacking": false,
    "ProhibitItemConsumableContainerStacking": true,
    "ProhibitItemFishableStacking": false,
    "Categories": {
      "Ammunition": 1.0,
      "Attire": 1.0,
      "Component": 1.0,
      "Construction": 1.0,
      "Electrical": 1.0,
      "Food": 3.0,
      "Fun": 1.0,
      "Items": 1.0,
      "Medical": 1.0,
      "Misc": 1.0,
      "Resources": 5.0,
      "Tool": 1.0,
      "Traps": 1.0,
      "Weapon": 1.0
    },
    "Items": {
      "scrap": 5000
    },
    "Blacklist": [
      "water",
      "water.salt",
      "water.radioactive"
    ]
  }
}
```

## Commands and permissions

This module has no commands or permissions. It applies to every player.

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Gather Manager Module](/owners/modules/optional-modules/gather-manager-module)
- [Items reference](/references/items/)
