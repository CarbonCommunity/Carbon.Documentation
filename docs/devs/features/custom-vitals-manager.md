---
title: Custom Vitals Manager
description: Show your own status boxes above the player's health bar, for everyone or for one player.
---

# Custom Vitals Manager

Custom vitals are the small status boxes Rust shows above the player's health area. `CustomVitalManager` lets your plugin add, update and remove them, either for all players or for one player.

<image src="/misc/custom-vitals.webp"/>

## Quick start

```csharp
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("VitalExample", "you", "1.0.0")]
public class VitalExample : CarbonPlugin
{
    private CustomVitalManager.SharedIdentifiableVital _vital;

    private void OnServerInitialized()
    {
        var info = CustomVitalManager.RentVitalInfo(
            backgroundColor: new Color(0f, 0f, 0f, 0.9f),
            leftText: "Event starting soon", leftTextColor: Color.white);

        // Shows the vital to every player, and to players who join later
        _vital = CustomVitalManager.AddSharedVital(info);
    }

    private void Unload()
    {
        if (_vital != null) CustomVitalManager.RemoveSharedVital(_vital);
    }
}
```

## What a vital contains

Each vital is a Rust `CustomVitalInfo`. `CustomVitalManager.RentVitalInfo` gets one from Facepunch's pool and fills it in. Every argument is optional.

| Field | Type | What it does |
| --- | --- | --- |
| `icon` | `string` | Icon image. Pass a file storage ID, for example from the Image Database. |
| `iconColor` | `Color` | Tint of the icon. |
| `backgroundColor` | `Color` | Background of the box. |
| `leftText` / `leftTextColor` | `string` / `Color` | Text on the left side. |
| `rightText` / `rightTextColor` | `string` / `Color` | Text on the right side. |
| `timeLeft` | `int` | Countdown in seconds, used by the `{timeleft:...}` placeholder. |
| `active` | `bool` | Whether the vital is shown. Default `true`. |

There is no health-bar style vital.

## Shared vitals and player vitals

There are two kinds of vitals:

- **Shared vitals** are shown to every connected player. Players who join later get them too.
- **Player vitals** are shown to one player only.

| Method | What it does |
| --- | --- |
| `AddSharedVital(info, expiry = 0, sendUpdate = true)` | Adds a shared vital. Returns a `SharedIdentifiableVital`. |
| `AddVital(player, info, expiry = 0, sendUpdate = true)` | Adds a vital for one player. Returns a `PlayerIdentifiableVital`. |
| `RemoveSharedVital(vital)` or `RemoveSharedVital(id)` | Removes one shared vital. |
| `RemoveVital(player, vital)` or `RemoveVital(player, id)` | Removes one player vital. |
| `ClearSharedVitals()` | Removes every shared vital. |
| `ClearVitals(player)` | Removes every vital of one player. |
| `TryGetSharedVital(id, out vital)` | Finds a shared vital by ID. |
| `TryGetVital(id, out vital)` / `TryGetVital(playerId, id, out vital)` | Finds a player vital by ID. |
| `GetSharedVitals()` / `GetPlayerVitals(player)` | Gets the stored vitals. |
| `SendVitals(player)` / `SendVitalsToEveryone()` | Resends vitals manually. |

`expiry` is in seconds. When it is above `0`, the vital removes itself after that time. Use `0` to keep it until you remove it.

When a vital is removed, its `CustomVitalInfo` goes back to Facepunch's pool. Don't keep using it after that.

::: warning
Vitals are not removed when your plugin unloads. Always remove or clear them in `Unload`. Player vitals are stored by Steam ID, so they also come back when that player reconnects.
:::

## Updating a vital

Change fields on `vital.info`, then call `SendUpdate()`. This works the same for shared and player vitals.

