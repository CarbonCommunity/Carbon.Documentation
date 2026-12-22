---
title: Modifiers
description: Add your own fields to Rust's classes, and save them with the entity.
---

# Modifiers

Give every player, door or furnace a field of your own, and read it like it was always there. No dictionary to keep in sync, and Rust can save the value with the entity.

You need two files with the same name: the plugin, and a list of fields.

::: code-group

```json [carbon/modifiers/Warnings.json]
[
  {
    "Assembly": "Assembly-CSharp",
    "Name": "BasePlayer",
    "Fields": [
      { "Name": "warningsToday", "Type": "System.Int32" }
    ]
  }
]
```

```cs [carbon/plugins/Warnings.cs]
namespace Carbon.Plugins;

[Info("Warnings", "You", "1.0.0")]
public class Warnings : VanillaPlugin
{
#if MODIFIERS_PATCHED
	[ChatCommand("warn")]
	private void Warn(BasePlayer player, string command, string[] args)
	{
		player.warningsToday++;
		player.ChatMessage($"Warning number {player.warningsToday}.");
	}
#endif
}
```

:::

Restart the server. Carbon adds the fields while Rust starts, so a new or changed file always needs a restart.

The `#if` matters: `MODIFIERS_PATCHED` is set only when a modifier file with the plugin's name was there at the start. Without it, a server that hasn't restarted yet gets a compile error. The names have to match exactly, including upper and lower case.

## Keep the value after a restart {#stored-modifiers}

Add `"ShouldSave": true`, and Rust's save takes the value along:

```json
{ "Name": "points", "Type": "System.Int32", "ShouldSave": true }
```

Saved fields don't go on the class itself. They live in an object next to it, which is `null` until you create it:

```cs
#if MODIFIERS_PATCHED
[ChatCommand("point")]
private void Point(BasePlayer player, string command, string[] args)
{
	player.basePlayerCarbonData ??= new BasePlayerCarbonData();
	player.basePlayerCarbonData.points++;
	player.ChatMessage($"You have {player.basePlayerCarbonData.points}.");
}
#endif
```

The class is the one you changed plus `CarbonData`, and the field is the same with a small first letter:

| You changed | Class | Field |
| --- | --- | --- |
| `BasePlayer` | `BasePlayerCarbonData` | `basePlayerCarbonData` |
| `BuildingBlock` | `BuildingBlockCarbonData` | `buildingBlockCarbonData` |

This works for anything that is an entity. The values are in `<save>.carbon.sav`, next to the map's save file. They are gone when the entity is, and with the next wipe.

## What goes in the file

| Key | Value |
| --- | --- |
| `Assembly` | The DLL with the class, without `.dll`. Rust's own classes are in `Assembly-CSharp` |
| `Name` | The class, with its namespace if it has one |
| `Fields[].Name` | Your field. It can't have the name of a member that exists |
| `Fields[].Type` | The full .NET name, see below |
| `Fields[].IsStatic` | `true` for one value shared by all of them. Not for saved fields |
| `Fields[].ShouldSave` | `true` to save it with the entity |

| In C# | `Type` |
| --- | --- |
| `int`, `float`, `bool`, `string` | `System.Int32`, `System.Single`, `System.Boolean`, `System.String` |
| `ulong` | `System.UInt64` |
| `List<string>` | ``System.Collections.Generic.List`1[System.String]`` |

A new field starts at 0, `false` or `null`. Give it another value in your plugin.

## When a field isn't there

Look for one of these near the top of the console output after a restart:

```console
 Couldn't find type for modifier: BasePlayr [Assembly-CSharp]
 Couldn't find field type for modifier: points in BasePlayer [Assembly-CSharp]
 Couldn't create field for modifier: health in BasePlayer [Assembly-CSharp] as a member with the same name already exists
```

The first is a wrong class name, the second a type without its full name, and the third a name that's taken. If there is no message and your code doesn't run, check that both files have the same name.
