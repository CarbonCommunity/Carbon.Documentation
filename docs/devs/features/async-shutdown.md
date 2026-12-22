---
title: Async Shutdown
description: Let your plugin finish async work, like saving or a last web request, before the server quits.
---

# Async Shutdown

Async shutdown lets a plugin make the server wait while it finishes work that takes more than one frame, such as uploading data or sending a final web request.
The wait does not freeze the server thread, so the server stays responsive while your code runs.

## Quick start

Override `OnAsyncServerShutdown` in your plugin and `await` whatever you need:

```csharp
using System.Threading.Tasks;
using Carbon.Extensions;

namespace Carbon.Plugins;

[Info("SafeShutdown", "You", "1.0.0")]
public class SafeShutdown : CarbonPlugin
{
    public override async ValueTask OnAsyncServerShutdown()
    {
        Puts("Saving before shutdown...");

        // Wait 3 seconds (stand-in for real work)
        await AsyncEx.WaitForSeconds(3f);

        // Wait for a web request to finish
        await webrequest.EnqueueAsync("https://example.com/api/shutdown", null, (code, body) =>
        {
            Puts($"Shutdown report sent ({code})");
        }, this, timeout: 10f);
    }
}
```

## How it works

1. Someone runs `quit` on the server.
2. Carbon stops the normal quit and calls `OnAsyncServerShutdown` on every enabled module, then on every loaded plugin.
3. Each one is awaited **one after another**, in that order.
4. When all of them are done, Carbon runs `quit` again and the server shuts down normally.

If your method throws, Carbon logs the error and moves on to the next plugin.

`OnAsyncServerShutdown` is defined on `BaseHookable`, so it works in any Carbon plugin and in modules. The default does nothing.

::: warning No time limit
Carbon waits until your task finishes. If it never finishes (for example, a request with no timeout that hangs), the server never shuts down. Always use timeouts.
:::

## Useful helpers

| Helper | What it does |
|--------|--------------|
| `AsyncEx.WaitForSeconds(float seconds)` | Waits for the given time. |
| `AsyncEx.NextTick()` / `AsyncEx.NextFrame()` | Waits until the next server frame. |
| `webrequest.EnqueueAsync(url, body, callback, owner, ...)` | Sends a web request and waits for the callback. See [Web Requests](/devs/features/web-requests). |

`AsyncEx` is in the `Carbon.Extensions` namespace.

## Related

- [Web Requests](/devs/features/web-requests)
- [Timers](/devs/features/timers)
- [Plugin basics](/devs/plugin-basics)
