---
title: Client entities
description: Show an entity to the players you choose without spawning it on the server.
---

# Client entities

Type `/chair` and a chair appears in front of you. Nobody else sees it, and the server doesn't know it exists.

```cs
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("ChairPreview", "You", "1.0.0")]
public class ChairPreview : VanillaPlugin
{
	private const string Chair = "assets/prefabs/deployable/chair/chair.deployed.prefab";

	private ClientEntity _chair;

	[ChatCommand("chair")]
	private void Show(BasePlayer player, string command, string[] args)
	{
		_chair?.Dispose();

		var position = player.transform.position + player.eyes.HeadForward() * 2f;
		_chair = ClientEntity.Create(Chair, position, Quaternion.identity);
		_chair?.SpawnFor(player.Connection);
	}

	private void Unload()
	{
		_chair?.Dispose();
	}
}
```

Use one for a building preview, a marker or a decoration that only some players should see. There is nothing to save, damage or walk into on the server.

::: warning Dispose what you create
Carbon doesn't remove client entities when your plugin unloads. Without `Dispose()` they stay on the player's screen until they reconnect.
:::

## Pick the prefab

`Create` takes the full path, or a short name like you'd type after `spawn`. [Rustlas](https://rustlas.com/public/entities) lists them. A name that doesn't exist gives you `null` and this in the console:

```console
ClientEntity creation failed: 'chiar' does not exist.
```

## Decide who sees it

The players who have the entity on screen are its watchers. Every change goes to them and to nobody else.

| Call | Who |
| --- | --- |
| `SpawnFor(player.Connection)` | One player |
| `SpawnAll(connections)` | A list of players |
| `KillFor(player.Connection)` | Takes it away from one player |
| `KillAll()` | Takes it away from everyone |
| `Dispose()` | Takes it away from everyone and frees it. Don't use it afterwards |

`KillFor` and `KillAll` accept `BaseNetworkable.DestroyMode.Gib` to show it breaking apart.

Show one to everyone who is online:

<!-- example: using System.Linq; -->
```cs
private void ShowEveryone(ClientEntity entity)
{
	entity.SpawnAll(BasePlayer.activePlayerList.Select(player => player.Connection).ToList());
}
```

That needs `using System.Linq;`. Players who join later aren't in the list, so call `SpawnFor` in `OnPlayerConnected` if they should see it too. Carbon Vanilla doesn't have that hook: [patch `PlayerInit`](/devs/harmony#reach-your-plugin-from-a-patch) there.

## Move it or change it

```cs
private void Lift(ClientEntity entity)
{
	entity.Position += Vector3.up;
	entity.Rotation = new Vector3(0, 90, 0);
	entity.SendNetworkUpdate_Position();

	entity.SetFlag(BaseEntity.Flags.On, true);
}
```

| Change | Reaches the players |
| --- | --- |
| `Position`, `Rotation` (in degrees) | When you call `SendNetworkUpdate_Position()` |
| `SetFlag(...)`, `Flags`, `ParentID`, `Prefab` | Right away |
| Anything in `Proto`, the data the game sends for an entity | When you call `SendNetworkUpdate()` |

`Flags.On` is what lights a lamp or a furnace, for example.

## React when a player uses it

The game still sends a message when a player presses <kbd>E</kbd> on something they can use. Make your own class to receive it:

```cs
using System.Collections.Generic;
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("GhostChair", "You", "1.0.0")]
public class GhostChair : VanillaPlugin
{
	private const string Chair = "assets/prefabs/deployable/chair/chair.deployed.prefab";

	private readonly Dictionary<ulong, UsableEntity> _chairs = new();

	[ChatCommand("ghost")]
	private void Show(BasePlayer player, string command, string[] args)
	{
		if (_chairs.Remove(player.userID, out var old))
		{
			old.Dispose();
		}

		var chair = new UsableEntity(StringPool.Get(Chair))
		{
			Position = player.transform.position + player.eyes.HeadForward() * 2f
		};
		chair.SpawnFor(player.Connection);
		_chairs[player.userID] = chair;
	}

	private void Unload()
	{
		foreach (var chair in _chairs.Values)
		{
			chair.Dispose();
		}
	}

	private class UsableEntity(uint prefab) : ClientEntity(prefabId: prefab)
	{
		public override void OnRpc(string rpc, Network.Message message)
		{
			var player = message.connection.player as BasePlayer;
			player?.ChatMessage($"You used it ({rpc}).");
		}
	}
}
```

`rpc` is the name of what the player did, and it depends on the prefab. Print it once to see which ones you get. Only messages from watchers arrive.
