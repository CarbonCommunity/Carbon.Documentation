---
title: How a plugin works
description: What Carbon does with your file from save to unload, and what your code can use at each point.
---

# How a plugin works

Carbon compiles your file, creates one object of your class and calls its methods until the plugin is unloaded. Most bugs in new plugins are code that runs too early, so this is the order:

<LifecycleTimeline />

## An annotated file

```cs
using Carbon.Components;               // [1]

namespace Carbon.Plugins;              // [2]

[Info("Beacon", "You", "1.2.0")]       // [3]
[Description("Counts online players")]
public class Beacon : VanillaPlugin    // [4]
{
	private Scheduler.Delay _loop;     // [5]

	private void OnServerInitialized(bool initial)   // [6]
	{
		_loop = Community.Runtime.Scheduler.Every(60f, Report);
	}

	[ConsoleCommand("beacon.now")]     // [7]
	private void NowCommand(ConsoleSystem.Arg arg)
	{
		arg.ReplyWith($"{BasePlayer.activePlayerList.Count} online");
	}

	private void Unload()              // [8]
	{
		_loop?.Destroy();
	}

	private void Report()              // [9]
	{
		Puts($"{BasePlayer.activePlayerList.Count} online");
	}
}
```

1. Carbon adds no usings for you. `Carbon` and `Carbon.Plugins` are covered by the namespace below, the rest you write.
2. `Carbon.Plugins`. On Carbon + Oxide and Minimal, `Oxide.Plugins` works too.
3. Title, author and version. The title is what `Puts` and the console show.
4. The class name has to equal the file name, here `Beacon.cs`. The base class decides [which editions it runs on](/devs/editions).
5. Fields keep their value until the plugin is unloaded. A reload starts from zero, so anything worth keeping goes into a [data file](/devs/data).
6. A [hook](/devs/hooks). Carbon calls it because of its name.
7. A [command](/devs/commands). The attribute counts, the method's name doesn't.
8. The hook for cleaning up.
9. An ordinary method. It would become a hook if its name matched one, so don't name your own methods `OnSomething`.

`beacon.now` has no auth level, so any player can run it from <kbd>F1</kbd>. [Commands](/devs/commands#limit-who-can-run-it) shows how to limit it.

## What you have to clean up

Carbon removes your commands, hooks and `[AutoPatch]` patches. On Carbon + Oxide it also stops your `timer` timers and unregisters permissions. The rest is yours:

| You made | In `Unload` |
| --- | --- |
| An interface on a player's screen | Destroy it for every player in `BasePlayer.activePlayerList` |
| Entities that should not outlive the plugin | `Kill()` them |
| `Community.Runtime.Scheduler` delays | `Destroy()` them |
| A coroutine | Start it with `persistence.StartCoroutine(...)` and it stops by itself |
| Static fields | Set them to `null` |
| Unsaved data | Write it to disk |

## Write to the console and to a file

| Call | Result |
| --- | --- |
| `Puts("Ready")` | `[Beacon] Ready` |
| `PrintWarning("Low on scrap")` | The same as a warning |
| `PrintError("No arena set")` | The same as an error |
| `LogToFile("kills", "A killed B", this)` | Adds a line to `carbon/logs/Beacon/beacon_kills-2027-01-07.txt`, one file a day |

## Everything runs on one thread

Rust runs your hooks, commands and timers one after the other on its main thread. While your code runs, the server does nothing else. A hook that takes too long gets a line in the console:

```console
 Beacon v1.2.0 by You hook 'OnServerInitialized' took longer than 100ms [340ms]
```

Move long work to [another thread or spread it over frames](/devs/timers#do-heavy-work-without-freezing-the-server).
