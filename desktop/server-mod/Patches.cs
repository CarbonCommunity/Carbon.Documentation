using System.Collections.Generic;
using System.Reflection;
using HarmonyLib;
using Network;

namespace MapTest;

/// <summary>Rust makes one of these when it loads the mod.</summary>
public class Mod : IHarmonyModHooks
{
	public void OnLoaded(OnHarmonyModLoadedArgs args) => Talk.Listen();
	public void OnUnloaded(OnHarmonyModUnloadedArgs args) { }
}

[HarmonyPatch(typeof(ServerMgr), nameof(ServerMgr.OpenConnection))]
public static class ServerStarted
{
	public static void Postfix() => Talk.Say(new News("started", World.Url));
}

[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.PlayerInit))]
public static class PlayerJoined
{
	public static void Postfix() => Talk.Say(new News("joined"));
}

[HarmonyPatch(typeof(BasePlayer), nameof(BasePlayer.OnDisconnected))]
public static class PlayerLeft
{
	public static void Postfix() => Talk.Say(new News("left"));
}

/// <summary>Whoever tests a map wants to fly through it. Only this computer can reach the server.</summary>
[HarmonyPatch(typeof(ConnectionAuth), nameof(ConnectionAuth.OnNewConnection))]
public static class EverybodyIsOwner
{
	public static void Prefix(Connection connection) => ServerUsers.Set(connection.userid, ServerUsers.UserGroup.Owner, connection.username, "Map test");
}

/// <summary>
/// While the world is gone nothing may look at it: the terrain's memory is freed, and reading it ends the server.
/// Only the connections go on, or players would time out.
/// </summary>
[HarmonyPatch(typeof(ServerMgr), "Update")]
public static class ServerUpdate
{
	public static bool Prefix()
	{
		// Also in the middle of a change.
		if (Talk.IsOver()) ServerMgr.Instance.StartCoroutine(MapChange.End());
		if (!MapChange.IsRunning && Talk.Next() is { } order)
		{
			if (order.Url == null) MapChange.Bring(order.At);
			else MapChange.Start(order);
		}
		if (!MapChange.IsRunning) return true;
		Net.sv.Cycle();
		return false;
	}
}

[HarmonyPatch]
public static class OtherServerUpdates
{
	public static IEnumerable<MethodBase> TargetMethods() => [AccessTools.DeclaredMethod(typeof(ServerMgr), "LateUpdate"), AccessTools.DeclaredMethod(typeof(ServerMgr), "FixedUpdate")];
	public static bool Prefix() => !MapChange.IsRunning;
}

[HarmonyPatch(typeof(ServerMgr), nameof(ServerMgr.OnNetworkMessage))]
public static class PlayerMessages
{
	public static bool Prefix(Message packet)
	{
		if (!MapChange.IsRunning) return true;
		switch (packet.type)
		{
			case Message.Type.EAC:
			case Message.Type.DisconnectReason:
				return true;
			case Message.Type.Ready:
				Waiting.Add(packet);
				return false;
			case Message.Type.RequestUserInformation:
			case Message.Type.GiveUserInformation:
				MapChange.TurnAway(packet.connection);
				return false;
			default:
				return false;
		}
	}
}

/// <summary>Players that have the new map before the server does.</summary>
public static class Waiting
{
	private static readonly List<(Connection Connection, byte[] Data, long At)> Ready = [];

	public static void Add(Message packet)
	{
		// The message is used for something else after this.
		var (buffer, length) = packet.read.GetBuffer();
		Ready.RemoveAll(x => x.Connection == packet.connection);
		Ready.Add((packet.connection, buffer[..length], packet.read.Position));
	}

	public static void LetIn()
	{
		foreach (var (connection, data, at) in Ready)
		{
			if (!connection.active) continue;
			var read = Facepunch.Pool.Get<NetRead>();
			read.Start(connection, data);
			read.Position = at;
			var packet = Facepunch.Pool.Get<Message>();
			packet.type = Message.Type.Ready;
			packet.peer = Net.sv;
			packet.read = read;
			ServerMgr.Instance.OnNetworkMessage(packet);
			Facepunch.Pool.Free(ref packet);
			read.RemoveReference();
		}
		Ready.Clear();
	}
}

/// <summary>The next level resets the numbers entities get. Players keep theirs, so somebody else would get the same.</summary>
[HarmonyPatch(typeof(Server), nameof(Server.Reset))]
public static class EntityNumbers
{
	public static bool Prefix() => !MapChange.IsRunning;
}
