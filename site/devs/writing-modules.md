---
title: Write a module
description: Build a DLL with hooks, commands, config and data that server owners turn on and off.
---

# Write a module

A module is like a plugin that ships as a DLL and has a switch. Carbon keeps its config and data for you. Vanish and Whitelist are modules.

Write one when you want to share something without the source, or run it before plugins load. Otherwise [write a plugin](/devs/first-plugin): it reloads when you save, and a module needs a restart.

## A module that greets players

<Steps>

### Create the project

Save this as `MyModules.csproj` in a new folder and change the path to your server:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <Import Project="C:/server/Carbon.targets" />

  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
  </PropertyGroup>
</Project>
```

### Write it

The DLL needs one `IModulePackage`, which tells Carbon to look inside. Each module is a class that inherits `CarbonModule` with its config and its data.

<For edition="carbon minimal">

```cs
using System;
using System.Collections.Generic;
using Carbon;
using Carbon.Base;

namespace MyModules;

public class Package : IModulePackage
{
	public void Awake(EventArgs args) { }
	public void OnLoaded(EventArgs args) { }
	public void OnUnloaded(EventArgs args) { }
}

public class GreeterConfig
{
	public bool CountVisits = true;
}

public class GreeterData
{
	public Dictionary<ulong, int> Visits = new();
}

public class GreeterModule : CarbonModule<GreeterConfig, GreeterData>
{
	public override string Name => "Greeter";
	public override VersionNumber Version => new(1, 0, 0);
	public override Type Type => typeof(GreeterModule);
	public override bool EnabledByDefault => true;

	private void OnPlayerConnected(BasePlayer player)
	{
		if (!ConfigInstance.CountVisits)
		{
			player.ChatMessage($"Welcome, {player.displayName}.");
			return;
		}

		DataInstance.Visits.TryGetValue(player.userID, out var visits);
		DataInstance.Visits[player.userID] = ++visits;
		player.ChatMessage($"Welcome, {player.displayName}. This is visit {visits}.");
	}

	[ConsoleCommand("greeter.reset", "Forgets how often everyone has visited.")]
	[AuthLevel(2)]
	private void Reset(ConsoleSystem.Arg arg)
	{
		DataInstance.Visits.Clear();
		Save();
		arg.ReplyWith("Visits cleared");
	}

	public override void OnServerSaved()
	{
		base.OnServerSaved();
		Save();
	}
}
```

</For>
<For edition="vanilla">

```cs
using System;
using System.Collections.Generic;
using Carbon;
using Carbon.Base;

namespace MyModules;

public class Package : IModulePackage
{
	public void Awake(EventArgs args) { }
	public void OnLoaded(EventArgs args) { }
	public void OnUnloaded(EventArgs args) { }
}

public class GreeterConfig
{
	public bool CountVisits = true;
}

public class GreeterData
{
	public Dictionary<ulong, int> Visits = new();
}

public class GreeterModule : CarbonModule<GreeterConfig, GreeterData>
{
	public override string Name => "Greeter";
	public override VersionNumber Version => new(1, 0, 0);
	public override Type Type => typeof(GreeterModule);
	public override bool EnabledByDefault => true;

	[ChatCommand("hello")]
	private void Hello(BasePlayer player, string command, string[] args)
	{
		if (!ConfigInstance.CountVisits)
		{
			player.ChatMessage($"Welcome, {player.displayName}.");
			return;
		}

		DataInstance.Visits.TryGetValue(player.userID, out var visits);
		DataInstance.Visits[player.userID] = ++visits;
		Save();
		player.ChatMessage($"Welcome, {player.displayName}. This is visit {visits}.");
	}

