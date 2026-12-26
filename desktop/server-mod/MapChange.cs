using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Ferrite;
using HarmonyLib;
using Network;
using ProtoBuf;
using Rust.Ai.Gen2.Nav;
using Debug = Ferrite.Debug;
using Object = Ferrite.Object;

namespace MapTest;

/// <summary>
/// Puts another map under the players without anyone having to join again. Rust can do all of it, just not at once:
/// unload a level and load the next (LevelManager), fill it (as Bootstrap.StartServer does), and have a player who is
/// connected load another map (as in ServerMgr.ChangeLevelFor).
/// </summary>
public static class MapChange
{
	private const string Level = "Procedural Map";

	public static bool IsRunning { get; private set; }

	public static void Start(Order order)
	{
		string checksum;
		uint size;
		try
		{
			// Before anything is gone. The players need both, and a file that can't be read ends here.
			var map = new WorldSerialization();
			map.Load(order.File);
			if (map.Version != WorldSerialization.CurrentVersion) throw new InvalidDataException($"This isn't a map for this server. It has version {map.Version}, and the server needs {WorldSerialization.CurrentVersion}.");
			(checksum, size) = (map.Checksum, map.world.size);
		}
		catch (Exception ex)
		{
			Talk.Say(new News("refused", order.Url, Problem: ex.Message));
			return;
		}
		IsRunning = true;
		ServerMgr.Instance.StartCoroutine(Watch(Change(order, checksum, size), order));
	}

	/// <summary>Takes the players somewhere on the same map.</summary>
	public static void Bring(float[] at)
	{
		foreach (var player in BasePlayer.activePlayerList.Where(x => x.IsConnected && !x.IsDead()).ToArray())
			Try(() =>
			{
				player.EnsureDismounted();
				player.SetParent(null, true);
				player.Teleport(PlaceFor(player, at));
			});
	}

	private static IEnumerator Change(Order order, string checksum, uint size)
	{
		var clock = Stopwatch.StartNew();
		Talk.Say(new News("changing", order.Url));

		var players = BasePlayer.activePlayerList.Where(x => x.IsConnected).ToArray();
		foreach (var connection in Net.sv.connections.Where(x => players.All(player => player.net.connection != x)).ToArray()) TurnAway(connection);
		foreach (var player in players) SendAway(player, order.Url, checksum, size);
		// These have nothing to do with the map, and Rust needs them for its players at all times.
		var managers = BaseNetworkable.serverEntities.OfType<BaseEntity>().Where(x => x is RelationshipManager or ClanManager or CommunityEntity).ToArray();
		var kept = players.Concat(managers).SelectMany(x => x.GetComponentsInChildren<BaseNetworkable>(true)).ToHashSet();
		foreach (var x in players.Concat(managers)) Object.DontDestroyOnLoad(x.gameObject);

		SetTimers(false);
		Rust.Application.isLoading = true;
		// A map that didn't come from the app isn't ours to remove.
		var oldFile = string.IsNullOrEmpty(World.Url) ? null : MapFile;

		Try(CarbonMap.Forget);
		yield return KillAllBut(kept);
		var oldWorld = new OldWorld();
		oldWorld.Leave();

		World.Url = ConVar.Server.levelurl = order.Url;
		World.Checksum = null;
		yield return LevelManager.LoadLevelAsync(Level);
		oldWorld.Free();
		yield return SingletonComponent<WorldSetup>.Instance.InitCoroutine();
		// Rust says in the log what went wrong, and goes on with an empty world.
		if (!World.Cached) throw new InvalidDataException("The server couldn't load the map.");
		yield return FillWorld(kept);

		Rust.Application.isLoading = false;
		SetTimers(true);
		Try(CarbonMap.SetUp);
		foreach (var player in players) if (player != null && player.IsConnected && !player.IsDead()) Try(() => Place(player, order.At));
		IsRunning = false;
		Waiting.LetIn();

		// All in this frame, as the next change may start in the one after it.
		if (oldFile != null && oldFile != MapFile) RemoveMap(oldFile);
		Resources.UnloadUnusedAssets();
		Talk.Say(new News("changed", order.Url, Math.Round(clock.Elapsed.TotalSeconds, 1), Memory));
	}

