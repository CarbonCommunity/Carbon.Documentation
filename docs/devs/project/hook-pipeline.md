---
title: Hook Pipeline
description: How Carbon hooks are written, generated from the Oxide project file, shipped through the CDN and patched in only when a plugin uses them.
---

# Hook Pipeline

This page follows a hook from its definition to the moment it runs on a server. Read it if you want to add or fix a hook in Carbon, or understand why a hook is or isn't patched.

If you only want to use hooks in a plugin, see [Creating hooks](/devs/creating-hooks) and the [hooks reference](/references/hooks/).

::: info Carbon 3.0
This page describes the `main` branch (Carbon 3.0). The pipeline is the same on 2.x, but there the hook types live in the `API.Hooks` namespace, and the updater always fetches both the Community and the Oxide hooks from the CDN (when `HookUpdates` is on).
:::

## Overview

```text
Hook source (C#)            Carbon.Hooks.Base / .Community   (hand-written)
Rust.opj  ──► Generator ──► Carbon.Hooks.Oxide               (generated)
                │
                ▼
     hook DLLs in carbon/managed/hooks  ◄── CDN updater on boot
                │
                ▼
     PatchManager loads every hook, patches only the ones in use
```

## Where hooks come from

Carbon loads hooks from three assemblies in `carbon/managed/hooks`:

| Assembly | Source | Flavors |
| --- | --- | --- |
| `Carbon.Hooks.Base.dll` | Hand-written in `src/Carbon.Hooks/Carbon.Hooks.Base`. Carbon's own runtime patches (chat commands, fixes, plugin lifecycle). | All |
| `Carbon.Hooks.Community.dll` | Hand-written in `src/Carbon.Hooks/Carbon.Hooks.Community`. Community-curated hooks. | All |
| `Carbon.Hooks.Oxide.dll` | Generated from Oxide's `.opj` project file into `src/Carbon.Hooks/Carbon.Hooks.Oxide`. | Carbon (not Vanilla) |

The list of assemblies is `PatchManager.HookAssemblies`. The Oxide package adds `Carbon.Hooks.Oxide.dll` to it when it loads.

## How a hook is defined

A hook is a nested class that derives from `Carbon.Hooks.Patch`. Attributes describe what it patches. The body is a normal Harmony `Prefix`, `Postfix` or `Transpiler`.

```csharp
using Carbon.Hooks;

namespace Carbon.Hooks;

public partial class Category_Entity
{
	public partial class Entity_PatrolHelicopterAI
	{
		[HookAttribute.Patch("CanPatrolHeliSeePlayer", "CanPatrolHeliSeePlayer", typeof(PatrolHelicopterAI), "PlayerVisible", new System.Type[] { typeof(BasePlayer) })]
		[MetadataAttribute.Info("Can the Patrol Helicopter see the player.")]
		[MetadataAttribute.Parameter("heli", typeof(PatrolHelicopterAI))]
		[MetadataAttribute.Parameter("player", typeof(BasePlayer))]
		[MetadataAttribute.Return(typeof(bool))]
		public class CanPatrolHeliSeePlayer : Patch
		{
			public static bool Prefix(BasePlayer ply, ref PatrolHelicopterAI __instance, out bool __result)
			{
				// 2827558490 is the hashed hook name (HookStringPool)
				if (HookCaller.CallStaticHook(2827558490, __instance, ply) is bool boolean)
				{
					__result = boolean;
					return false;
				}

				__result = default;
				return true;
			}
		}
	}
}
```

### Hook attributes

All attributes are in `Carbon.SDK` (`Carbon.Hooks` namespace).

| Attribute | What it does |
| --- | --- |
| `HookAttribute.Patch(name, fullName, target, method, args)` | The hook name plugins use, a unique full name, and the Rust method to patch. |
| `HookAttribute.Identifier(id)` | A stable ID. Generated hooks always set one. Without it, a random ID is used. |
| `HookAttribute.Options(flags)` | How the hook is patched (see below). |
| `HookAttribute.Dependencies(names)` | Other hooks that must be patched together with this one. |
| `MetadataAttribute.*` | `Info`, `Parameter`, `Return`, `Category`, `Assembly`. Used for the docs and the hooks reference. |

### Hook flags

`HookFlags` decides when a hook gets patched.

| Flag | Meaning |
| --- | --- |
| `None` | Dynamic hook. Patched only while something subscribes to it. This is the default. |
| `Static` | Always patched at startup. |
| `Patch` | A plain patch (not a hook call). Patched at startup unless it has dependencies. |
| `Hidden` | Hidden from hook listings. |
| `IgnoreChecksum` | Skip the method checksum check. |
| `MetadataOnly` | Metadata only, nothing is patched. Used for hooks Carbon calls itself, like `Init`. |

Hook names are hashed to a `uint` with `HookStringPool.GetOrAdd(name)` (namespace `Carbon.Pooling`). Hook calls use that number, not the string.

## Generating Oxide hooks

