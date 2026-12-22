---
title: Add a hook to Carbon
description: Write a hook class, get its number, test it on a local server and send it in.
---

# Add a hook to Carbon

A hook is one C# file with a Harmony patch and a few attributes. If you only need it in your own plugin, a [Harmony patch in the plugin](/devs/harmony) is less work. Add it to Carbon when other plugins would want it too.

You need a copy of the repository that builds. See [Build from source](/devs/internals/building).

## A complete hook

This is `OnChairComfort` as it is in Carbon. It lets a plugin decide how comfortable a chair is.

<!-- excerpt: src/Carbon.Hooks/Carbon.Hooks.Community/src/Entity/OnChairComfort.cs -->
```cs{11,13-15,17,21}
using Carbon.Hooks;

namespace Carbon.Hooks;

#pragma warning disable IDE0051

public partial class Category_Entity
{
	public partial class BasePlayer_Entity
	{
		[HookAttribute.Patch("OnChairComfort", "OnChairComfort", typeof(BaseChair), "GetComfort", new System.Type[] { })]

		[MetadataAttribute.Info("Overrides the amount of comfort chairs give to players.")]
		[MetadataAttribute.Parameter("chair", typeof(BaseChair))]
		[MetadataAttribute.Return(typeof(float))]

		public class OnChairComfort : Patch
		{
			public static bool Prefix(ref BaseChair __instance, ref float __result)
			{
				if (HookCaller.CallStaticHook(3306666476, __instance) is float hookValue)
				{
					__result = hookValue;
					return false;
				}

				return true;
			}
		}
	}
}
```

[OnChairComfort.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Hooks/Carbon.Hooks.Community/src/Entity/OnChairComfort.cs)

- **Line 11** names the hook twice (the name plugins use, and a full name that must be unique), then the game method: its class, its name, its parameter types.
- **Lines 13 to 15** are what the [hook reference](/references/hooks/) shows. Write the info for someone who has never seen the game's code.
- **Line 17**: the class must derive from `Patch`. Without it Carbon skips the class and says nothing.
- **Line 21** calls the plugins. A `float` replaces the game's result, and returning `false` skips the game's own method. Anything else lets the game carry on.

## Write your own

<Steps>

### Find the method

Open `rust/windows/RustDedicated_Data/Managed/Assembly-CSharp.dll` from your copy of the repository in a decompiler such as ILSpy. Look for the smallest method that covers what the hook is about. Note its parameter types, because overloads are told apart by them.

### Create the file

Put it in `src/Carbon.Hooks/Carbon.Hooks.Community/src`, in the folder that fits: `CUI`, `Engine`, `Entity`, `Item`, `Player`, `Resources`, `Server`, `Structure` or `Vending`. Name the file after the hook.

### Get the hook's number

Plugins are called by number. Type the name and copy the call:

<HookId />

A wrong number gives no error. The hook is patched and no plugin ever hears of it.

### Choose the kind of patch

| Use | When |
| --- | --- |
| `Prefix` returning `void` | Plugins only need to know it's about to happen |
| `Prefix` returning `bool` | Plugins can stop it or change the result |
| `Postfix` | It has already happened |
| `Transpiler` | The right moment is in the middle of the method |

Use the first that works. A transpiler edits the method's instructions and is the first thing to break when Rust updates. If you need one, find your place by looking for a call or a field, not by counting. [OnMarketplaceTerminalPurchase.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Hooks/Carbon.Hooks.Community/src/Vending/OnMarketplaceTerminalPurchase.cs) does it well: it leaves the method alone and logs a warning when the code no longer looks as expected.

### Try it on a server

On Windows this builds Carbon, downloads a Rust server the first time, and starts it on a small map:

```powershell
tools\build\win\test_server.bat
```

Put a plugin that uses the hook in `.tmp\servers\<branch>\carbon\plugins`:

