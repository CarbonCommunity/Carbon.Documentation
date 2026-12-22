---
title: How hooks work
description: How a method in your plugin turns into a patch in the game, what a hook call does, and how to inspect both on a running server.
---

# How hooks work

A hook is a small Harmony patch that calls every plugin with a method of the same name. Carbon applies the patch when the first such plugin loads and removes it when the last one unloads.

Try it with two plugins that both use `OnChairComfort`:

<HookKinds />

## From your method to a patched game

Say your plugin has a method called `OnChairComfort`.

1. **While compiling**, Carbon goes through your method names and keeps the ones that are hooks.
2. **When the plugin loads**, it subscribes to each of them with [`PatchManager.Subscribe`](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Hooking/PatchManager.cs#L668). That adds your plugin to the hook's list and puts the hook in a queue.
3. **On the next frame**, the queue is worked off. A hook with subscribers and no patch gets patched. A hook with a patch and no subscribers gets unpatched.

<!-- excerpt: src/Carbon.Components/Carbon.Common/src/Carbon/Hooking/PatchManager.cs -->
```cs
switch (hasSubscribers)
{
	// Not installed but has subs, install
	case true when !isInstalled:
		if (!hook.ApplyPatch())
		{
			continue;
		}
		_installed.Add(hook);
		break;

	// Installed but no subs found, uninstall
	case false when isInstalled:
		if (!hook.RemovePatch())
		{
			continue;
		}
		_installed.Remove(hook);
		// then the hooks it depends on
		break;
}
```

[PatchManager.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Hooking/PatchManager.cs#L367), shortened. At most 25 hooks are handled per frame (50 on a Debug build), so loading a big plugin doesn't stall the server. The first round at startup does them all at once.

Because subscribing is what patches the game, `Unsubscribe("OnEntitySpawn")` in a plugin does more than skip your method. If nobody else uses the hook, the game's method is back to its original. See [Hooks](/devs/hooks) for doing that from a plugin.

## The kinds

A hook class says what kind it is with [`HookFlags`](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.SDK/src/Hooks/HookFlags.cs#L9).

| Flag | Patched | Used for |
| --- | --- | --- |
| `None` | While a plugin uses it | Almost everything |
| `Static` | From the start | Calls Carbon itself relies on, such as the one behind `OnServerInitialized` |
| `Patch` | From the start | Changes to the game that other hooks build on. No plugin method to call |
| `MetadataOnly` | Never | Hooks that Carbon's own code calls. The class only documents them |
| `Hidden` | | Added to the others. Keeps an internal hook out of lists |
| `IgnoreChecksum` | | Added to the others. Marks a hook that doesn't need its checksum compared |

Set `Logging.ReducedLogging` to `false` in [config.json](/owners/config) and startup prints `- Loaded N hooks (N/N/N) from file ...` for each hook file. The three numbers are patch, static and dynamic.

A hook can also name others it depends on. Subscribing to it patches those too, and in the right order. That's how several hooks fit into one game method.

## A hook is called by number

<!-- example: BaseChair __instance -->
```cs
HookCaller.CallStaticHook(3306666476, __instance)
```

`3306666476` is `OnChairComfort`. The number is made from the name: the first four bytes of its MD5, read as a `uint`. Comparing numbers is much faster than comparing strings, and both sides can work it out without a list. [HookStringPool.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Tools/Carbon.Generator.Shared/HookStringPool.cs#L42)

<HookId />

In your own code, `HookStringPool.GetOrAdd("OnChairComfort")` gives the same number.

## What a call does

[`HookCaller.CallStaticHook`](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Components/HookCaller.cs#L183) goes through everyone who listens to the hook:

- Modules come first, then plugins.
- Each plugin's generated `InternalCallHook` finds the method by number. If the arguments don't fit its parameters, the method isn't called. [From source to plugin](/devs/internals/compilation#what-carbon-adds-to-your-code) shows that code.
- An exception is caught, and the next plugin still gets its call. The console prints `Failed to call internal hook 'X' on plugin 'Name v1.0.0' [number]` with the message and the stack trace.
- A call that takes more than 100 ms prints a warning with the hook's name and the time.
- An `async` hook method runs, but what it returns is ignored.

The return values decide what the game does:

| The plugins return | The hook gives back |
| --- | --- |
| Nothing, or `null`, from all of them | `null`. The game carries on as normal |
| One value | That value |
| The same value several times | That value |
| Different values | The **last** one, and the console warns about the conflict |

```console
 Hook conflict while calling 'OnChairComfort[3306666476]': Armchair 1.0.0 [1] and HardSeats 1.0.0 [0.2]
```

What a value means is up to each hook. `OnChairComfort` checks for a `float` and ignores anything else, so returning the `int` `1` does nothing. The [hook reference](/references/hooks/) lists the type.

## Where hooks are stored

They're ordinary DLLs in `carbon/managed/hooks`.

| File | Has |
| --- | --- |
| `Carbon.Hooks.Base.dll` | What Carbon can't run without |
| `Carbon.Hooks.Community.dll` | Hooks Carbon adds |
| `Carbon.Hooks.Oxide.dll` | Oxide's hooks. Not in Carbon Vanilla |

At startup, if `SelfUpdating.HookUpdates` is on in [config.json](/owners/config), Carbon downloads newer copies of the Community and Oxide files made for the server's exact Rust version. That's how a hook broken by a Rust update can be fixed without a new Carbon.

<For edition="vanilla">

On Carbon Vanilla most hooks from the Oxide world don't exist. Check the hook reference for the ones that do, and use [Harmony patches](/devs/harmony) for everything else.

</For>

## Look at hooks on a running server

| Command | Shows |
| --- | --- |
| `c.hooks` | Every hook that is patched right now, with its status, its subscribers and the game method it sits on |
| `c.hooks -d` | Only the dynamic ones. `-s` for static, `-p` for patch |
| `c.hooks loaded` | Every hook Carbon knows, patched or not |
| `c.hookinfo OnChairComfort` | Its number, which plugins and modules use it, and how much time each one spends in it |
| `c.debughook OnChairComfort 30` | Logs every call for 30 seconds. Debug builds only |
| `c.firehook OnChairComfort` | Calls it now, without arguments. Debug builds only |

A hook that couldn't be patched has the status `Failure` in `c.hooks loaded`. The error itself is in the log, from when the plugin loaded.
