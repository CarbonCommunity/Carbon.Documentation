---
title: Vanish Module
description: Let admins become invisible to players, NPCs and turrets with a single chat command.
---

# Vanish Module

Vanish lets staff become invisible. Other players can't see or hear them, and NPCs, Bradley and most AI ignore them.

It is off by default. Use it to watch suspected cheaters or moderate without being noticed.

![Vanish Module](/misc/vanish_a.webp){width=1640px height=502px}

## Quick start

1. In the server console, run `c.setmodule Vanish 1`.
2. Give yourself the permission: `c.grant user 76561198000000000 vanish.allow`.
3. In game, type `/vanish` in chat. Type it again to reappear.

## What happens when you vanish

- Other players stop receiving your player. You disappear from their screen.
- Your collider is turned off and you are removed from entity searches. NPCs ignore you, Bradley won't target you, and a patrol helicopter strafing you stops.
- Effects and signals you cause are hidden from other players.
- Anti-hack checks are paused for you, so you can fly and move freely.
- Items you pick up don't get your ownership.
- If you are an admin, noclip turns on (`ToggleNoclipOnVanish`).
- A small "You are currently invisible." text shows at the bottom of your screen.

When you reappear, all of this is undone. If `TeleportBackOnUnvanish` is on, you are moved back to where you vanished.

If you disconnect while vanished, you are vanished again when you wake up (until the server restarts).

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule Vanish 1` |
| Turn off | `c.setmodule Vanish 0` (makes everyone visible again) |
| Config file | `carbon/modules/Vanish/config.json` |
| Reload config | `c.loadmodule Vanish` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

## Command

| Command | Permission | What it does |
| --- | --- | --- |
| `/vanish` | `vanish.allow` | Toggles vanish for yourself. |

Change the command name with the `VanishCommand` config key.

## Permissions

| Permission | What it does |
| --- | --- |
| `vanish.allow` | Can use the vanish command. |
| `vanish.unlock` | Can open locked doors and loot locked containers while vanished. |
| `vanish.permanent` | Vanishes automatically on wake-up and can't unvanish. |

You can rename each permission in the config.

## Config keys

### Behavior

| Key | Default | What it does |
| --- | --- | --- |
| `VanishPermission` | `vanish.allow` | Permission to use the command. |
| `VanishUnlockWhileVanishedPermission` | `vanish.unlock` | Permission to open locks while vanished. |
| `PermanentVanishPermission` | `vanish.permanent` | Permission that keeps the player vanished. |
| `VanishCommand` | `vanish` | Name of the chat command. |
| `ToggleNoclipOnVanish` | `true` | Turn noclip on when an admin vanishes. |
| `ToggleNoclipOnUnvanish` | `false` | Turn noclip off when an admin reappears. |
| `TeleportBackOnUnvanish` | `false` | Move the player back to where they vanished. |
| `CanDamageWhenVanished` | `true` | If `false`, vanished players can't damage things they don't own. |
| `EnableLogs` | `true` | Log vanish and unvanish with the player's position. |

### Sounds and effects

| Key | Default | What it does |
| --- | --- | --- |
| `WhooshSoundOnVanish` | `true` | Play the `Effect.Vanishing` effect when vanishing. |
| `GutshotScreamOnUnvanish` | `true` | Play the `Effect.Unvanishing` effect when reappearing. |
| `BroadcastVanishSounds` | `false` | If `true`, nearby players hear the effects too. If `false`, only you hear them. |
| `Effect.Vanishing` | `assets/prefabs/npc/patrol helicopter/effects/rocket_fire.prefab` | Effect prefab for vanishing. |
| `Effect.Unvanishing` | `assets/bundled/prefabs/fx/player/gutshot_scream.prefab` | Effect prefab for reappearing. |

### On-screen text and icon

| Key | Default | What it does |
| --- | --- | --- |
| `InvisibleText` | `You are currently invisible.` | Text shown while vanished. Empty hides it. |
| `InvisibleTextSize` | `10` | Font size. |
| `InvisibleTextColor` | `#8bba49` | Text color. |
| `InvisibleTextAnchor` | `7` | Text alignment, see `[Anchor] Legend` in the config. `7` is LowerCenter. |
| `InvisibleTextAnchorX` | `[0, 1]` | Horizontal min and max of the text box (0 to 1). |
| `InvisibleTextAnchorY` | `[0, 0.025]` | Vertical min and max of the text box (0 to 1). |
| `InvisibleIconUrl` | empty | Image URL for an icon. Empty means no icon. |
| `InvisibleIconColor` | `1 1 1 0.3` | Icon color (RGBA, 0 to 1). |
| `InvisibleIconMinAnchor` | `[0.5, 0]` | Icon anchor min. |
| `InvisibleIconMaxAnchor` | `[0.5, 0]` | Icon anchor max. |
| `InvisibleIconMinOffset` | `[-350, 15]` | Icon offset min, in pixels. |
| `InvisibleIconMaxOffset` | `[-250, 125]` | Icon offset max, in pixels. |