```cs
namespace Carbon.Plugins;

[Info("Armchair", "You", "1.0.0")]
public class Armchair : VanillaPlugin
{
	private object OnChairComfort(BaseChair chair)
	{
		Puts($"{chair.ShortPrefabName} asked for its comfort");
		return 1f;
	}
}
```

Then type `c.hooks -d` in the server console. The hook should be in the list with the status `Success` and one subscriber. Trigger it in the game and `c.hookinfo OnChairComfort` counts the calls.

### Check that it lets go

Remove the plugin and run `c.hooks -d` again. The hook should be gone from the list, because it's no longer patched.

</Steps>

::: warning Turn hook updates off when you test on another server
With `SelfUpdating.HookUpdates` on, Carbon downloads the published `Carbon.Hooks.Community.dll` over the one you built. `test_server.bat` turns it off for you.
:::

## The attributes

| Attribute | Sets |
| --- | --- |
| `HookAttribute.Patch(name, fullName, type, method, parameters)` | The game method. Required |
| `HookAttribute.Options(HookFlags...)` | The [kind of hook](/devs/internals/hooks#the-kinds). Leave it out for a normal one |
| `HookAttribute.Dependencies(...)` | Full names of hooks that must be patched before this one |
| `MetadataAttribute.Info(text)` | A line of description. Use it more than once for more lines |
| `MetadataAttribute.Parameter(name, type)` | One argument the plugin receives, in order |
| `MetadataAttribute.Return(type)` | What a plugin may return. Add `Discarded = true` if the value is ignored |
| `MetadataAttribute.Category(name)` | The group in the hook reference |
| `MetadataAttribute.Assembly(file)` | Which DLL the method is in, when it isn't `Assembly-CSharp` |

The classes are in [HookAttribute.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.SDK/src/Hooks/HookAttribute.cs#L14) and [MetadataAttribute.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.SDK/src/Hooks/MetadataAttribute.cs).

## Document a hook that Carbon calls itself

Some hooks don't sit on a game method. Carbon's own code calls them. They still need a class so that the reference lists them and Carbon recognizes the name in plugins:

<!-- excerpt: src/Carbon.Hooks/Carbon.Hooks.Community/src/Player/OnPlayerBanned.cs -->
```cs
[HookAttribute.Patch("OnPlayerBanned", "OnPlayerBanned", typeof(CorePlugin), "IOnPlayerBanned")]
[HookAttribute.Options(HookFlags.MetadataOnly)]

[MetadataAttribute.Category("Player")]
[MetadataAttribute.Info("Gets called when a connection gets banned.")]
[MetadataAttribute.Parameter("connection", typeof(Connection))]
[MetadataAttribute.Parameter("reason", typeof(string))]
[MetadataAttribute.Return(typeof(void), Discarded = true)]

public class OnPlayerBanned : Patch;
```

[OnPlayerBanned.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Hooks/Carbon.Hooks.Community/src/Player/OnPlayerBanned.cs#L14)

## Where Oxide's hooks come from

Nobody writes those by hand. Oxide describes its hooks in a JSON file with the ending `.opj`: which method, which instruction, which arguments. `Carbon.Hooks.Generator` turns each entry into a class like the one above, so a server gets Oxide's hooks with Carbon's patching on demand.

A normal build downloads the finished DLL. You only need the generator when Rust has changed and hooks have to be moved. The list isn't in the repository. Put it at `src/Carbon.Hooks/Carbon.Hooks.Generator/.rust/Rust.opj`, then run these from `src/Carbon.Hooks/Carbon.Hooks.Generator/scripts`:

| Script | Does |
| --- | --- |
| `check.bat` | Compares every hook with the game's DLLs. Ends with exit code 0 if all fit, 2 if some need a person |
| `fix.bat` | The same, and writes a corrected copy of the list |
| `build.bat` | Updates the game's DLLs, generates the C# files and builds them. Asks for the configuration, Steam branch and protocol |
| `build_ferrite.bat` | Generates them for [Ferrite](/devs/internals/ferrite), from the same list |

To run a server with the hooks you generated, use `test_server.bat -hooks`.
