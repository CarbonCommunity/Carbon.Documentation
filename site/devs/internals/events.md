---
title: Lifecycle events
description: React when Carbon starts, a plugin loads or the server saves, from an extension, a package or a plugin.
---

# Lifecycle events

Carbon tells you what it is doing through `Services.Events`: hooks are installed, a plugin has loaded, the server is saving. Extensions and packages, which have no hooks, use these to run at the right moment.

::: code-group

```cs [Extension]
using System;
using Carbon;
using Carbon.Events;
using Carbon.Managers;
using Carbon.Plugins;

namespace MyExtension;

public class Extension : ICarbonExtension
{
	public void Awake(EventArgs args) { }

	public void OnLoaded(EventArgs args)
	{
		Services.Events.Subscribe(CarbonEvent.PluginLoaded, OnPluginLoaded);
	}

	public void OnUnloaded(EventArgs args)
	{
		Services.Events.Unsubscribe(CarbonEvent.PluginLoaded, OnPluginLoaded);
	}

	private void OnPluginLoaded(EventArgs args)
	{
		if (args is CarbonEventArgs { Payload: Plugin plugin })
		{
			Logger.Log($"{plugin.Name} {plugin.Version} is up");
		}
	}
}
```

```cs [Plugin]
using System;
using Carbon.Events;
using Carbon.Managers;

namespace Carbon.Plugins;

[Info("LoadLogger", "You", "1.0.0")]
public class LoadLogger : VanillaPlugin
{
	private void Init()
	{
		Services.Events.Subscribe(CarbonEvent.PluginLoaded, OnPluginEvent);
	}

	private void Unload()
	{
		Services.Events.Unsubscribe(CarbonEvent.PluginLoaded, OnPluginEvent);
	}

	private void OnPluginEvent(EventArgs args)
	{
		if (args is CarbonEventArgs { Payload: Plugin plugin })
		{
			Puts($"{plugin.Name} {plugin.Version} is up");
		}
	}
}
```

:::

In a plugin, a [hook](/devs/hooks) such as `OnPluginLoaded` or `OnServerInitialized` is usually the better choice. Carbon unsubscribes hooks for you. It doesn't do that for events, so a plugin that forgets to unsubscribe is called again and again after every reload.

## Subscribe early enough

An event that already happened doesn't fire again for you.

| Your code | Can catch everything from |
| --- | --- |
| [Package](/devs/internals/extension-points#write-a-package) | `CarbonStartup` on |
| [Extension](/devs/extensions) | After `CarbonStartupComplete` |
| Plugin | When it loads. All the startup events are over |

## Rules for handlers

- **Read the payload in the handler.** The `CarbonEventArgs` object is reused as soon as the handlers are done. Copy what you need out of it if you want it later.
- **Don't throw.** An exception stops the event there, and whoever subscribed after you never hears of it.
- **Keep the method, not a lambda**, if you want to unsubscribe. `Unsubscribe` needs the same delegate.

## All events

The payload is in `CarbonEventArgs.Payload`. Where none is listed there isn't one, and `args` isn't a `CarbonEventArgs`.

<EventTable />

The list is in [CarbonEvent.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.SDK/src/Events/CarbonEvent.cs#L6). Some names in it are planned or left over and never fire. Subscribing to those is allowed and does nothing.
