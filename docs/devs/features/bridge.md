---
title: Bridge
description: Send data between your Rust servers (or any app) over a password-protected WebSocket, using Rust's own binary read/write format.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { CodeIcon } from 'lucide-vue-next'
</script>

# Bridge

Bridge lets your servers talk to each other directly. One server runs a Bridge **server**, and other servers (or tools) connect to it as Bridge **clients**. They send small binary messages both ways.
Use it to sync data across a server network, run commands on another server, or build your own remote tools. Carbon's [WebControlPanel](/owners/features/webcontrolpanel) is built on it.

<CarbonButton href="https://github.com/CarbonCommunity/Carbon/tree/main/src/Carbon.Components/Carbon.Common/src/Carbon/Components/Bridge.cs" :icon="CodeIcon" text="Source Code" external/>

## Quick start

This plugin starts a Bridge server, connects to it from the same process, and sends a message.

```csharp
using Carbon.Components;

namespace Carbon.Plugins;

[Info("BridgeExample", "Carbon Community", "1.0.0")]
public class BridgeExample : CarbonPlugin
{
    private const string Password = "change-me";

    private MyBridgeServer _server;
    private BridgeClient _client;

    private async void OnServerInitialized()
    {
        var port = RCon.Port + 1;

        // 1. Start the server
        _server = new MyBridgeServer();
        _server.Start(new BridgeServerInfo
        {
            port = port,
            password = Password,
            context = Name,
            messages = new MyMessages(),
            maxConnections = 10,
            maxConnectionsPerIp = 5
        });

        // 2. Connect a client (use the other server's IP in real setups)
        _client = await Bridge.StartClient("127.0.0.1", port, Password, new MyMessages());

        // 3. Send a message
        var write = BridgeWrite.Rent();
        write.BridgeMessage(BridgeMessages.Channels.Custom);
        write.String("Hello from the client!");
        await _client.Send(write);
        BridgeWrite.Return(ref write);
    }

    private async void Unload()
    {
        _server?.Shutdown();

        // Socket is null if the connection already closed
        if (_client?.Socket != null)
        {
            await _client.Disconnect();
            _client = null;
        }
    }

    public class MyBridgeServer : BridgeServer
    {
        public override void OnBridgeConnection(BridgeConnection connection)
        {
            Logger.Log($"Bridge client #{connection.Id} connected");
        }

        public override void OnBridgeDisconnection(BridgeConnection connection)
        {
            Logger.Log($"Bridge client #{connection.Id} disconnected");
        }
    }

    public class MyMessages : BridgeMessages
    {
        protected override void OnCustom(BridgeRead read)
        {
            var text = read.String();
            var side = read.Connection == null ? "client" : "server";
            Logger.Log($"[{side}] {text}");
        }

        protected override void OnRpc(BridgeRead read) { }
        protected override void OnCommand(BridgeRead read) { }
        protected override void OnUnhandled(BridgeRead read) { }
    }
}
```

## The server

Make a class that derives from `BridgeServer`, then call `Start` with a `BridgeServerInfo`.

| Field | What it is |
|-------|------------|
| `port` | Port to listen on. Open it in your firewall if other machines connect. |
| `ip` | Address to bind to. Leave empty to use the default. |
| `password` | Clients must send this to connect. Can be a [Vault](/devs/features/vault) key. |
| `context` | A name shown in the start/stop log lines. |
| `messages` | Your `BridgeMessages` handler. A do-nothing default is used if `null`. |
| `maxConnections` | Most clients allowed at once. |
| `maxConnectionsPerIp` | Most clients allowed from one IP. |

::: warning Passwords
By default the server does not start if the password is `null`, `unset` or `password`. It logs nothing when this happens, so check `IsConnected()` after `Start`.
:::

You must override these two methods:

| Method | When it runs |
|--------|--------------|
| `OnBridgeConnection(BridgeConnection connection)` | A client connected. |
| `OnBridgeDisconnection(BridgeConnection connection)` | A client disconnected. |

You can also override these:

| Method | Default |
|--------|---------|
| `OnPasswordValidate(string password)` | Rejects `null`, `unset` and `password`. |
| `OnSocketValidate(IWebSocketConnection socket)` | Accepts the socket if its path is `/<password>`. |
| `OnServerConnected()` / `OnServerDisconnected()` | Start and stop the loop that processes messages. Call `base` if you override them. |

Other useful members:

- `Connections` (by ID) and `ConnectionsList`: everyone connected right now.
- `OnNewConnection` / `OnClosedConnection`: events you can subscribe to.
- `IsConnected()`: whether the server is running.
- `Shutdown()`: closes every connection and stops the server.

The server handles incoming messages on the main thread, up to 100 per frame.

## The client

```csharp
var client = await Bridge.StartClient(ip, port, password, messages, maxBufferSize: 8192);
```

| Member | What it does |
|--------|--------------|
| `Send(BridgeWrite write)` | Sends a message to the server. Awaitable. |
| `Disconnect()` | Closes the connection. Awaitable. |
| `Socket` | The underlying `ClientWebSocket`. Check `Socket?.State` to see if you're connected. It becomes `null` after the connection closes. |

You can open as many clients as you need, for example one per server in your network.

`maxBufferSize` is the largest message the client can receive, in bytes. Raise it if you send big messages.

::: warning Client messages arrive on a background thread
The client reads messages on a worker thread. Don't touch Unity or game objects directly in your handlers. Hop to the main thread first, for example with `NextTick(() => { ... })` in your plugin.
:::

If the connection fails, `StartClient` logs an error and still returns the client. Check `Socket?.State` is `WebSocketState.Open` before sending.

Unlike the server, the client needs a real `BridgeMessages` object. Passing `null` breaks message handling.

## Messages

Every message starts with a channel. Your `BridgeMessages` class has one method per channel:

| Channel | Handler | Meant for |
|---------|---------|-----------|
| `Channels.Rpc` | `OnRpc(BridgeRead read)` | Calling a function by ID, like Rust RPCs. |
| `Channels.Command` | `OnCommand(BridgeRead read)` | Running commands with arguments. |
| `Channels.Custom` | `OnCustom(BridgeRead read)` | Anything else you design. |
| anything else | `OnUnhandled(BridgeRead read)` | Messages with an unknown channel. |

The channels are only labels. Carbon doesn't run commands or RPCs for you. You decide what each handler does.

`read.Connection` tells you where the message came from:

- On the server, it is the `BridgeConnection` that sent it.
- On a client, it is `null`.

### Writing a message

```csharp
var write = BridgeWrite.Rent();
write.BridgeMessage(BridgeMessages.Channels.Rpc); // always first
write.Int32(123);          // your RPC ID
write.String("Manuela");
write.Float(43.7f);

await client.Send(write);       // from a client
// connection.Send(write);      // from the server, to one client

BridgeWrite.Return(ref write);
```

`BridgeWrite` and `BridgeRead` wrap Rust's `NetWrite` and `NetRead`, so you get the same methods: `Int32`, `UInt64`, `Float`, `String`, `Bool`, `Vector3` and so on.
Always read values in the same order you wrote them.

### Reading a message

```csharp
protected override void OnRpc(BridgeRead read)
{
    switch (read.Int32())
    {
        case 123:
            var name = read.String();
            var chance = read.Float();
            Logger.Log($"{name} has {chance}% chance of survival");
            break;
    }
}
```

The `read` object is returned to a pool after your handler finishes. Don't keep it. To keep it, override `ShouldPool` to return `false`.

### Replying from the server

```csharp
protected override void OnCustom(BridgeRead read)
{
    var text = read.String();

    if (read.Connection != null)
    {
        var reply = BridgeWrite.Rent();
        reply.BridgeMessage(BridgeMessages.Channels.Custom);
        reply.String($"Server got: {text}");
        read.Connection.Send(reply);
        BridgeWrite.Return(ref reply);
    }
}
```

To message every client, loop over `server.ConnectionsList` and call `Send` on each.

## Related

- [WebControlPanel](/owners/features/webcontrolpanel)
- [Vault](/devs/features/vault)
- [Async Shutdown](/devs/features/async-shutdown)
