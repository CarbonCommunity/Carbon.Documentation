---
title: Compiler and references
description: What C# you can use in a plugin, how to use another DLL or plugin, and how to compile code for some servers only.
---

# Compiler and references

Carbon compiles your plugin on the server with the newest C# its compiler knows. Preview features and `unsafe` are on, so you don't need a build step or a project setting.

## Use a DLL or another plugin

Rust, Unity, Newtonsoft.Json, Harmony, MySQL, protobuf, Carbon's modules and every loaded [extension](/devs/extensions) are referenced already. Write the `using` and go.

For anything else, add a comment at the top of the file:

```cs
// Reference: MyLibrary
// Requires: Economy

using Carbon.Components;
```

| Line | Does |
| --- | --- |
| `// Reference: MyLibrary` | Adds `MyLibrary.dll`. Carbon looks in `carbon/extensions`, then `carbon/managed/lib`, then Rust's own `Managed` folder |
| `// Requires: Economy` | Waits for the plugin `Economy` and lets you use its classes directly |

Each goes on its own line, starting at the very beginning of it. If a plugin or DLL is missing, the console says so:

```console
 Couldn't find reference 'MyLibrary' for 'Shop'
 Couldn't find required plugin 'Economy' for 'Shop', retrying..
```

With `// Requires`, your plugin doesn't load at all without the other one. To work with a plugin that may or may not be there, use a [plugin reference](/devs/plugin-calls).

## Use Rust's private members

They are public to your plugin. `player.lastTickTime` compiles even though Rust marks it private. If your editor disagrees, turn on [developer mode](/devs/setup) so it sees the same assemblies as the server.

## Compile code for some servers only

Carbon sets symbols that describe the server. Code in an `#if` that doesn't match is never compiled, so it can use classes that server doesn't have.

<SymbolTable />

```cs
namespace Carbon.Plugins;

[Info("Reminder", "You", "1.0.0")]
#if OXIDE_PUBLICIZED
public class Reminder : CarbonPlugin
#else
public class Reminder : VanillaPlugin
#endif
{
	private void OnServerInitialized()
	{
#if OXIDE_PUBLICIZED
		timer.Once(5f, Announce);
#else
		Community.Runtime.Scheduler.In(5f, Announce);
#endif
	}

	private void Announce()
	{
		Puts("Five seconds later");
	}
}
```

There is no symbol for Carbon Vanilla. It is what's left when `OXIDE_PUBLICIZED` isn't set, as above. A server on [Ferrite](/devs/internals/ferrite) also sets `FERRITE`, and `MODIFIERS_PATCHED` is there when the plugin comes with [modifiers](/devs/modifiers).

### Check the version of Rust or Carbon

Write the version into the symbol. `ABV` is newer than, `BLW` is older than, `IS` is exactly.

```cs
private void OnServerInitialized()
{
#if RUST_ABV_2600
	Puts("Rust's protocol is newer than 2600");
#endif

#if CARBON_ABV_2027_1_6
	Puts("Carbon from 7 January 2027 or later");
#endif
}
```

- For Rust it is the protocol: network, save and report. Leave the last ones out and they count as 0.
- For Carbon it is the protocol too, not a version like 3.0. `c.protocol` prints it, for example `2027.01.07.0`. The first three numbers count.
- Combine them with `&&` and `||`. Carbon doesn't recognise one behind `!` or in parentheses, so turn the check around with `BLW` or use `#else`.

### Add your own symbol

A server owner can switch a part of your plugin on:

```console
c.addconditional PVE
```
```console
Added conditional 'PVE'.
```

Now `#if PVE` is true. Carbon saves it in `carbon/config.json` and compiles every plugin with an `#if` again. `c.conditionals` lists them and `c.remconditional PVE` takes it away.

For a whole hook there is a shorter form:

```cs
[Conditional("PVE")]
private object OnPlayerCommand(BasePlayer player, string command, string[] args)
{
	return command == "duel" ? true : null;
}
```

This one blocks `/duel` while `PVE` is set. Reload the plugin after you add or remove the symbol: only plugins with an `#if` compile again by themselves.

## When it doesn't compile

The console shows the error with its line. Saving a file unloads the old version before the new one compiles, so the plugin is off until you fix it. Try big changes on a test server first. Only the first error of each kind is printed, so fix it and save again to see if there is more.

To check a folder of plugins without running them, set `CompileTestMode` to `true` under `Compiler` in `carbon/config.json`. It is `false` by default.

Where the file goes after you save it is in [How plugins compile](/devs/internals/compilation).
