---
title: Gather Manager Module
description: Change how many resources players get from gathering, pickups, quarries and the excavator.
---

# Gather Manager Module

Gather Manager multiplies the resources players get. You set a multiplier per item, or one for everything, for each gather source.

It is off by default. Use it to run a 2x, 5x or custom-rate server without a plugin.

![Gather Manager Module](/misc/gathermanager_a.webp){width=1640px height=502px}

## Quick start

1. In the server console, run `c.setmodule GatherManager 1`.
2. Open `carbon/modules/GatherManager/config.json`.
3. Change the `"*"` values to your rate, for example `2.0` for 2x.
4. Run `c.loadmodule GatherManager` to load your changes.

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule GatherManager 1` |
| Turn off | `c.setmodule GatherManager 0` |
| Config file | `carbon/modules/GatherManager/config.json` |
| Reload config | `c.loadmodule GatherManager` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

::: info Modded tag
This module changes gameplay, so Carbon lists it as a reason your server is modded. Run `c.whymodded` to see all the reasons.
:::

## Gather sources

Each source has its own list of multipliers.

| Key | Applies to |
| --- | --- |
| `Gather` | Hitting trees, rocks, ore and corpses (including bonus hits), harvesting plants, and catching fish. |
| `Pickup` | Picking up collectibles from the ground, like hemp, mushrooms and loose stones. |
| `Quarry` | Mining quarry output (pump jacks are quarries too). |
| `Excavator` | Giant Excavator output. |

## How multipliers work

- Each list maps an item short name to a multiplier, for example `"wood": 2.0`.
- `"*"` is the fallback for any item not listed.
- If an item is not listed and there is no `"*"`, the multiplier is `1.0`.
- The result is rounded up. 3 stones at `0.5` gives 2, not 1.5.

Find item short names in the [items reference](/references/items/).

## Default config

These are the default settings, shown with the module turned on.

```json
{
  "Enabled": true,
  "Config": {
    "Quarry": {
      "*": 1.0
    },
    "Excavator": {
      "*": 1.0
    },
    "Pickup": {
      "*": 1.0,
      "seed.black.berry": 1.0,
      "seed.blue.berry": 1.0,
      "seed.corn": 1.0,
      "seed.green.berry": 1.0,
      "seed.hemp": 1.0,
      "seed.potato": 1.0,
      "seed.pumpkin": 1.0,
      "seed.red.berry": 1.0,
      "seed.white.berry": 1.0,
      "seed.yellow.berry": 1.0
    },
    "Gather": {
      "*": 1.0,
      "skull.wolf": 1.0,
      "skull.human": 1.0
    }
  }
}
```

The seeds and skulls are listed so you can keep them at `1.0` while raising `"*"`.

## Example: 3x server

This triples everything, but keeps hemp seeds, corn seeds and skulls at vanilla rates. Other seeds use the `"*"` value.

```json
{
  "Enabled": true,
  "Config": {
    "Quarry": { "*": 3.0 },
    "Excavator": { "*": 3.0 },
    "Pickup": {
      "*": 3.0,
      "seed.hemp": 1.0,
      "seed.corn": 1.0
    },
    "Gather": {
      "*": 3.0,
      "skull.wolf": 1.0,
      "skull.human": 1.0
    }
  }
}
```

## Commands and permissions

This module has no commands or permissions. It applies to every player.

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Stack Manager Module](/owners/modules/optional-modules/stack-manager-module)
- [Items reference](/references/items/)
