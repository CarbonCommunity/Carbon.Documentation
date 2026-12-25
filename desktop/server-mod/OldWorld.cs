using System;
using System.Collections.Generic;
using System.Linq;
using Ferrite;
using HarmonyLib;
using Rust.Ai.Gen2.Nav;
using Object = Ferrite.Object;

namespace MapTest;

/// <summary>
/// Lets go of a map that is about to be replaced. Rust expects to end together with its map, so some things would still
/// use the old one, and others would keep about 1 GB of it in memory every time.
/// </summary>
public class OldWorld
{
	/// <summary>Models without a name that Rust came with. All others are made for a map, like roads and rivers.</summary>
	private static HashSet<Mesh> _rustMeshes = [];

	private readonly TerrainData _terrain = TerrainMeta.TerrainData;
	private readonly SpawnHandler _spawns = SingletonComponent<SpawnHandler>.Instance;

	/// <summary>Before the level is unloaded, and after its entities are gone.</summary>
	public void Leave()
	{
		TrainTrackSpline.SidingSplines.Clear();
		foreach (var queue in new[] { AIThinkManager._processQueue, AIThinkManager._removalQueue, AIThinkManager._animalProcessQueue, AIThinkManager._animalremovalQueue, AIThinkManager._petProcessQueue, AIThinkManager._petRemovalQueue }) queue.Clear();
		RustNavigation.Instance.ClearTunnelRegions();
		RustNavigation.Instance.ResetTileBuilder();
	}

	/// <summary>After the level is unloaded, and before the next world is made.</summary>
	public void Free()
	{
		DropTimers(SingletonComponent<InvokeHandler>.Instance, InvokeHandler.CancelInvoke);
		DropTimers(SingletonComponent<InvokeHandlerFixedTime>.Instance, InvokeHandlerFixedTime.CancelInvoke);
		DropTimers(SingletonComponent<InvokeHandlerUnscaledTime>.Instance, InvokeHandlerUnscaledTime.CancelInvoke);

		Object.Destroy(_terrain);
		// Its routines hold on to it until they would have gone on, which takes a minute or more.
		AccessTools.Field(typeof(SpawnHandler), "SpawnDistributions").SetValue(_spawns, null);

		foreach (var mesh in UnnamedMeshes()) if (!_rustMeshes.Contains(mesh)) Object.DestroyImmediate(mesh);
		foreach (var (id, data) in MeshCache.dictionary) if (data.mesh == null) MeshCache.dictionary.TryRemove(id, out _);
	}

	/// <summary>
	/// Rust looks for timers of destroyed objects bit by bit, and until then they keep the whole map. It never finds those
	/// that somebody else runs for them: Bradley's would send it to a place on the old map.
	/// </summary>
	private static void DropTimers<T>(InvokeHandlerBase<T> handler, Action<Behaviour, Action> cancel) where T : MonoBehaviour
	{
		if (handler == null) return;
		var old = new List<InvokeAction>();
		handler.ForEach(x =>
		{
			if (x.sender == null || (x.action.Target is Object target && target == null)) old.Add(x);
		});
		foreach (var x in old) cancel(x.sender, x.action);
	}

	private static IEnumerable<Mesh> UnnamedMeshes() => Resources.FindObjectsOfTypeAll<Mesh>().Where(x => string.IsNullOrEmpty(x.name));

	[HarmonyPatch(typeof(WorldSetup), nameof(WorldSetup.InitCoroutine))]
	private static class BeforeNewWorld
	{
		public static void Prefix() => _rustMeshes = UnnamedMeshes().ToHashSet();
	}
}
