---
title: Harmony patches
description: Run your code before or after any method of the game, on every edition of Carbon.
---

# Harmony patches

When no hook covers what you want, attach to the game's method directly. This plugin turns off fall damage:

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("NoFallDamage", "You", "1.0.0")]
public class NoFallDamage : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.ApplyFallDamageFromVelocity))]
	public class FallPatch
	{
		private static bool Prefix()
		{
			return false;
		}
	}
}
```

```console
[NoFallDamage] Automatically Harmony patched 'BasePlayer.ApplyFallDamageFromVelocity_Patch1' (FallPatch) method [AfterPluginInit].
```

`[HarmonyPatch]` names the method. `[AutoPatch]` makes Carbon apply the patch when the plugin loads and take it off when it unloads. Without `[AutoPatch]` nothing happens.

## Before, after, instead

| Write | It runs | Use it to |
| --- | --- | --- |
| `static void Prefix(...)` | before the game's method | look at or change the arguments |
| `static bool Prefix(...)` | before it | skip the method by returning `false` |
| `static void Postfix(...)` | after it | react, or change the result |

You get what you need by naming parameters:

| Parameter | What it is |
| --- | --- |
| `BasePlayer __instance` | The object the method was called on |
| `HitInfo info` | An argument, by the name it has in the game |
| `ref float amount` | The same, and you can change it |
| `ref int __result` | What the method returns |
| `float ___nextCheckTime` | A private field of the object: three underscores and its name |

This one changes a result. Every stack holds twice as much:

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("DoubleStacks", "You", "1.0.0")]
public class DoubleStacks : VanillaPlugin
{
	[AutoPatch]
	[HarmonyPatch(typeof(Item), nameof(Item.MaxStackable))]
	public class StackPatch
	{
		private static void Postfix(ref int __result)
		{
			if (__result > 1)
			{
				__result *= 2;
			}
		}
	}
}
```

## Pick one of several methods with the same name

Add the parameter types. Without them Harmony reports an ambiguous match.

```cs
using HarmonyLib;
using UnityEngine;

[AutoPatch]
[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.Teleport), typeof(Vector3))]
public class TeleportPatch
{
	private static void Postfix(BasePlayer __instance, Vector3 position)
	{
		Logger.Log($"{__instance.displayName} teleported to {position}");
	}
}
```

## Reach your plugin from a patch

Patch methods are static, so they have no `this`. `Singleton<T>()` gives you the loaded plugin:

```cs
using HarmonyLib;

namespace Carbon.Plugins;

[Info("JoinCounter", "You", "1.0.0")]
public class JoinCounter : VanillaPlugin
{
	private int _joins;

	private void Count(BasePlayer player)
	{
		_joins++;
		Puts($"{player.displayName} is number {_joins} today");
	}

	[AutoPatch]
	[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
	public class JoinPatch
	{
		private static void Postfix(BasePlayer __instance)
		{
			Singleton<JoinCounter>()?.Count(__instance);
		}
	}
}
```

## Choose when it is applied

```cs
[AutoPatch(Order = AutoPatchAttribute.Orders.AfterOnServerInitialized, IsRequired = true)]
```

| Setting | Effect |
| --- | --- |
| `Order = AfterPluginInit` | Right after `Init`. This is the default |
| `Order = AfterPluginLoad` | After `Loaded` |
| `Order = AfterOnServerInitialized` | After `OnServerInitialized` |
| `Order = Delayed` | When you call `ApplyDelayedPatches()`. `UnapplyDelayedPatches()` takes them off again |
| `IsRequired = true` | The plugin is unloaded if this patch fails |
| `Silent = true` | No line in the console |
| `PatchSuccessCallback`, `PatchFailureCallback` | Name of a **public** method of the plugin to call afterwards |

## After a Rust update

Facepunch renames and changes methods, and a patch on a method that is gone fails:

```console
[NoFallDamage] Failed to automatically Harmony patch 'FallPatch' [AfterPluginInit]
```

Write the target with `nameof`. A renamed method is then a compile error that names it, instead of a patch that quietly does nothing. Read the current code with a decompiler such as [ILSpy](https://github.com/icsharpcode/ILSpy) by opening `RustDedicated_Data/Managed/Assembly-CSharp.dll`.

Harmony has more than this page: transpilers, reverse patches, finalizers. All of it works, and [Harmony's own documentation](https://harmony.pardeike.net/) covers it.
