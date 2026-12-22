---
title: Timers and frames
description: Run code later, again and again, on the next frame, or on another thread.
---

# Timers and frames

<For edition="carbon minimal">

```cs
using Oxide.Plugins;

namespace Carbon.Plugins;

[Info("Reminder", "You", "1.0.0")]
public class Reminder : CarbonPlugin
{
	private Timer _rules;

	private void OnServerInitialized(bool initial)
	{
		timer.Once(5f, () => Puts("Five seconds later"));
		_rules = timer.Every(300f, () => server.Broadcast("Read the rules with /rules"));
	}

	[ConsoleCommand("reminder.stop"), AuthLevel(2)]
	private void StopCommand(ConsoleSystem.Arg arg)
	{
		_rules?.Destroy();
		arg.ReplyWith("Stopped.");
	}
}
```

| Call | Runs |
| --- | --- |
| `timer.Once(5f, Run)` or `timer.In(5f, Run)` | once, in 5 seconds |
| `timer.Every(60f, Run)` | every 60 seconds, the first time after 60 |
| `timer.Repeat(60f, 10, Run)` | 10 times, 60 seconds apart. 0 means forever |

Timers stop when the plugin is unloaded, so you don't clean them up. To keep one in a field you need `using Oxide.Plugins;`, which has the `Timer` type.

An exception ends the timer, a repeating one too:

```console
Timer of 300s has failed in 'Reminder v1.0.0 by You' [callback]
```

</For>
<For edition="vanilla">

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("Reminder", "You", "1.0.0")]
public class Reminder : VanillaPlugin
{
	private Scheduler.Delay _rules;

	private void OnServerInitialized(bool initial)
	{
		_rules = Community.Runtime.Scheduler.Every(300f, () => Puts("Five minutes passed"));
	}

	private void Unload()
	{
		_rules?.Destroy();
	}
}
```

| Call | Runs |
| --- | --- |
| `Community.Runtime.Scheduler.In(5f, Run)` | once, in 5 seconds |
| `Community.Runtime.Scheduler.Every(60f, Run)` | every 60 seconds, the first time after 60 |

The scheduler belongs to Carbon and doesn't know your plugin. Keep what it returns and destroy it in `Unload`, or your code keeps running after a reload, twice as often each time.

An exception in a repeating call is logged as `Failed to execute delayed callback`, and the next one still comes.

</For>

## Wait one frame

Some things in Rust are only finished when the current method is. `NextFrame` runs your code in the next frame. It works on every edition, from any thread.

```cs
private void OnEntitySpawn(BaseNetworkable entity)
{
	if (entity is not SupplyDrop drop)
	{
		return;
	}

	NextFrame(() =>
	{
		if (drop.IsValid())
		{
			Puts($"Supply drop at {drop.transform.position}");
		}
	});
}
```

The check matters. In a frame or in ten seconds an entity can be gone and a player can have left, so ask again whenever your code runs later. For a player use `player != null && player.IsConnected`.

## Go through a long list without a stutter

A coroutine can stop in the middle and go on in the next frame. This one checks 200 entities a frame:

```cs
using System.Collections;
using System.Linq;

namespace Carbon.Plugins;

[Info("BoxCount", "You", "1.0.0")]
public class BoxCount : VanillaPlugin
{
	[ConsoleCommand("boxcount"), AuthLevel(2)]
	private void CountCommand(ConsoleSystem.Arg arg)
	{
		persistence.StartCoroutine(Count());
	}

	private IEnumerator Count()
	{
		int boxes = 0;
		int looked = 0;

		foreach (BaseNetworkable entity in BaseNetworkable.serverEntities.ToArray())
		{
			if (entity is StorageContainer)
			{
				boxes++;
			}

			if (++looked % 200 == 0)
			{
				yield return null;
			}
		}

		Puts($"{boxes} containers");
	}
}
```

Coroutines on `persistence` stop when the plugin is unloaded. `ToArray` makes a copy, because the real list changes while you wait.

## Do heavy work without freezing the server

For pure calculation, go to another thread and come back for the result:

```cs
private void FindPrimes()
{
	QueueWorkerThread(_ =>
	{
		int count = 0;

		for (int number = 2; number < 200_000; number++)
		{
			bool isPrime = true;

			for (int divisor = 2; divisor * divisor <= number; divisor++)
			{
				if (number % divisor == 0)
				{
					isPrime = false;
					break;
				}
			}

			if (isPrime)
			{
				count++;
			}
		}

		NextFrame(() => Puts($"{count} primes"));
	});
}
```

::: warning Leave the game alone on other threads
Players, entities, items and everything else from Rust or Unity may only be touched on the main thread. From another thread it can crash the server. Copy the values you need first, calculate, then use `NextFrame`.
:::

## Wait inside an async method

```cs
using Carbon.Extensions;

private async void Countdown(BasePlayer player)
{
	for (int left = 3; left > 0; left--)
	{
		player.ChatMessage($"{left}...");
		await AsyncEx.WaitForSeconds(1f);
	}

	if (player != null && player.IsConnected)
	{
		player.ChatMessage("Go");
	}
}
```

An `async` hook works, but the game doesn't wait for it. Whatever it returns is ignored, so use an ordinary method when you want to stop something.