| Member | What it does |
| --- | --- |
| `info` | The `CustomVitalInfo` you can edit. |
| `id` | The vital's ID. |
| `SendUpdate()` | Sends your changes to the player, or to everyone for shared vitals. |
| `SetTimeLeft(seconds)` | Restarts the countdown. |
| `RestartExpiry()` | Restarts the `expiry` timer. |
| `RemoveSelf()` | Removes the vital. |

This example shows a player vital and changes it when the player runs a chat command:

<video controls autoplay loop src="/misc/sillygoosery.mp4"></video>

```csharp
using Carbon.Base;
using Carbon.Components;
using Carbon.Modules;
using UnityEngine;

namespace Carbon.Plugins;

[Info("RagdollVital", "you", "1.0.0")]
public class RagdollVital : CarbonPlugin
{
    private readonly ImageDatabaseModule _images = BaseModule.GetModule<ImageDatabaseModule>();

    [ChatCommand("ragdoll")]
    private void RagdollCommand(BasePlayer player, string command, string[] args)
    {
        var info = CustomVitalManager.RentVitalInfo(
            icon: _images.GetImageString("star"),
            iconColor: Color.white,
            backgroundColor: new Color(1f, 0f, 0f, 0.6f),
            leftText: "Ragdolling", leftTextColor: Color.white,
            rightText: "{timeleft:ss}s", rightTextColor: Color.white);

        // Removed automatically after 5 seconds
        var vital = CustomVitalManager.AddVital(player, info, expiry: 5);
        vital.SetTimeLeft(5);
        vital.SendUpdate();

        player.Ragdoll();
    }

    private void Unload()
    {
        // allPlayerList includes sleepers, whose vitals come back when they reconnect
        foreach (var player in BasePlayer.allPlayerList)
        {
            CustomVitalManager.ClearVitals(player);
        }
    }
}
```

## Countdown formatting

Put `{timeleft:FORMAT}` in `leftText` or `rightText` to show the remaining time. Set the time with `timeLeft` or `SetTimeLeft`. With nothing after the colon, it shows `hh:mm:ss`.

| Token | Meaning |
| --- | --- |
| `s` / `ss` | Seconds, plain / zero-padded |
| `m` / `mm` | Minutes, plain / zero-padded |
| `h` / `hh` | Hours, plain / zero-padded |
| `d` / `dd`, `ddd`, ... | Days, plain / padded to the token width |

Each part only shows its own unit: seconds stop at 59, minutes at 59 and hours at 23. Days can go into the thousands.

To show a literal character, put an escaped backslash (`\\` in a normal C# string) in front of it. For example, `\\:` shows a colon and `\\m` shows the letter "m". Spaces need it too (`\\ `).

Examples for 1 day, 3 hours, 5 minutes and 7 seconds:

| Format | Shows |
| --- | --- |
| `{timeleft:}` | `03:05:07` |
| `{timeleft:hh\\:mm\\:ss}` | `03:05:07` |
| `{timeleft:h\\:mm\\:ss}` | `3:05:07` |
| `{timeleft:mm\\:ss}` | `05:07` |
| `{timeleft:m\\:ss}` | `5:07` |
| `{timeleft:ss}` | `07` |
| `{timeleft:s}` | `7` |
| `{timeleft:m\\m\\ s\\s}` | `5m 7s` |
| `{timeleft:h\\h\\ m\\m\\ s\\s}` | `3h 5m 7s` |
| `{timeleft:d\\d\\ h\\h\\ m\\m\\ s\\s}` | `1d 3h 5m 7s` |

::: tip
- Always put an escaped separator between tokens. `ms` or `mms` can display oddly.
- Use one `{timeleft:...}` per text. Two of them in the same string (like `{timeleft:mm}:{timeleft:ss}`) breaks the format.

Formatting notes by [shaftAlex](https://github.com/shaftAlex).
:::

## Related

- [Image Database module](/devs/modules/image-db-module)
- [Source: CustomVitalManager.cs](https://github.com/CarbonCommunity/Carbon/blob/production/src/Carbon.Components/Carbon.Common/src/Carbon/Components/CustomVitalManager.cs)
