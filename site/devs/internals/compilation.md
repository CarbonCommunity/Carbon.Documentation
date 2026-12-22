---
title: From source to plugin
description: What Carbon does between you saving a .cs file and the plugin running, and what it adds to your code.
---

# From source to plugin

You save `Armchair.cs`. A moment later the console prints `Loaded plugin Armchair v1.0.0 by You [198ms]`. This is everything that happened in between.

## The path of a saved file

| Step | What happens | Code |
| --- | --- | --- |
| 1. Notice | A file watcher puts the path in a queue. It runs on another thread, so it does nothing else | [PluginSource.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/PluginSource.cs#L131) |
| 2. Collect | Five times a second the main thread empties the queue and unloads the old version of each plugin in it. Saving twice quickly gives one compile | [PluginSource.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/PluginSource.cs#L147) |
| 3. Read | The file is read, along with its `// Reference:` and `// Requires:` lines. If another program still has it open, Carbon tries again | [ScriptLoader.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/ScriptLoader.cs#L159) |
| 4. Compile | Roslyn turns the source into an assembly in memory. No DLL is written to disk | [ScriptCompilationThread.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/ScriptCompilationThread.cs#L517) |
| 5. Start | The new version is created and set up | [ModLoader.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modding/ModLoader.cs#L247) |

The old version unloads in step 2, before the new one is compiled. If your change doesn't compile, the plugin is off until you fix it.

Step 4 runs on the main thread while the server starts, because nobody is playing yet and the order is easier to follow. Once the server is up it moves to a background thread:

<!-- excerpt: src/Carbon.Components/Carbon.Common/src/Base/BaseThreadedJob.cs -->
```cs
if (Community.IsServerInitialized)
{
	cancellationToken = new CancellationTokenSource();
	_task = Task.Factory.StartNew(Run, cancellationToken.Token);
}
else
{
	Run();
}
```

[BaseThreadedJob.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Base/BaseThreadedJob.cs#L45)

## What Carbon adds to your code

You write this:

```cs
namespace Carbon.Plugins;

[Info("Armchair", "You", "1.0.0")]
public class Armchair : VanillaPlugin
{
	private object OnChairComfort(BaseChair chair)
	{
		return 1f;
	}
}
```

Carbon makes the class `partial` and compiles a second file with it. Shortened, that file is:

<!-- example: partial class Armchair : VanillaPlugin { private object OnChairComfort(BaseChair chair) { return 1f; } } -->
```cs
partial class Armchair
{
	public override object InternalCallHook(uint hook, object[] args)
	{
		var length = args?.Length;
		var narg0 = length > 0 ? args[0] : null;
		try
		{
			switch (hook)
			{
				// OnChairComfort aka 3306666476
				case 3306666476:
				{
					var narg0_0 = narg0 is null || narg0 is BaseChair _;
					var arg0_0 = narg0_0 ? (BaseChair)(narg0 ?? (BaseChair)default) : (BaseChair)default;
					if (narg0_0)
					{
						return OnChairComfort(arg0_0);
					}
					break;
				}
			}
		}
		catch (System.Exception ex)
		{
			Logger.Error("Failed to call internal hook ...", ex);
			OnException(hook);
		}
		return null;
	}
}
```

Hooks are called thousands of times a second. A `switch` on a number is far cheaper than finding the method with reflection each time. Precompiled plugins don't have this method and do go through reflection.

The generator is [InternalCallHookShared.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Tools/Carbon.Generator.Shared/InternalCallHookShared.cs#L95). If a class already has its own `InternalCallHook`, Carbon leaves it alone.

## What your code is compiled with

The language version is C# preview, `unsafe` code is allowed, and the build is optimized. Newer C# features that need types the old runtime lacks get those types added.

**Symbols** you can test with `#if`:

| Symbol | Set when |
| --- | --- |
| `WIN`, `UNIX` | On Windows, on Linux |
| `MINIMAL` | On Carbon Minimal |
| `OXIDE_PUBLICIZED` | The Oxide package is there |
| `RUST_STAGING`, `RUST_RELEASE`, `RUST_AUX01` to `RUST_AUX04`, `EXPERIMENTAL` | On a Carbon build for that beta branch. Production and edge builds set none of them |
| `MODIFIERS_PATCHED` | A [modifier](/devs/modifiers) file with the plugin's name was applied |
| Your own | Listed in `Compiler.ConditionalCompilationSymbols` in [config.json](/owners/config) |

**References** are the game's assemblies, the libraries Carbon ships, and every package, module and extension. For anything else write `// Reference: Name` at the top. Carbon looks in `carbon/extensions`, then `carbon/managed/lib`, then the game's own folder, and prints ` Couldn't find reference 'Name' for 'Armchair'` if it's in none of them. [Compiler options](/devs/compiler) covers this from a plugin's side.

## How the plugin starts

[`InitializePlugin`](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modding/ModLoader.cs#L247) goes through these in order. If one fails, the plugin is taken down again.

1. Unload the plugin with the same name, if one is still there.
2. Set name, author and version. Run the constructor.
3. Load the config, then the language messages. (Oxide package.)
4. Fill in `[PluginReference]` fields. Subscribe to the hooks it has methods for.
5. Call `Init`. Apply `[AutoPatch]` patches.
6. Call `OnLoaded`, then `Loaded`. Apply patches marked `AfterPluginLoad`.
7. Register its commands and print `Loaded plugin ...`.
8. If the server is already up, call `OnServerInitialized`. Otherwise that waits.

And how it stops:

1. Undo its Harmony patches.
2. Unload plugins that `// Requires:` this one.
3. Call `Unload`.
4. Remove its commands and hook subscriptions.
5. Dispose it, and print `Unloaded plugin ...`.

Patches are gone before `Unload` runs. Code in `Unload` that counts on one of your own patches won't see it.

::: info Old versions stay in memory
On the Unity server .NET can't unload an assembly. Each reload adds a small one, and only a restart clears them. On [Ferrite](/devs/internals/ferrite) they are truly unloaded.
:::

## Read a compile error

```console
Failed compiling 'Armchair.cs':
  1. The name 'chiar' does not exist in the current context [CS0103]
     (Armchair 10 line 9)
```

The last line is the file, the column, and the line, in that order. Carbon shows one error for each error code, so five missing names give one `CS0103`. Fix it and save, and the next one appears.

| Message | Fix |
| --- | --- |
| `Plugin 'Armchair' does not match with its file-name 'chair'.` | Name the file after the class. Case, spaces, dots and dashes don't matter |
| `Invalid plugin format in 'chair.cs'. Namespace must be one of [...]` | Put the class in one of the listed namespaces, with one of the listed base classes |
| `Failed loading 'Armchair'. The plugin doesn't have the Info attribute.` | Add `[Info("Armchair", "You", "1.0.0")]` |
| ` Couldn't find required plugin 'Seats' for 'Armchair', retrying..` | Install the plugin named after `// Requires:` |

## Where plugins can come from

Three sources are built in. Each one is a class that says which folder to watch, which extension to look for, and how to get source code out of a file.

| Source | Files |
| --- | --- |
| `Scripts` | `.cs` in `carbon/plugins`, and `.cs` in `carbon/extensions` |
| `Zips` | `.cszip` in `carbon/plugins`. See [Split a plugin into files](/devs/zip-plugins) |
| `DevFolders` | Folders in `carbon/plugins/cszip_dev`, on Debug builds only |

They're in [PluginSources.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Scripting/PluginSources.cs#L203). You can [add your own](/devs/internals/extension-points#load-plugins-from-a-new-kind-of-file).
