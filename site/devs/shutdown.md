---
title: Clean shutdown
description: Finish saving to a database or sending a message before the server closes.
---

# Clean shutdown

Write your last data to a database when the server stops, and have the server wait until it is there. Override `OnAsyncServerShutdown` and `await` your work in it:

```cs
using System.IO;
using System.Threading.Tasks;
using Carbon.Core;

namespace Carbon.Plugins;

[Info("SessionLog", "You", "1.0.0")]
public class SessionLog : VanillaPlugin
{
	public override async ValueTask OnAsyncServerShutdown()
	{
		var path = Path.Combine(Defines.GetTempFolder(), "last-session.txt");
		using var file = new StreamWriter(path);
		await file.WriteLineAsync($"{BasePlayer.activePlayerList.Count} players were online");
	}
}
```

## What happens when you type quit

1. Carbon calls `OnAsyncServerShutdown` on every module that is on, one after the other.
2. It does the same for every plugin.
3. Rust closes the server the way it always does.

If yours throws an error, the console says `[SessionLog] Failed asynchronous shutdown` and the next plugin gets its turn.

::: warning There is no time limit
The server stays open until you're done. A database that doesn't answer would keep it from ever closing, so give the work a limit of its own.
:::

```cs
public override async ValueTask OnAsyncServerShutdown()
{
	var saving = SaveEverything();
	var finished = await Task.WhenAny(saving, Task.Delay(5000));

	if (finished != saving)
	{
		Logger.Warn("Gave up on saving after 5 seconds");
	}
}

private async Task SaveEverything()
{
	await Task.Delay(100);
}
```

## When it doesn't run

Only `quit` waits. If the process is killed, the machine loses power or the game crashes, nothing gets called. Save on a timer as well, and use this for what came in since.

It also doesn't run when only your plugin reloads. Clean up timers, interfaces and entities in `Unload`, which can't wait for anything:

| | `Unload` | `OnAsyncServerShutdown` |
| --- | --- | --- |
| Plugin reloads or is unloaded | runs | doesn't |
| Server stops with `quit` | runs after the other one, except on Carbon Vanilla | runs, and the server waits |
| Can use `await` | no one waits for it | yes |