## Default config

These are the default settings, shown with the module turned on.

```json
{
  "Enabled": true,
  "Config": {
    "[Anchor] Legend": "(0=UpperLeft, 1=UpperCenter, 2=UpperRight, 3=MiddleLeft, 4=MiddleCenter, 5=MiddleRight, 6=LowerLeft, 7=LowerCenter, 8=LowerRight)",
    "VanishPermission": "vanish.allow",
    "VanishUnlockWhileVanishedPermission": "vanish.unlock",
    "PermanentVanishPermission": "vanish.permanent",
    "VanishCommand": "vanish",
    "ToggleNoclipOnVanish": true,
    "ToggleNoclipOnUnvanish": false,
    "InvisibleText": "You are currently invisible.",
    "InvisibleTextSize": 10,
    "InvisibleTextColor": "#8bba49",
    "InvisibleTextAnchor": 7,
    "InvisibleTextAnchorX": [0.0, 1.0],
    "InvisibleTextAnchorY": [0.0, 0.025],
    "InvisibleIconUrl": "",
    "InvisibleIconColor": "1 1 1 0.3",
    "InvisibleIconMinAnchor": [0.5, 0.0],
    "InvisibleIconMaxAnchor": [0.5, 0.0],
    "InvisibleIconMinOffset": [-350.0, 15.0],
    "InvisibleIconMaxOffset": [-250.0, 125.0],
    "Effect": {
      "Vanishing": "assets/prefabs/npc/patrol helicopter/effects/rocket_fire.prefab",
      "Unvanishing": "assets/bundled/prefabs/fx/player/gutshot_scream.prefab"
    },
    "BroadcastVanishSounds": false,
    "WhooshSoundOnVanish": true,
    "GutshotScreamOnUnvanish": true,
    "EnableLogs": true,
    "TeleportBackOnUnvanish": false,
    "CanDamageWhenVanished": true
  }
}
```

::: info Carbon 3.0
Permission checks go through Carbon's access control. With the Oxide package installed, permissions work as above. Without it, only server owners can vanish. [Learn more](/owners/carbon-3)
:::

## For developers

The module calls two hooks you can use in plugins:

| Hook | When |
| --- | --- |
| `void OnCarbonVanished(BasePlayer player)` | A player vanishes. |
| `void OnCarbonUnvanished(BasePlayer player)` | A player reappears. |

```csharp
namespace Carbon.Plugins;

[Info("VanishLogger", "you", "1.0.0")]
public class VanishLogger : CarbonPlugin
{
    private void OnCarbonVanished(BasePlayer player)
    {
        Puts($"{player.displayName} vanished");
    }

    private void OnCarbonUnvanished(BasePlayer player)
    {
        Puts($"{player.displayName} reappeared");
    }
}
```

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
- [Hooks reference](/references/hooks/)