	[ConsoleCommand("greeter.reset", "Forgets how often everyone has visited.")]
	[AuthLevel(2)]
	private void Reset(ConsoleSystem.Arg arg)
	{
		DataInstance.Visits.Clear();
		Save();
		arg.ReplyWith("Visits cleared");
	}
}
```

</For>

Hooks and commands work the same as in a plugin.

<For edition="vanilla">

That includes which hooks exist. `OnPlayerConnected` and `OnServerSaved` need the Oxide package and are never called on Carbon Vanilla, so this module greets whoever types `/hello` and saves right away. To greet players as they join, [patch the game's method](/devs/harmony).

</For>

### Install it

```bash
dotnet build -c Release
```

Copy `bin/Release/net48/MyModules.dll` to `carbon/managed/modules` and restart the server. `c.modules` lists it. Do the same for every new version.

</Steps>

## What you get for it

```txt
carbon/modules/Greeter/
  config.json     on or off, and your GreeterConfig
  data.json       your GreeterData
```

```json
{
  "Enabled": true,
  "Config": {
    "CountVisits": true
  }
}
```

Carbon adds a `Version` to the config file. It is how it notices that your config class changed, and then writes the new settings into the file.

| In your code | Is |
| --- | --- |
| `ConfigInstance`, `DataInstance` | What is in those files |
| `Save()`, `Load()` | Writes or reads both. Carbon doesn't write your data by itself |
| `Puts`, `PutsWarn`, `PutsError` | Console output with the module's name in front |
| `EmptyModuleConfig`, `EmptyModuleData` | Use these when you don't need one |

| The owner types | Does |
| --- | --- |
| `c.setmodule greeter false` | Turns it off |
| `c.moduleinfo greeter` | Shows its hooks and how long they take |
| `c.reloadmodule greeter` | Reads its files again |

## The order things happen in

Override these to step in. Each one runs for all modules before the next begins, and plugins load after them.

| Override | When | Runs for |
| --- | --- | --- |
| `Init()` | The module was created, config isn't there yet | all |
| `Load()` | Config and data are read | all |
| `OnEnabled(bool initialized)` | It is on. Hooks and commands start in the base method, so call it | modules that are on |
| `OnServerInit(bool initial)` | Players can join | modules that are on |
| `OnServerSaved()` | The world was saved. Not on Carbon Vanilla | modules that are on |
| `OnDisabled(bool initialized)` | Someone turned it off | |
| `OnAsyncServerShutdown()` | The server is [about to close](/devs/shutdown) | modules that are on |

## Texts in several languages

<!-- example: abstract class GreeterModule : CarbonModule<EmptyModuleConfig, EmptyModuleData> -->
```cs
public override Dictionary<string, Dictionary<string, string>> GetDefaultPhrases()
{
	return new()
	{
		["en"] = new() { ["welcome"] = "Welcome, {0}." },
		["de"] = new() { ["welcome"] = "Willkommen, {0}." }
	};
}

private void Greet(BasePlayer player)
{
	var phrase = GetPhrase("welcome", player.UserIDString);
	player.ChatMessage(string.Format(phrase, player.displayName));
}
```

## Limit something to a permission

Register the name in `OnEnabled` and ask before you act. With Oxide's permissions installed the owner grants it like any other, and on Carbon Vanilla it goes to server owners.

<!-- example: using Carbon.Components; abstract class GreeterModule : CarbonModule<EmptyModuleConfig, EmptyModuleData> -->
```cs
private const string QuietAccess = "greeter.quiet";

public override void OnEnabled(bool initialized)
{
	base.OnEnabled(initialized);
	AccessControl.Current.Register(QuietAccess, this);
}

private bool IsQuiet(BasePlayer player)
{
	return AccessControl.Current.Allows(player.UserIDString, QuietAccess, adminByDefault: false);
}
```

`AccessControl` is in `Carbon.Components`.

## When it doesn't load

```console
Failed loading module 'MyModules.dll'
```

Check that the class with `IModulePackage` is there and public, and that the project targets `net48`. If the DLL loads but `c.modules` doesn't list yours, you probably left out `Type`: Carbon uses it to find your hooks and commands.
