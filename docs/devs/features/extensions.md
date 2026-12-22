---
title: Extensions
description: Extensions are compiled DLLs that Carbon loads at startup, so you can share code and tools between plugins.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { DownloadIcon, StarIcon } from 'lucide-vue-next'
</script>

# <StarIcon class="carbon-icon" /> Extensions

An extension is a compiled DLL that Carbon loads when the server starts. Use one when you want a shared library that several plugins can use, or code that has to run outside a plugin.

## Quick start

1. Download the template below and open the solution.
2. Build it with the `Carbon` configuration.
3. Copy the built DLL into the `carbon/extensions` folder of your server.
4. Restart the server.

The smallest working extension is one class that implements `ICarbonExtension`:

```csharp
using System;
using API.Assembly;
using API.Events;
using Carbon;

namespace MyExtension;

public class Entrypoint : ICarbonExtension
{
    public void Awake(EventArgs args)
    {
        // Runs first, right after the DLL is loaded.
    }

    public void OnLoaded(EventArgs args)
    {
        // Runs right after Awake. Subscribe to Carbon events here.
        Community.Runtime.Events.Subscribe(CarbonEvent.OnServerInitialized, OnServerInitialized);
    }

    public void OnUnloaded(EventArgs args)
    {
        Community.Runtime.Events.Unsubscribe(CarbonEvent.OnServerInitialized, OnServerInitialized);
    }

    private void OnServerInitialized(EventArgs args)
    {
        try
        {
            Logger.Log("MyExtension is ready.");
        }
        catch (Exception ex)
        {
            Logger.Error("MyExtension failed to start.", ex);
        }
    }
}
```

::: info Carbon 3.0
In 3.0, `ICarbonExtension` moves to the `Carbon` namespace and `CarbonEvent` moves to `Carbon.Events`. Precompiled extensions must be rebuilt against 3.0. [Learn more](/devs/project/carbon-3-migration)
:::

## Template

The template project is set up to build your extension for Carbon, Oxide, or both. It has three build configurations:

| Configuration | Defines | Use it for |
| --- | --- | --- |
| `Carbon` | `RUST`, `CARBON` | A Carbon-only build. |
| `Oxide` | `RUST` | An Oxide-only build. |
| `Host` | `RUST`, `CARBON` | References both Carbon and Oxide packages. |

Wrap Carbon-only code in `#if CARBON` so the same project still builds for Oxide.

<CarbonButton
href="/Carbon.ExtensionTemplate.zip"
text="Download Template"
:icon="DownloadIcon"
external
/>

## The extension interface

Carbon looks for the classes in your DLL that implement `ICarbonExtension` and creates each one with its public parameterless constructor. It then calls these methods:

| Method | When it runs |
| --- | --- |
| `Awake(EventArgs args)` | Right after the DLL is loaded. |
| `OnLoaded(EventArgs args)` | Right after `Awake`. |
| `OnUnloaded(EventArgs args)` | When the extension is unloaded. Carbon doesn't unload extensions while the server runs, so don't rely on it for shutdown cleanup. Subscribe to `CarbonEvent.CarbonShutdown` instead. |

Use one `ICarbonExtension` class per DLL. If there are several, only the last one Carbon finds gets `Awake` and `OnLoaded`.

If Carbon can't find a class that implements `ICarbonExtension`, it logs `Failed loading extension` and skips the file.

## Reacting to server events

Extensions don't receive plugin hooks. Instead, subscribe to Carbon's event bus with `Community.Runtime.Events.Subscribe`. Useful events include:

| Event | Fires when |
| --- | --- |
| `CarbonEvent.OnServerInitialized` | The server has finished starting. |
| `CarbonEvent.OnServerSave` | The server saves. |
| `CarbonEvent.AllPluginsLoaded` | All plugins have been loaded. |
| `CarbonEvent.CarbonShutdown` | Carbon starts shutting down. |

Always unsubscribe in `OnUnloaded` with the same callback.

## Using an extension from plugins

Every loaded extension is added as a reference when Carbon compiles plugins. Your plugins can use the extension's public types directly, with no extra setup.

## Where extensions live

| Item | Value |
| --- | --- |
| Folder | `carbon/extensions` |
| Change the folder | Start the server with `-carbon.extdir <path>` |
| File type | `.dll`, top level of the folder only (no subfolders) |
| When they load | On server start. Restart the server to load a new or changed DLL. |
| List loaded extensions | Run `c.extensions` in the server console. |

Carbon also tries to convert Oxide extensions placed in this folder, so many Oxide extensions load without changes.

## Related

- [Creating your project](/devs/creating-your-project)
- [Switches](/references/switches/)
- [Commands reference](/references/commands/)