`Carbon.Hooks.Generator` (`src/Carbon.Hooks/Carbon.Hooks.Generator`) reads Oxide's project file `Rust.opj` and writes one C# hook class per hook, grouped into one file per category (`Server.cs`, `Entity.cs` and so on), into `Carbon.Hooks.Oxide/src`. Ferrite hooks go into `src-ferrite`. Each generated hook is a Harmony `Transpiler` that injects a `HookCaller.CallStaticHook` call at the right IL position.

The generator is a .NET console app. The main options:

| Option | What it does |
| --- | --- |
| `--input` | The `.opj` file to read. Required. |
| `--managed` | Folder with Rust's managed assemblies. Required. |
| `--output` | Where to write the generated C# files. Required unless you use `--check` or `--fix`. |
| `--validation-mode` | `warn` (default), `skip` or `fail` for hooks that don't validate. |
| `--check` / `--fix` | Validate the `.opj` against the assemblies instead of generating. `--fix` writes a fixed `.opj`. |
| `--old-managed` | The previous game build, used to re-anchor hooks that moved. |
| `--port-from` | Managed folder of the (Unity) build the `.opj` was made for. Fits the hooks to `--managed` (used for Ferrite). |
| `--summary-output` | Write a JSON summary of the run. |

A local run looks like this:

```powershell
dotnet run --project src/Carbon.Hooks/Carbon.Hooks.Generator/src `
	--input src/Carbon.Hooks/Carbon.Hooks.Generator/.rust/Rust.opj `
	--managed rust/windows/RustDedicated_Data/Managed `
	--output src/Carbon.Hooks/Carbon.Hooks.Oxide/src
```

The full flow (download Rust, generate, build with `HOOKGEN`, collect the DLLs per protocol) is scripted in `Carbon.Hooks.Generator/scripts/build.bat`. Ferrite has its own `build_ferrite.bat`.

::: tip
Don't hand-edit generated files in `Carbon.Hooks.Oxide/src`. Fix the `.opj` or the generator, then regenerate.
:::

## Building and shipping hooks

- `Carbon.Hooks.Base` and `Carbon.Hooks.Community` are built from source with every Carbon build.
- A normal build does **not** compile `Carbon.Hooks.Oxide`. It downloads the prebuilt `Carbon.Hooks.Oxide.dll` for the current protocol from the CDN.
- A build with the `HOOKGEN` define compiles `Carbon.Hooks.Oxide` from the generated source instead.
- The **Protocol Hooks Build** GitHub workflow (`hook-build.yml`) generates and builds hooks for a chosen Carbon branch, Rust branch and protocol, then uploads them to the CDN. One run builds both the Unity and Ferrite hooks.

## Updating hooks at runtime

When `PatchManager` starts, it refreshes hooks from the CDN if `SelfUpdating.HookUpdates` is `true` in `carbon/config.json` (the default).

- Files come from `https://cdn.carbonmod.gg/hooks/server/<target>/<protocol>/carbon/managed/hooks/<file>`.
- `<target>` is `release` on Release builds and `debug` on any other build. Ferrite adds `_ferrite`, Linux adds `unix`. For example: `releaseunix` or `release_ferriteunix`.
- If the protocol-specific file is missing, it retries without the `<protocol>/` part.
- Downloaded files are written to `carbon/managed/hooks`.

The updated file list is `Carbon.Hooks.Updater.RemoteFiles`. It holds paths relative to the server root. By default that is `carbon/managed/hooks/Carbon.Hooks.Community.dll`. The Oxide package adds `carbon/managed/hooks/Carbon.Hooks.Oxide.dll`.

Set `HookUpdates` to `false` to always load the hooks on disk. Builds compiled with the `PINNED_HOOKS` define never download hooks, whatever the config says. No standard build script sets this define.

## Dynamic loading

Carbon does not patch every hook. It patches a hook only when something needs it.

1. On enable, `PatchManager` loads every hook class from each hook assembly.
2. `Static` hooks and plain patches (without dependencies) are patched right away.
3. When a plugin initializes, Carbon subscribes it to every hook method it has (`HookManager.Subscribe(hookName, requester)`). Modules and the Core plugin do the same.
4. A subscription queues the hook, plus its dependencies. On the next frames the manager installs queued hooks that now have subscribers.
5. When the last subscriber unsubscribes (the plugin unloads), the hook is unpatched.

This keeps the server close to vanilla: a hook nobody uses costs nothing.

When everything has been loaded and the static hooks are patched, Carbon fires `CarbonEvent.HooksInstalled`. Carbon waits for this event before it loads plugins.

## Debugging hooks

| Command | What it does |
| --- | --- |
| `c.hooks [loaded] [-p\|-s\|-d]` | Lists hooks. Filter by patches, static or dynamic hooks. |
| `c.hookinfo <name or id>` | Details for one hook: status, subscribers, timings, memory. |
| `c.debughook <name>` | Logs every time a hook fires. |
| `c.debugallhooks` | Enables debugging on all hooks. |
| `c.firehook <name>` | Fires a hook by hand, for testing. |

Harmony output goes to `carbon/logs/Carbon.Harmony.log`.

## Related

- [Creating hooks](/devs/creating-hooks)
- [Hooks reference](/references/hooks/)
- [Architecture](/devs/project/architecture)
- [Flavors and Ferrite](/devs/project/flavors-and-ferrite)
