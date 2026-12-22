---
title: Client Entities
description: Show fake, client-only entities to chosen players without creating real server entities.
---

# Client Entities

`ClientEntity` lets you show an entity to specific players only. The entity exists on their game client, not on the server, so it costs almost nothing on the server and other players never see it.
Use it for previews, markers, decorations and other visual-only things.

## Quick start

```csharp
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("ChairPreview", "You", "1.0.0")]
public class ChairPreview : CarbonPlugin
{
    private ClientEntity _chair;

    [ChatCommand("chair")]
    private void ChairCommand(BasePlayer player, string command, string[] args)
    {
        _chair?.Dispose();

        _chair = ClientEntity.Create(
            "assets/prefabs/deployable/chair/chair.deployed.prefab",
            player.transform.position + player.eyes.HeadForward() * 2f,
            Quaternion.identity);

        // Only this player sees the chair
        _chair?.SpawnFor(player.Connection);
    }

    private void Unload()
    {
        // Client entities are not removed for you. Clean up.
        _chair?.Dispose();
    }
}
```

::: warning Always dispose
Client entities are not tied to your plugin. Call `Dispose()` on every one you create when your plugin unloads, or players keep seeing them.
:::

## Creating

```csharp
var entity = ClientEntity.Create(prefabName, position, rotation);
```

| Parameter | Type | What it is |
|-----------|------|------------|
| `prefabName` | `string` | Full prefab path, or a short name that `spawn` accepts. |
| `position` | `Vector3` | World position. |
| `rotation` | `Quaternion` | World rotation. |
| `proto` | `ProtoBuf.Entity` | Optional. Your own network data to start from. |
| `netId` | `ulong` | Optional. Network ID. `0` picks a free one. |
| `group` | `uint` | Optional. Network group. |

`Create` returns `null` and logs a warning if the prefab doesn't exist.

## Showing and hiding

| Method | What it does |
|--------|--------------|
| `SpawnFor(Connection connection)` | Shows the entity to one player. |
| `SpawnAll(IList<Connection> connections)` | Shows it to a list of players. |
| `KillFor(Connection connection, mode)` | Removes it for one player. |
| `KillAll(mode)` | Removes it for everyone who can see it. |
| `Dispose()` | Removes it for everyone and frees it. Don't use it after this. |

`mode` is a `BaseNetworkable.DestroyMode` (`None` or `Gib`) and defaults to `None`.

Players who can currently see the entity are its "watchers". Updates are only sent to watchers.

## Changing it

| Member | Sends an update automatically? |
|--------|-------------------------------|
| `Position` (`Vector3`) | No. Call `SendNetworkUpdate_Position()`. |
| `Rotation` (`Vector3`, Euler angles) | No. Call `SendNetworkUpdate_Position()`. |
| `Flags` (`BaseEntity.Flags`) | Yes. |
| `SetFlag(flag, wants, update = true)` | Yes, always. It sets `Flags`, which sends the update even when `update` is `false`. |
| `ParentID` (`NetworkableId`) | Yes (full update). |
| `Prefab` (`uint` prefab ID) | Yes. Respawns the entity for all watchers. |

```csharp
entity.Position = new Vector3(0, 2, 0);
entity.Rotation = new Vector3(0, 90, 0);
entity.SendNetworkUpdate_Position();

entity.SetFlag(BaseEntity.Flags.On, true);

if (entity.HasFlag(BaseEntity.Flags.On))
{
    // ...
}
```

| Update method | What it sends |
|---------------|---------------|
| `SendNetworkUpdate()` | Everything (full snapshot). |
| `SendNetworkUpdate_Flags()` | Flags only. |
| `SendNetworkUpdate_Position()` | Position and rotation only. |

For anything else, change `entity.Proto` (the `ProtoBuf.Entity` data) and call `SendNetworkUpdate()`.

## Reacting to players

When a player interacts with a client entity, Carbon calls `OnRpc`. Make your own class to handle it:

```csharp
public class PreviewEntity : ClientEntity
{
    public PreviewEntity(uint prefabId) : base(prefabId: prefabId) { }

    public override void OnRpc(string rpc, Network.Message message)
    {
        var player = message.connection?.player as BasePlayer;
        player?.ChatMessage($"You sent '{rpc}' to a client entity.");
    }
}
```

Create it with a prefab ID, for example `new PreviewEntity(StringPool.Get("assets/prefabs/deployable/chair/chair.deployed.prefab"))`, then set `Position` and `Rotation` before you spawn it.

Only RPCs from players who can see the entity reach `OnRpc`.

You can also send RPCs to all watchers with `ClientRPC(null, "RpcName", arg1, ...)` (up to 5 arguments).

## Related

- [Lightweight UI](/devs/features/lightweight-ui)
- [Entities reference](/references/entities/)
- [Prefabs reference](/references/prefabs/)
