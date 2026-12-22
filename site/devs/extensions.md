---
title: Extensions
description: Compile shared code into a DLL that loads before your plugins and can be used by all of them.
---

# Extensions

An extension is a DLL that Carbon loads when the server starts. Use one for code that several plugins share, or to ship something without its source.

## Build one

<Steps>

### Create the project

You need the [.NET SDK](https://dotnet.microsoft.com/download) and a server with Carbon on your machine. Save this as `Greetings.csproj` in a new folder and change the path to your server:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <Import Project="C:/server/Carbon.targets" />

  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
  </PropertyGroup>
</Project>
```

`Carbon.targets` comes with Carbon and references Rust, Unity and Carbon for you.

### Write the code

Every extension needs one class with `ICarbonExtension`. Carbon creates it and calls `Awake`, then `OnLoaded`.

```cs
using System;
using Carbon;
using Carbon.Events;

namespace Greetings;

public class Entry : ICarbonExtension
{
	public void Awake(EventArgs args)
	{
	}

	public void OnLoaded(EventArgs args)
	{
		Community.Runtime.Events.Subscribe(CarbonEvent.OnServerInitialized, _ =>
		{
			Logger.Log("Greetings is ready");
		});
	}

	public void OnUnloaded(EventArgs args)
	{
	}
}

public static class Greeter
{
	public static string For(string name)
	{
		return $"Welcome back, {name}.";
	}
}
```

### Build it and copy the DLL

```bash
dotnet build -c Release
```

Put `Greetings.dll` from `bin/Release/net48` into `carbon/extensions` and restart the server. `c.extensions` shows it in the list.

### Use it in a plugin

```cs
using Greetings;

namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : VanillaPlugin
{
	[ChatCommand("hello")]
	private void SayHello(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage(Greeter.For(player.displayName));
	}
}
```

There is nothing to add to the plugin. Carbon references every loaded extension on its own.

</Steps>

A changed DLL loads at the next restart. While you're still changing the code a lot, keep it in a plugin.

## React to the server

An extension has no hooks like a plugin does. It listens to Carbon's events, as in `OnLoaded` above. These are the ones you'll want most:

| Event | When |
| --- | --- |
| `CarbonEvent.CarbonStartupComplete` | Carbon has started, plugins haven't |
| `CarbonEvent.OnServerInitialized` | Players can join |
| `CarbonEvent.AllPluginsLoaded` | A round of plugins has compiled |
| `CarbonEvent.PluginLoaded` | One plugin loaded. It is in `((CarbonEventArgs)args).Payload` |
| `CarbonEvent.PluginLoadFailed` | A plugin didn't compile or didn't start. The payload is its `CompilationResult` |
| `CarbonEvent.OnServerSave` | The world is saved. Not on Carbon Vanilla |

The [full list](/devs/internals/events) says when each one fires. To change how Rust itself behaves, patch it with [Harmony](/devs/harmony).

## When it doesn't load

```console
Failed loading extension 'Greetings.dll': it has no ICarbonExtension entry point
```

The class is missing, or it isn't `public`.

```console
Failed loading extension 'Greetings.dll': its assembly couldn't be loaded
```

The DLL was built for something else, or a library it needs isn't there. Build it with `net48`. Extensions made for Carbon 2 have to be built again, because `ICarbonExtension` moved to `Carbon` and `CarbonEvent` to `Carbon.Events`.

## Extension, module or plugin?

| | Plugin | Extension | [Module](/devs/writing-modules) |
| --- | --- | --- | --- |
| File | `.cs` | `.dll` | `.dll` |
| Changes load | when you save | at a restart | at a restart |
| Hooks and commands | yes | no | yes |
| Turned on and off by the owner | yes | no | yes |
| Other plugins can use its classes | with `// Requires` | yes | yes |
