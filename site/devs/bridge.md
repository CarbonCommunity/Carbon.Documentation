---
title: Bridge
description: Send messages between Rust servers, or between a server and your own program, over a WebSocket.
---

# Bridge

Connect two servers so that a message typed on one shows up on the other. One plugin listens, the other connects.

```txt
 Server A                               Server B
 BridgeServer, port 28020   <------>    BridgeClient
```

## Pass a chat message between two servers

<Steps>

### Listen on the first server

Save this as `BridgeHost.cs` on server A. Pick your own password: with `password`, `unset` or nothing the bridge stays off and doesn't say so.

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("BridgeHost", "You", "1.0.0")]
public class BridgeHost : VanillaPlugin
{
	private readonly Host _host = new();

	private void OnServerInitialized()
	{
		_host.Start(new BridgeServerInfo
		{
			port = 28020,
			password = "use-your-own",
			context = Name,
			messages = new Messages(),
			maxConnections = 10,
			maxConnectionsPerIp = 5
		});
	}

	private void Unload()
	{
		_host.Shutdown();
	}

	private class Host : BridgeServer
	{
		public override void OnBridgeConnection(BridgeConnection connection)
		{
			Logger.Log($"Bridge client {connection.Id} connected");
		}

		public override void OnBridgeDisconnection(BridgeConnection connection)
		{
			Logger.Log($"Bridge client {connection.Id} left");
		}
	}

	private class Messages : DefaultBridgeMessages
	{
		protected override void OnCustom(BridgeRead read)
		{
			var name = read.String();
			var text = read.String();
			ConsoleNetwork.BroadcastToAllClients("chat.add", 2, 0, $"[B] {name}: {text}");
		}
	}
}
```

The console confirms it:

```console
Started Carbon.Bridge on port 28020 (BridgeHost)
```

### Connect from the second server

Save this as `BridgeGuest.cs` on server B, with the address of server A.

```cs
using System.Net.WebSockets;
using System.Threading.Tasks;
using Carbon.Components;

namespace Carbon.Plugins;

[Info("BridgeGuest", "You", "1.0.0")]
public class BridgeGuest : VanillaPlugin
{
	private BridgeClient _client;

	private async void OnServerInitialized()
	{
		_client = await Bridge.StartClient("127.0.0.1", 28020, "use-your-own",
			new DefaultBridgeMessages());
	}

	private async void Unload()
	{
		if (_client?.Socket?.State == WebSocketState.Open)
		{
			await _client.Disconnect();
		}
	}

	[ChatCommand("b")]
	private async void Say(BasePlayer player, string command, string[] args)
	{
		if (_client?.Socket?.State != WebSocketState.Open)
		{
			player.ChatMessage("The other server isn't connected.");
			return;
		}

		await Send(player.displayName, string.Join(" ", args));
	}

	private async Task Send(string name, string text)
	{
		var write = BridgeWrite.Rent();
		write.BridgeMessage(BridgeMessages.Channels.Custom);
		write.String(name);
		write.String(text);

		await _client.Send(write);
		BridgeWrite.Return(ref write);
	}
}
```

### Try it

Type `/b hello` on server B. The line appears in the chat of server A.

</Steps>

If the client can't reach the server, you see this on server B, and `Socket.State` isn't `Open`:

```console
Carbon.Bridge Client connection attempt to '127.0.0.1:28020' failed
```

## Read in the order you wrote

A message is a channel followed by values, with no names in between. Read them with the same types in the same order.

| Write | Read |
| --- | --- |
| `write.BridgeMessage(BridgeMessages.Channels.Custom)` | Carbon reads this one and calls `OnCustom` |
| `write.String(name)` | `read.String()` |
| `write.Int32(5)` | `read.Int32()` |
| `write.Float(1.5f)` | `read.Float()` |
| `write.Bool(true)` | `read.Bit()` |
| `write.Vector3(position)` | `read.Vector3()` |

The channels are `Rpc`, `Command` and `Custom`. They only decide which method runs: `OnRpc`, `OnCommand` or `OnCustom`. Start a message of your own with a string or a number that says what it is, and switch on that.

Keep a message under 8192 bytes. For bigger ones, raise `maxBufferSize`, the last argument of `StartClient`.

## Answer a message

On the server, reply on the connection it came from:

<!-- example: class Messages : DefaultBridgeMessages -->
```cs
protected override void OnCommand(BridgeRead read)
{
	var write = BridgeWrite.Rent();
	write.BridgeMessage(BridgeMessages.Channels.Custom);
	write.Int32(BasePlayer.activePlayerList.Count);

	read.Connection.Send(write);
	BridgeWrite.Return(ref write);
}
```

On the client, the answer arrives in the messages class you gave to `StartClient`. That code runs on another thread, where you can't touch players or entities. Read the values first, then go back to the main thread:

<!-- example: class Messages : DefaultBridgeMessages -->
```cs
protected override void OnCustom(BridgeRead read)
{
	var online = read.Int32();

	Community.Runtime.Scheduler.NextFrame(() =>
	{
		Logger.Log($"{online} players on the other server");
	});
}
```

To reach every client, loop over `ConnectionsList` on the server and `Send` to each.

## Keep it private

The connection isn't encrypted, and anyone with the password can send you messages. Open the port only for the servers that need it. Keep the password in the [vault](/devs/vault) and pass its name, both sides accept that: `password = "{global:bridge}"`.

Your own program can join too. It is a normal WebSocket at `ws://address:port/password` with binary messages, starting with the channel as a 4 byte number.