	/// <summary>Has everybody leave with a word about it. The app ends the server once it hears that.</summary>
	public static IEnumerator End()
	{
		foreach (var connection in Net.sv.connections.ToArray()) Net.sv.Kick(connection, "The map test is over.");
		// The players still have to get that.
		for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < 500;) yield return null;
		Talk.Say(new News("ended"));
	}

	/// <summary>For somebody who is still joining, and has the old map.</summary>
	public static void TurnAway(Connection connection) => Net.sv.Kick(connection, "The map is changing. Try again in a moment.");

	/// <summary>Shows the loading screen. The player's game says when it has the map, see Waiting.</summary>
	private static void SendAway(BasePlayer player, string url, string checksum, uint size)
	{
		player.EnsureDismounted();
		player.SetParent(null, true);
		player.SetPlayerFlag(BasePlayer.PlayerFlags.ReceivingSnapshot, true);
		player.StartSleeping();
		// Or the server counts the whole change as a fall.
		player.SetServerFall(false);
		player.net.SwitchGroup(BaseNetworkable.LimboNetworkGroup);
		player.net.connection.state = Connection.State.Welcoming;
		player.ClientRPC(RpcTarget.Player("CL_LoadMap", player), new LoadMap { level = Level, levelUrl = url, checksum = checksum, levelSize = size });
	}

	private static IEnumerator KillAllBut(HashSet<BaseNetworkable> kept)
	{
		// Some leave others behind, like stumps and dropped things.
		for (var i = 0; i < 5; i++)
		{
			var left = BaseNetworkable.serverEntities.OfType<BaseNetworkable>().Where(x => x != null && !x.IsDestroyed && !kept.Contains(x)).ToArray();
			if (left.Length == 0) break;
			foreach (var entity in left) if (entity != null && !entity.IsDestroyed) Try(() => entity.Kill());
			yield return null;
		}
	}

	/// <summary>The part of Bootstrap.StartServer and ServerMgr.Initialize that is about the world.</summary>
	private static IEnumerator FillWorld(HashSet<BaseNetworkable> kept)
	{
		var monuments = (List<MonumentInfo>)AccessTools.Field(typeof(TerrainPath), "Monuments").GetValue(TerrainMeta.Path);
		foreach (var monument in monuments) if (monument.HasNavmesh) yield return monument.GetMonumentNavMesh().UpdateNavMeshAndWait();
		if (World.SpawnedPrefabs.TryGetValue("Dungeon", out var tunnels)) Try(() => DungeonNavmesh.RegisterTunnelRegions(tunnels));
		if (World.SpawnedPrefabs.ContainsKey("DungeonBase")) Try(() => GenerateDungeonBase.SetupNavmesh());
		Try(() => GenerateDungeonBase.SetupAI());

		var spawns = SingletonComponent<SpawnHandler>.Instance;
		Try(() => spawns.UpdateDistributions());
		Try(() => SaveRestore.SpawnMapEntities(SaveRestore.FindMapEntities().Where(x => x != null && !kept.Contains(x) && x.net == null).ToList()));
		yield return null;
		Try(() => spawns.InitialSpawn());
		spawns.StartSpawnTick();
		Try(() => AccessTools.Method(typeof(ServerMgr), "CreateImportantEntities").Invoke(ServerMgr.Instance, null));
		Try(() => RustNavigation.Instance.RebuildDefaultNavmesh());
		Try(SaveRestore.InitializeEntityLinks);
		Try(SaveRestore.InitializeEntitySupports);
		Try(SaveRestore.InitializeEntityConditionals);
		Try(() => BaseGameMode.CreateGameMode());
	}

	private static void Place(BasePlayer player, float[] at)
	{
		player.MovePosition(PlaceFor(player, at));
		player.SetServerFall(true);
	}

	/// <summary>On the ground at that spot, or where the player is. On another map that may be nowhere.</summary>
	private static Vector3 PlaceFor(BasePlayer player, float[] at)
	{
		var place = at is [var x, var y, var z] ? new Vector3(x, y, z) : player.transform.position;
		if (Math.Abs(place.x) >= World.Size / 2f || Math.Abs(place.z) >= World.Size / 2f) return ServerMgr.FindSpawnPoint(player).pos;
		var ground = TerrainMeta.HeightMap.GetHeight(place);
		if (TransformUtil.GetGroundInfo(place + Vector3.up * 1.5f, out Vector3 floor, out _, 500f, Rust.Layers.Solid, player.transform) && floor.y >= ground - 0.5f) place = floor;
		else place.y = ground;
		if (place.y >= WaterSystem.OceanLevel) return place;
		// Whoever asked to be there can swim.
		return at == null ? ServerMgr.FindSpawnPoint(player).pos : place with { y = WaterSystem.OceanLevel };
	}

	/// <summary>Everything that Rust does later or again and again, like making players hungry.</summary>
	private static void SetTimers(bool isOn)
	{
		MonoBehaviour[] handlers = [SingletonComponent<InvokeHandler>.Instance, SingletonComponent<InvokeHandlerFixedTime>.Instance, SingletonComponent<InvokeHandlerUnscaledTime>.Instance];
		foreach (var handler in handlers) if (handler != null) handler.enabled = isOn;
	}

	/// <summary>The server's copy of the map before, and what it worked out about it. They are 50 MB each time.</summary>
	private static void RemoveMap(string file)
	{
		try
		{
			foreach (var x in Directory.GetFiles(Path.GetDirectoryName(file)!, Path.GetFileNameWithoutExtension(file) + "*")) File.Delete(x);
		}
		catch (IOException)
		{
			// Then it stays.
		}
	}

	private static string MapFile => Path.GetFullPath(Path.Combine(World.MapFolderName, World.MapFileName));

	private static long Memory
	{
		get
		{
			using var process = Process.GetCurrentProcess();
			return process.WorkingSet64 >> 20;
		}
	}

	/// <summary>One broken thing on a map shouldn't keep the rest from being there.</summary>
	private static void Try(Action action)
	{
		try
		{
			action();
		}
		catch (Exception ex)
		{
			Debug.LogException(ex);
		}
	}

	/// <summary>Runs a coroutine with all it waits for. Rust would only stop it when something goes wrong, and the server would never go on.</summary>
	private static IEnumerator Watch(IEnumerator work, Order order)
	{
		var stack = new Stack<IEnumerator>([work]);
		while (stack.TryPeek(out var current))
		{
			object wait = null;
			try
			{
				if (!current.MoveNext()) stack.Pop();
				else if (current.Current is IEnumerator inner and not CustomYieldInstruction) stack.Push(inner);
				else wait = current.Current;
			}
			catch (Exception ex)
			{
				Debug.LogException(ex);
				Talk.Say(new News("broken", order.Url, Problem: ex.Message));
				Rust.Application.Quit();
				yield break;
			}
			if (stack.Count > 0 && stack.Peek() == current) yield return wait;
		}
	}
}
