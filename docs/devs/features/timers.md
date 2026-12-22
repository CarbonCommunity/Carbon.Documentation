---
title: Timers
description: Run code after a delay, on a repeat, or on the next frame.
---

# Timers

Timers run your code later: once after a delay, on a repeat, or on the next frame. Use them for cooldowns, periodic checks, and anything that shouldn't run right now.

The `timer` API comes from Oxide, so it works the same in Oxide and Carbon plugins.

## Quick start

```csharp
namespace Carbon.Plugins;

[Info("TimerDemo", "You", "1.0.0")]
public class TimerDemo : CarbonPlugin
{
    private Timer _broadcast;

    private void OnServerInitialized()
    {
        // Once, after 5 seconds
        timer.Once(5f, () => Puts("Five seconds passed."));

        // Every 10 minutes, until stopped
        _broadcast = timer.Every(600f, () => PrintToChat("Join our Discord!"));
    }

    private void Unload()
    {
        // Optional: Carbon destroys all of a plugin's timers when it unloads
        _broadcast?.Destroy();
    }
}
```

All times are in seconds.

## Timer methods

| Method | What it does |
| --- | --- |
| `timer.Once(seconds, callback)` | Runs the callback once after the delay. |
| `timer.In(seconds, callback)` | Same as `Once`. |
| `timer.Every(seconds, callback)` | Runs the callback every interval until you destroy the timer. |
| `timer.Repeat(seconds, times, callback)` | Runs the callback every interval, `times` times. `0` means forever. |
| `timer.Destroy(ref timer)` | Destroys a timer and sets your variable to `null`. |

Each method returns a `Timer` you can keep to control it later.

```csharp
timer.Repeat(10f, 5, () =>
{
    Puts("This runs 5 times, 10 seconds apart.");
});
```

## Stopping a timer

Call `Destroy()` on the timer you got back.

```csharp
var ticks = 0;
Timer countdown = null;

countdown = timer.Every(1f, () =>
{
    ticks++;

    if (ticks >= 10)
    {
        Puts("Stopped after 10 ticks.");
        countdown.Destroy();
    }
});
```

You don't need to destroy timers in `Unload`. Carbon clears every timer the plugin owns when it unloads.

::: warning
If the callback throws an exception, Carbon logs the error and destroys the timer. A repeating timer stops for good.
:::

## Timer properties

| Member | What it gives you |
| --- | --- |
| `Destroyed` | `true` once the timer was destroyed or finished. |
| `Delay` | The interval in seconds. |
| `Repetitions` | How many times it runs in total. `0` or less means forever (`Every` uses `-1`). |
| `TimesTriggered` | How many times it has run. |
| `Callback` | The action it runs. |
| `Owner` | The plugin that owns it. |
| `Reset(delay, repetitions)` | Restarts the timer. Both are optional: `delay` defaults to `-1` (keep the current delay) and `repetitions` defaults to `1`. |

```csharp
// Push a one-shot cooldown back to its full length
cooldown.Reset();

// Restart a repeating timer: pass the repetitions again, or it becomes a one-shot
ticker.Reset(-1, 0);
```

## Next frame

`NextFrame` runs code once, right after the current frame. Use it when something needs a moment to settle, for example an entity that was just spawned.

```csharp
Puts("Frame 1");

NextFrame(() =>
{
    Puts("Frame 2");
});

Puts("Frame 3");

// Output:
// Frame 1
// Frame 3
// Frame 2
```

`NextTick` does exactly the same thing. Both exist for Oxide compatibility.

::: tip
`NextFrame` is thread-safe. From a worker thread, use it to get back onto the main thread before you touch game objects.
:::

## Background work

For slow work that doesn't touch game objects (file I/O, heavy math), use `QueueWorkerThread`. It runs the callback on a thread pool thread.

```csharp
QueueWorkerThread(_ =>
{
    var result = ExpensiveCalculation();

    // Back to the main thread to use the result
    NextFrame(() => Puts($"Result: {result}"));
});
```

::: warning
Never call Unity or Rust game APIs from a worker thread. Hand the result back with `NextFrame` first.
:::

## Carbon 3.0 and Vanilla plugins

::: info Carbon 3.0
In 3.0, `timer` lives in the Oxide package. `CarbonPlugin` and `RustPlugin` still have it, so nothing changes for them. Plugins based on `VanillaPlugin` don't have `timer`; they use `Community.Runtime.Scheduler` instead. [Learn more](/devs/project/carbon-3-migration)
:::

The scheduler has `NextFrame`, `In` and `Every`. It doesn't track plugins, so destroy your handles when the plugin unloads.

```csharp
using Carbon.Components;

private Scheduler.Delay _tick;

private void OnServerInitialized()
{
    _tick = Community.Runtime.Scheduler.Every(60f, () => Puts("Tick"));
}

private void Unload()
{
    _tick?.Destroy();
}
```

| Oxide timer | 3.0 scheduler |
| --- | --- |
| `timer.Once` / `timer.In` | `Community.Runtime.Scheduler.In` |
| `timer.Every` | `Community.Runtime.Scheduler.Every` |
| `NextFrame` / `NextTick` | Unchanged. Available on every plugin. |

## Related

- [Async shutdown](/devs/features/async-shutdown)
- [Web requests](/devs/features/web-requests)
- [Plugin basics](/devs/plugin-basics)
