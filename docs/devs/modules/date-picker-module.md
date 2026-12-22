---
title: Date Picker Module
description: Open Carbon's built-in calendar for a player and get the chosen date back in your plugin.
---

# Date Picker Module

The Date Picker module shows a player a calendar where they choose a year, month and day. When they confirm, your callback gets a `DateTime`. Use it for things like scheduling events or setting expiry dates from in-game.

![Date Picker](/misc/datepicker_a.webp){width=1640px height=502px}

## Quick start

```csharp
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("DateDemo", "you", "1.0.0")]
public class DateDemo : CarbonPlugin
{
    [ChatCommand("date")]
    private void DateCommand(BasePlayer player, string command, string[] args)
    {
        var picker = BaseModule.GetModule<DatePickerModule>();

        picker.Open(player, date =>
        {
            player.ChatMessage($"You picked {date:yyyy-MM-dd}");
        });
    }
}
```

## Module facts

| | |
|---|---|
| Class | `DatePickerModule` (namespace `Carbon.Modules`) |
| Module name | `DatePicker` |
| Always enabled | Yes. Owners can't turn it off. |
| Config | None |
| Source | [DatePickerModule.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modules/DatePickerModule/DatePickerModule.cs) |

## API

### Open

```csharp
public void Open(BasePlayer player, Action<DateTime> onDatePicked)
```

Opens the calendar for `player`. The callback runs when the player clicks confirm, then the calendar closes.

- The `DateTime` has only a date. The time is midnight (`00:00:00`) and the kind is unspecified.
- A year typed into the year box is limited to 1977–2100. The year arrow buttons are not limited.
- If the player closes the calendar without confirming, the callback is not called.

### Close

```csharp
public void Close(BasePlayer player)
```

Closes the calendar for `player`.

::: warning
The selected year, month and day are stored once for the whole server, not per player. If two players use the date picker at the same time, they change each other's selection. Open it for one admin at a time.
:::

## Full example

This plugin lets an admin pick a date for the next event and announces it.

```csharp
using System;
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("EventDate", "you", "1.0.0")]
[Description("Pick the next event date from a calendar.")]
public class EventDate : CarbonPlugin
{
    private DateTime? _nextEvent;

    [ChatCommand("setevent")]
    private void SetEventCommand(BasePlayer player, string command, string[] args)
    {
        if (!player.IsAdmin)
        {
            player.ChatMessage("Admins only.");
            return;
        }

        BaseModule.GetModule<DatePickerModule>().Open(player, date =>
        {
            if (date < DateTime.UtcNow.Date)
            {
                player.ChatMessage("Pick a date in the future.");
                return;
            }

            _nextEvent = date;
            server.Broadcast($"Next event: {date:dddd, MMMM d}");
        });
    }

    [ChatCommand("event")]
    private void EventCommand(BasePlayer player, string command, string[] args)
    {
        player.ChatMessage(_nextEvent.HasValue
            ? $"Next event: {_nextEvent.Value:dddd, MMMM d}"
            : "No event planned.");
    }
}
```

## Related

- [Integrating modules](/devs/modules/integrating-modules)
- [Modal module](/devs/modules/modal-module)
- [Date Picker for server owners](/owners/modules/date-picker-module)
