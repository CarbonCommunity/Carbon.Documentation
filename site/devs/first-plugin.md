---
title: Write your first plugin
description: Start from an empty file and end with a plugin that has a command, reacts to the game and asks for a permission.
---

# Write your first plugin

You start with an empty file and save it after every step. At the end you have a plugin with a chat command, a reaction to players joining, and a permission.

You need [a server on your computer](/devs/setup). Keep its console next to your editor.

<Steps>

### Create the file

Make a file called `Greeter.cs` in `carbon/plugins`:

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("Greeter", "You", "1.0.0")]
public class Greeter : CarbonPlugin
{
}
```

</For>
<For edition="vanilla">

```cs
namespace Carbon.Plugins;

[Info("Greeter", "You", "1.0.0")]
public class Greeter : VanillaPlugin
{
}
```

</For>

Save it. The console prints:

```console
Loaded plugin Greeter v1.0.0 by You [204ms]
```

That is a working plugin. It has the four things Carbon looks for:

- the namespace `Carbon.Plugins`
- `[Info]` with a title, an author and a version
- a class with **the same name as the file**
- <For edition="carbon minimal" style="display: inline">the base class <code>CarbonPlugin</code></For><For edition="vanilla" style="display: inline">the base class <code>VanillaPlugin</code></For>, which gives you everything you use below

### Say something when it starts

Add a method to the class:

```cs
private void OnServerInitialized(bool initial)
{
	Puts("Ready to greet");
}
```

Save:

```console
Unloaded plugin Greeter v1.0.0 by You
Loaded plugin Greeter v1.0.0 by You [187ms]
[Greeter] Ready to greet
```

You never call `OnServerInitialized` yourself. It is a **hook**: a method Carbon calls because of its name, here when the server is ready. `Puts` writes to the console with your plugin's title in front.

The old version was unloaded and the new one took its place. That happens on every save.

### Break it once

Delete the semicolon after `Puts("Ready to greet")` and save:

```console
Failed compiling 'Greeter.cs':
  1. ; expected [CS1002]
     (Greeter 25 line 8)
```

`line 8` is the line, `25` the column, and `CS1002` is a code you can search for. Carbon unloads the old version before it compiles the new one, so the plugin is off until the file compiles again. Put the semicolon back and save.

::: details Two more messages you will meet

```console
Plugin 'Greeter' does not match with its file-name 'greter'.
```

The class and the file have different names. Rename one of them.

```console
Failed loading 'Greeter'. The plugin doesn't have the Info attribute.
```

`[Info(...)]` is missing above the class.

:::

### Add a chat command

```cs
[ChatCommand("hello")]
private void HelloCommand(BasePlayer player, string command, string[] args)
{
	if (args.Length == 0)
	{
		player.ChatMessage($"Hello, {player.displayName}!");
		return;
	}

	player.ChatMessage($"Hello, {string.Join(" ", args)}!");
}
```

Save, then type `/hello` in the game's chat, and `/hello wolf` after that. `player` is whoever typed it and `args` holds the words after the command.

The method is `private`, and it has to stay that way. Carbon skips public command methods and doesn't tell you.

### React to a player joining

<For edition="carbon minimal">

`OnPlayerConnected` is another hook. This one hands you the player:

```cs
private void OnPlayerConnected(BasePlayer player)
{
	Puts($"{player.displayName} joined");
	player.ChatMessage("Welcome! Type /hello to say hi.");
}
```

Leave the server and join again:

```console
[Greeter] You joined
```

Both the name and the parameter types have to match. The [hook list](/references/hooks/?hook=OnPlayerConnected) shows them for every hook, ready to copy.

</For>
<For edition="vanilla">

Carbon Vanilla has no hook for joining, because that one comes with the Oxide package. You attach to the game's own method instead. Add `using HarmonyLib;` as the first line of the file, and this to the class:

```cs
using HarmonyLib;

[AutoPatch]
[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
public class JoinPatch
{
	private static void Postfix(BasePlayer __instance)
	{
		Logger.Log($"{__instance.displayName} joined");
		__instance.ChatMessage("Welcome! Type /hello to say hi.");
	}
}
```

`Postfix` runs after the game's `PlayerInit`, and `__instance` is the player it ran on. [Harmony patches](/devs/harmony) explains the rest.

</For>

### Ask for a permission

Right now every player can use `/hello`. Change the line above the method:

<For edition="carbon minimal">

```cs
[ChatCommand("hello")] // [!code --]
[ChatCommand("hello"), Permission("greeter.use")] // [!code ++]
```

Save and try it. You are refused, although you own the server, because owners don't get permissions on their own:

```console
You aren't allowed to run this command.
```

Give it to the group every admin is in, from the server console:

```console
c.grant group admin greeter.use
```

```console
Granted group 'admin' permission 'greeter.use'
```

Now `/hello` works for you and for nobody else. `c.grant group default greeter.use` gives it to all players.

</For>
<For edition="vanilla">

```cs
[ChatCommand("hello")] // [!code --]
[ChatCommand("hello"), Access("greeter.use")] // [!code ++]
```

`[Access]` lets server owners through and tells everyone else:

```console
You aren't allowed to run this command.
```

On Carbon + Oxide the same line asks for the permission `greeter.use`, so your plugin works there too.

</For>

</Steps>

## The whole file

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("Greeter", "You", "1.0.0")]
[Description("Greets players")]
public class Greeter : CarbonPlugin
{
	private void OnServerInitialized(bool initial)
	{
		Puts("Ready to greet");
	}

	private void OnPlayerConnected(BasePlayer player)
	{
		Puts($"{player.displayName} joined");
		player.ChatMessage("Welcome! Type /hello to say hi.");
	}

	[ChatCommand("hello"), Permission("greeter.use")]
	private void HelloCommand(BasePlayer player, string command, string[] args)
	{
		if (args.Length == 0)
		{
			player.ChatMessage($"Hello, {player.displayName}!");
			return;
		}

		player.ChatMessage($"Hello, {string.Join(" ", args)}!");
	}
}
```

</For>
<For edition="vanilla">

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("Greeter", "You", "1.0.0")]
[Description("Greets players")]
public class Greeter : VanillaPlugin
{
	private void OnServerInitialized(bool initial)
	{
		Puts("Ready to greet");
	}

	[ChatCommand("hello"), Access("greeter.use")]
	private void HelloCommand(BasePlayer player, string command, string[] args)
	{
		if (args.Length == 0)
		{
			player.ChatMessage($"Hello, {player.displayName}!");
			return;
		}

		player.ChatMessage($"Hello, {string.Join(" ", args)}!");
	}

	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
	public class JoinPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			Logger.Log($"{__instance.displayName} joined");
			__instance.ChatMessage("Welcome! Type /hello to say hi.");
		}
	}
}
```

</For>

Change something and save again. The [recipes](/devs/recipes) have small plugins to take apart, and [How a plugin works](/devs/plugin-anatomy) says what is safe to do when.

::: tip Start the next one from the console
`c.createplugin "MyPlugin" "You" "What it does"` writes the first file for you.
:::
