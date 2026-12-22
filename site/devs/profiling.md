---
title: Debug and profile
description: Find the slow method in your plugin, watch its hooks, test it and step through it.
---

# Debug and profile

Your plugin is slow and you want to know where. Record it for 30 seconds:

```console
c.profile.plugin Shop 30
```
```console
Recompiling 'Shop' with profiler hooks; profiling starts once it has loaded
```

Then write the recording to a file:

```console
c.profiler.print
```

Open the `.cprf` file from `carbon/profiles` in the [profiler panel](/tools/profiler-panel/). It lists every method with its time, its calls and how much memory it asked for. Carbon has already put the normal version of your plugin back.

Do something with the plugin while it records. A method that isn't called isn't in the list.

## Record more than one plugin

```console
c.profile 60
```

This records what is on the tracking list, for 60 seconds. Leave the number out and it runs until you type `c.profile` again. The list starts empty:

```console
c.profiler.track plugin *
c.profiler.track plugin Shop
c.profiler.track module Vanish
c.profiler.track assembly Assembly-CSharp
```

Reload a plugin after you add it. Assemblies, modules and extensions load with the server, so for those set `"Enabled": true` in `carbon/config.profiler.json` and restart.

`c.profiler.tracks` shows the list, `c.profiler.untrack` takes something off, and `c.profileabort` stops a recording and throws it away.

### Record only what you need

Without flags you get everything but `-sw`. Measuring costs time too, so leave out what you won't look at:

| Flag | Records |
| --- | --- |
| `-c` | Which methods ran, and how often |
| `-t` | How long they took |
| `-cm` | How much memory each call used |
| `-am` | Memory by type |
| `-gc` | When the garbage collector ran |
| `-sw` | Who asked for each piece of memory. Slow |

```console
c.profile.plugin Shop 30 -c -t
```

`c.profiler.print` takes `-c` for CSV, `-j` for JSON or `-t` for a table in a text file.

## Watch your hooks without a recording

Carbon always counts how long hooks take. `c.plugins -t` puts the slowest plugin on top, and this shows one plugin hook by hook:

```console
c.plugininfo Shop -t
```

| Flag | Puts on top |
| --- | --- |
| `-t` | The hooks that took the most time in total |
| `-m` | The most memory |
| `-f` | The ones called most often |
| `-ls` | The most lag spikes, single calls that took a second or longer |
| `-ex` | The most errors (`c.plugininfo` only) |

`c.resethooks` sets all counters back to zero. Do that first, play for a minute, then look.

## Measure a piece of code

```cs
using System.Collections.Generic;
using Carbon.Components;

private void Measure()
{
	if (!MonoProfiler.BeginAllocationScope())
	{
		return;
	}

	BuildList();

	var bytes = MonoProfiler.EndAllocationScope();
	Puts($"BuildList asked for {bytes:n0} bytes");
}

private void BuildList()
{
	var names = new List<string>();
	foreach (var player in BasePlayer.activePlayerList)
	{
		names.Add(player.displayName);
	}
}
```

It returns `false` during a recording. For time instead of memory, .NET's `Stopwatch` works as usual.

## Test your plugin

Mark a method with `[Integrations.Test.Assert]` and check things in it:

```cs
using Carbon.Test;

namespace Carbon.Plugins;

[Info("Prices", "You", "1.0.0")]
public class Prices : VanillaPlugin
{
	private int PriceOf(int amount)
	{
		return amount >= 10 ? amount * 9 : amount * 10;
	}

	[Integrations.Test.Assert]
	public void Ten_items_are_cheaper(Integrations.Test.Assert test)
	{
		test.IsTrue(PriceOf(10) == 90, "10 items");
		test.IsTrue(PriceOf(1) == 10, "1 item");
	}
}
```

```console
c.test_plugin Prices
```

A test that waits for something is `async`, and calls `test.Complete()` when it is done. Give it longer than the usual second with `[Integrations.Test.Assert(Timeout = 20_000)]`, in milliseconds.

## Step through it with a debugger

You need a Carbon build with `Debug` in the file name, such as Edge. Set the folder your sources are in, if that isn't `carbon/plugins`:

```console
c.scriptdebugorigin "C:/projects/plugins"
```

Attach the debugger to the server first and then save the plugin, because Carbon only points it at your source file while one is attached.

These builds also have `c.debughook OnPlayerChat`, which prints a line each time that hook runs.
