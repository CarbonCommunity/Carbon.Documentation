using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

/*
 * Extra WebPanel RPCs used by the Control Panel's 3D map (https://carbonmod.gg/tools/control-panel).
 *
 * Drop it into your plugins folder on a server with the WebPanel enabled. It adds read-only RPCs that
 * hand the map viewer what the core RPCs don't: every terrain map at full resolution (height, splat,
 * biome, topology, water, alpha), the TerrainConfig the client tints and tiles terrain textures with,
 * the world's placed prefabs, a snapshot of trees and bushes, road / rail paths, and the time of day.
 *
 * Nothing here writes to the server. Large payloads are gzip-compressed off the main thread and cached,
 * since terrain maps don't change after the world has loaded.
 */
[Info("WebPanelMap", "Carbon Community", "1.0.0")]
[Description("Extra WebPanel RPCs for the Control Panel's 3D map viewer.")]
public class WebPanelMap : CarbonPlugin
{
	// Bumped whenever a payload layout changes, so the website can tell an outdated plugin apart.
	public const int ProtocolVersion = 1;

	public enum TerrainMapKind
	{
		Height = 0,
		Splat = 1,
		Biome = 2,
		Topology = 3,
		Water = 4,
		Alpha = 5,
	}

	private static readonly List<uint> Registered = new();
	private static readonly ConcurrentQueue<Action> MainThread = new();
	private static readonly Dictionary<TerrainMapKind, Task<CompressedMap>> MapCache = new();
	private static Task<byte[]> PrefabCache;
	private static Task<byte[]> ResourceCache;
	private static Task<byte[]> PathCache;
	private static float ResourceCacheTime;

	private const float ResourceCacheSeconds = 60f;

	private struct CompressedMap
	{
		public int Res;
		public int Channels;
		public int BytesPerElement;
		public int RawLength;
		public byte[] Data;
	}

	#region Lifecycle

	private void OnServerInitialized()
	{
		Register();
		timer.Every(0.05f, DrainMainThread);
		// Re-registers if the WebPanel ever rebuilds its RPC table (e.g. after a Carbon reload).
		timer.Every(10f, () =>
		{
			if (Registered.Count == 0 || !WebControlPanel.rpcs.ContainsKey(Registered[0]))
			{
				Register();
			}
		});
		// Warm the terrain map cache so the first viewer doesn't wait on compression.
		foreach (TerrainMapKind kind in Enum.GetValues(typeof(TerrainMapKind)))
		{
			GetMap(kind);
		}
	}

	private void Unload()
	{
		foreach (var id in Registered)
		{
			WebControlPanel.rpcs.Remove(id);
		}
		Registered.Clear();
		MapCache.Clear();
		PrefabCache = null;
		ResourceCache = null;
		PathCache = null;
		while (MainThread.TryDequeue(out _)) { }
	}

	private static void Register()
	{
		Registered.Clear();
		var methods = typeof(WebPanelMap).GetMethods(BindingFlags.Static | BindingFlags.NonPublic);
		foreach (var method in methods)
		{
			if (!method.Name.StartsWith("RPC_", StringComparison.Ordinal))
			{
				continue;
			}
			var call = new WebControlPanel.WebCall();
			call.Setup(method);
			call.Conditions = method.GetCustomAttributes<WebControlPanel.WebCall.Condition>().ToArray();
			WebControlPanel.rpcs[call.MethodId] = call;
			Registered.Add(call.MethodId);
		}
	}

	private static void DrainMainThread()
	{
		while (MainThread.TryDequeue(out var action))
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
	}

	#endregion

	#region RPCs

	/// <summary>
	/// Everything the viewer needs before it asks for the heavy data: world identity, terrain layout and
	/// map resolutions, the TerrainConfig splat definitions, monuments and the current time of day.
	/// </summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapView)]
	private static void RPC_MapWorldInfo(BridgeRead read)
	{
		var write = WebControlPanel.StartRpcResponse(nameof(RPC_MapWorldInfo));
		write.Int32(ProtocolVersion);

		write.String(World.Name ?? string.Empty);
		write.String(ConVar.Server.level ?? string.Empty);
		write.Bool(World.Procedural);
		write.Bool(!string.IsNullOrEmpty(World.Url));
		write.UInt32(World.Size);
		write.UInt32(World.Seed);

		WriteVector3(write, TerrainMeta.Position);
		WriteVector3(write, TerrainMeta.Size);
		write.Float(WaterSystem.OceanLevel);

		WriteMapLayout(write, TerrainMeta.HeightMap);
		WriteMapLayout(write, TerrainMeta.SplatMap);
		WriteMapLayout(write, TerrainMeta.BiomeMap);
		WriteMapLayout(write, TerrainMeta.TopologyMap);
		WriteMapLayout(write, TerrainMeta.WaterMap);
		WriteMapLayout(write, TerrainMeta.AlphaMap);

		var config = TerrainMeta.Config;
		write.Bool(config != null);
		if (config != null)
		{
			write.String(config.TextureArrayBundle ?? string.Empty);
			WriteResourceRefs(write, config.AlbedoArrays);
			WriteResourceRefs(write, config.NormalArrays);

			var splats = config.Splats ?? Array.Empty<TerrainConfig.SplatType>();
			write.Int32(splats.Length);
			foreach (var splat in splats)
			{
				write.String(splat.Name ?? string.Empty);
				WriteBiomeSplat(write, splat.AridColor, splat.AridOverlay);
				WriteBiomeSplat(write, splat.TemperateColor, splat.TemperateOverlay);
				WriteBiomeSplat(write, splat.TundraColor, splat.TundraOverlay);
				WriteBiomeSplat(write, splat.ArcticColor, splat.ArcticOverlay);
				WriteBiomeSplat(write, splat.JungleColor, splat.JungleOverlay);
				write.Float(splat.SplatTiling);
				write.Float(splat.UVMIXMult);
				write.Float(splat.UVMIXStart);
				write.Float(splat.UVMIXDist);
			}
		}

		var monuments = TerrainMeta.Path != null ? TerrainMeta.Path.Monuments : null;
		write.Int32(monuments?.Count ?? 0);
		if (monuments != null)
		{
			foreach (var monument in monuments)
			{
				var label = monument.displayPhrase != null ? monument.displayPhrase.english : null;
				write.String(string.IsNullOrEmpty(label) ? monument.name : label);
				write.String(monument.PrefabID != 0 ? StringPool.Get(monument.PrefabID) ?? string.Empty : string.Empty);
				WriteVector3(write, monument.transform.position);
				WriteQuaternion(write, monument.transform.rotation);
			}
		}

		WriteTime(write);
		WebControlPanel.SendRpcResponse(read.Connection, write);
	}

	/// <summary>
	/// One terrain map, gzip-compressed. Request: int kind (see <see cref="TerrainMapKind"/>).
	/// Response: int kind, int res, int channels, int bytesPerElement, int rawLength, int dataLength, bytes.
	/// Channels are laid out one after another ([channel][z][x]), matching TerrainMap's own storage.
	/// </summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapTerrain)]
	private static void RPC_MapTerrainData(BridgeRead read)
	{
		var kind = (TerrainMapKind)read.Int32();
		var task = GetMap(kind);
		var connection = read.Connection;
		var connectionId = connection.Id;

		task.ContinueWith(t => MainThread.Enqueue(() =>
		{
			if (connection.Id != connectionId)
			{
				return;
			}
			var map = t.Status == TaskStatus.RanToCompletion ? t.Result : default;
			var write = WebControlPanel.StartRpcResponse(nameof(RPC_MapTerrainData));
			write.Int32((int)kind);
			write.Int32(map.Res);
			write.Int32(map.Channels);
			write.Int32(map.BytesPerElement);
			write.Int32(map.RawLength);
			write.Int32(map.Data?.Length ?? 0);
			if (map.Data != null)
			{
				write.Bytes(map.Data);
			}
			WebControlPanel.SendRpcResponse(connection, write);
		}));
	}

	/// <summary>
	/// The world's placed prefabs (WorldData), gzip-compressed: int pathCount, string[] paths, then int count
	/// and per prefab: int pathIndex, string category, Vector3 position, Vector3 euler rotation, Vector3 scale.
	/// Empty on hand-built levels, whose content lives in the level scene instead.
	/// </summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapData)]
	private static void RPC_MapPrefabs(BridgeRead read)
	{
		PrefabCache ??= BuildPrefabs();
		SendCompressedBlob(read, nameof(RPC_MapPrefabs), PrefabCache);
	}

	/// <summary>
	/// A snapshot of trees and bushes (they're entities, so they aren't in WorldData). Same layout as
	/// <see cref="RPC_MapPrefabs"/> but with a quaternion rotation and no category. Refreshed at most once a minute.
	/// </summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapData)]
	private static void RPC_MapResources(BridgeRead read)
	{
		if (ResourceCache == null || Time.realtimeSinceStartup - ResourceCacheTime > ResourceCacheSeconds)
		{
			ResourceCache = BuildResources();
			ResourceCacheTime = Time.realtimeSinceStartup;
		}
		SendCompressedBlob(read, nameof(RPC_MapResources), ResourceCache);
	}

	/// <summary>
	/// Roads and rails (TerrainMeta.Path): each path's spline and the settings PathList.CreateMesh bends the
	/// client's segment meshes along it with. The width noise (PathList.GetRadius) is native, so it's sampled here.
	/// </summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapView)]
	private static void RPC_MapPaths(BridgeRead read)
	{
		PathCache ??= BuildPaths();
		SendCompressedBlob(read, nameof(RPC_MapPaths), PathCache);
	}

	/// <summary>Time of day and sun/moon directions, cheap enough to poll.</summary>
	[WebControlPanel.WebCall.Condition.Permission(WebControlPanel.PermissionTypes.MapView)]
	private static void RPC_MapTime(BridgeRead read)
	{
		var write = WebControlPanel.StartRpcResponse(nameof(RPC_MapTime));
		WriteTime(write);
		WebControlPanel.SendRpcResponse(read.Connection, write);
	}

	#endregion

	#region Data

	private static Task<CompressedMap> GetMap(TerrainMapKind kind)
	{
		if (MapCache.TryGetValue(kind, out var cached))
		{
			return cached;
		}

		// Copies are taken on the main thread (terrain maps live in NativeArrays); compression runs off it.
		TerrainMap map = kind switch
		{
			TerrainMapKind.Height => TerrainMeta.HeightMap,
			TerrainMapKind.Splat => TerrainMeta.SplatMap,
			TerrainMapKind.Biome => TerrainMeta.BiomeMap,
			TerrainMapKind.Topology => TerrainMeta.TopologyMap,
			TerrainMapKind.Water => TerrainMeta.WaterMap,
			TerrainMapKind.Alpha => TerrainMeta.AlphaMap,
			_ => null
		};

		var raw = GetRawMap(map, out var res, out var bytesPerElement);
		var task = raw == null
			? Task.FromResult(default(CompressedMap))
			: Task.Run(() =>
			{
				var channels = res > 0 ? raw.Length / bytesPerElement / (res * res) : 0;
				return new CompressedMap
				{
					Res = res,
					Channels = channels,
					BytesPerElement = bytesPerElement,
					RawLength = raw.Length,
					Data = Gzip(raw)
				};
			});
		MapCache[kind] = task;
		return task;
	}

	private static byte[] GetRawMap(TerrainMap map, out int res, out int bytesPerElement)
	{
		res = 0;
		bytesPerElement = 0;
		switch (map)
		{
			case TerrainMap<short> shorts:
				res = shorts.res;
				bytesPerElement = 2;
				return shorts.ToByteArray();
			case TerrainMap<byte> bytes:
				res = bytes.res;
				bytesPerElement = 1;
				return bytes.ToByteArray();
			case TerrainMap<int> ints:
				res = ints.res;
				bytesPerElement = 4;
				return ints.ToByteArray();
			default:
				return null;
		}
	}

	private static Task<byte[]> BuildPrefabs()
	{
		var prefabs = World.Serialization?.world?.prefabs;
		if (prefabs == null || prefabs.Count == 0)
		{
			return Task.FromResult(Gzip(new byte[8]));
		}

		var paths = new List<string>();
		var pathIndex = new Dictionary<uint, int>();
		var entries = new (int path, string category, Vector3 position, Vector3 rotation, Vector3 scale)[prefabs.Count];
		for (int i = 0; i < prefabs.Count; i++)
		{
			var prefab = prefabs[i];
			if (!pathIndex.TryGetValue(prefab.id, out var index))
			{
				index = paths.Count;
				pathIndex[prefab.id] = index;
				paths.Add(StringPool.Get(prefab.id) ?? string.Empty);
			}
			entries[i] = (index, prefab.category ?? string.Empty, prefab.position, prefab.rotation, prefab.scale);
		}

		return Task.Run(() =>
		{
			using var stream = new MemoryStream();
			using var writer = new BinaryWriter(stream);
			WritePathTable(writer, paths);
			writer.Write(entries.Length);
			foreach (var entry in entries)
			{
				writer.Write(entry.path);
				WriteString(writer, entry.category);
				WriteVector3(writer, entry.position);
				WriteVector3(writer, entry.rotation);
				WriteVector3(writer, entry.scale);
			}
			writer.Flush();
			return Gzip(stream.ToArray());
		});
	}

	private static Task<byte[]> BuildResources()
	{
		var paths = new List<string>();
		var pathIndex = new Dictionary<uint, int>();
		var entries = new List<(int path, Vector3 position, Quaternion rotation, Vector3 scale)>();
		foreach (var networkable in BaseNetworkable.serverEntities)
		{
			if (networkable is not (TreeEntity or BushEntity) || networkable.IsDestroyed)
			{
				continue;
			}
			var prefabId = networkable.prefabID;
			if (!pathIndex.TryGetValue(prefabId, out var index))
			{
				index = paths.Count;
				pathIndex[prefabId] = index;
				paths.Add(StringPool.Get(prefabId) ?? string.Empty);
			}
			var transform = networkable.transform;
			entries.Add((index, transform.position, transform.rotation, transform.localScale));
		}

		return Task.Run(() =>
		{
			using var stream = new MemoryStream();
			using var writer = new BinaryWriter(stream);
			WritePathTable(writer, paths);
			writer.Write(entries.Count);
			foreach (var entry in entries)
			{
				writer.Write(entry.path);
				WriteVector3(writer, entry.position);
				writer.Write(entry.rotation.x);
				writer.Write(entry.rotation.y);
				writer.Write(entry.rotation.z);
				writer.Write(entry.rotation.w);
				WriteVector3(writer, entry.scale);
			}
			writer.Flush();
			return Gzip(stream.ToArray());
		});
	}

	private const float PathRadiusStep = 2f;

	private static Task<byte[]> BuildPaths()
	{
		var paths = new List<(PathList list, int kind)>();
		var meta = TerrainMeta.Path;
		if (meta != null)
		{
			if (meta.Roads != null)
			{
				paths.AddRange(meta.Roads.Select(x => (x, 0)));
			}
			if (meta.Rails != null)
			{
				paths.AddRange(meta.Rails.Select(x => (x, 1)));
			}
		}

		// Everything is read here, on the main thread; only the writing and compression run on a worker.
		var entries = new List<(string name, int kind, int hierarchy, float width, float randomScale, float meshOffset, float terrainOffset, bool spline, bool circular, bool start, bool end, int minIndex, int maxIndex, float length, Vector3[] points, Vector3[] tangents, float[] radii)>();
		foreach (var (list, kind) in paths)
		{
			var path = list?.Path;
			if (path?.Points == null || path.Points.Length < 2)
			{
				continue;
			}
			var points = (Vector3[])path.Points.Clone();
			var tangents = path.Tangents != null && path.Tangents.Length == points.Length ? (Vector3[])path.Tangents.Clone() : new Vector3[points.Length];
			var length = path.Length;
			var radii = new float[Mathf.Max(2, Mathf.CeilToInt(length / PathRadiusStep) + 1)];
			for (int i = 0; i < radii.Length; i++)
			{
				radii[i] = PathList.GetRadius(Mathf.Min(i * PathRadiusStep, length), length, list.Width * 0.5f, list.RandomScale, false);
			}
			entries.Add((list.Name ?? string.Empty, kind, list.Hierarchy, list.Width, list.RandomScale, list.MeshOffset, list.TerrainOffset, list.Spline, path.Circular, list.Start, list.End, path.MinIndex, path.MaxIndex, length, points, tangents, radii));
		}

		return Task.Run(() =>
		{
			using var stream = new MemoryStream();
			using var writer = new BinaryWriter(stream);
			writer.Write(entries.Count);
			foreach (var e in entries)
			{
				WriteString(writer, e.name);
				writer.Write(e.kind);
				writer.Write(e.hierarchy);
				writer.Write(e.width);
				writer.Write(e.randomScale);
				writer.Write(e.meshOffset);
				writer.Write(e.terrainOffset);
				writer.Write((byte)((e.spline ? 1 : 0) | (e.circular ? 2 : 0) | (e.start ? 4 : 0) | (e.end ? 8 : 0)));
				writer.Write(e.minIndex);
				writer.Write(e.maxIndex);
				writer.Write(e.length);
				writer.Write(e.points.Length);
				foreach (var point in e.points)
				{
					WriteVector3(writer, point);
				}
				foreach (var tangent in e.tangents)
				{
					WriteVector3(writer, tangent);
				}
				writer.Write(PathRadiusStep);
				writer.Write(e.radii.Length);
				foreach (var radius in e.radii)
				{
					writer.Write(radius);
				}
			}
			writer.Flush();
			return Gzip(stream.ToArray());
		});
	}

	private static void SendCompressedBlob(BridgeRead read, string rpc, Task<byte[]> task)
	{
		var connection = read.Connection;
		var connectionId = connection.Id;
		task.ContinueWith(t => MainThread.Enqueue(() =>
		{
			if (connection.Id != connectionId)
			{
				return;
			}
			var data = t.Status == TaskStatus.RanToCompletion ? t.Result : null;
			var write = WebControlPanel.StartRpcResponse(rpc);
			write.Int32(data?.Length ?? 0);
			if (data != null)
			{
				write.Bytes(data);
			}
			WebControlPanel.SendRpcResponse(connection, write);
		}));
	}

	#endregion

	#region Serialization helpers

	private static void WriteTime(BridgeWrite write)
	{
		var sky = TOD_Sky.Instance;
		write.Bool(sky != null);
		if (sky == null)
		{
			return;
		}
		write.Float(sky.Cycle.Hour);
		write.Int32(sky.Cycle.Day);
		write.Int32(sky.Cycle.Month);
		write.Int32(sky.Cycle.Year);
		write.Bool(sky.IsDay);
		WriteVector3(write, sky.SunDirection);
		WriteVector3(write, sky.MoonDirection);
	}

	private static void WriteMapLayout(BridgeWrite write, TerrainMap map)
	{
		write.Int32(map != null ? map.res : 0);
	}

	private static void WriteResourceRefs(BridgeWrite write, DynamicResourceRef<Texture>[] refs)
	{
		write.Int32(refs?.Length ?? 0);
		if (refs == null)
		{
			return;
		}
		foreach (var resource in refs)
		{
			write.String(resource?.Path ?? string.Empty);
		}
	}

	private static void WriteBiomeSplat(BridgeWrite write, Color color, TerrainConfig.SplatOverlay overlay)
	{
		WriteColor(write, color);
		overlay ??= new TerrainConfig.SplatOverlay();
		WriteColor(write, overlay.Color);
		write.Float(overlay.Smoothness);
		write.Float(overlay.NormalIntensity);
		write.Float(overlay.BlendFactor);
		write.Float(overlay.BlendFalloff);
	}

	private static void WriteColor(BridgeWrite write, Color color)
	{
		write.Float(color.r);
		write.Float(color.g);
		write.Float(color.b);
		write.Float(color.a);
	}

	private static void WriteVector3(BridgeWrite write, Vector3 value)
	{
		write.Float(value.x);
		write.Float(value.y);
		write.Float(value.z);
	}

	private static void WriteQuaternion(BridgeWrite write, Quaternion value)
	{
		write.Float(value.x);
		write.Float(value.y);
		write.Float(value.z);
		write.Float(value.w);
	}

	private static void WritePathTable(BinaryWriter writer, List<string> paths)
	{
		writer.Write(paths.Count);
		foreach (var path in paths)
		{
			WriteString(writer, path);
		}
	}

	private static void WriteString(BinaryWriter writer, string value)
	{
		var bytes = System.Text.Encoding.UTF8.GetBytes(value ?? string.Empty);
		writer.Write(bytes.Length);
		writer.Write(bytes);
	}

	private static void WriteVector3(BinaryWriter writer, Vector3 value)
	{
		writer.Write(value.x);
		writer.Write(value.y);
		writer.Write(value.z);
	}

	private static byte[] Gzip(byte[] data)
	{
		using var output = new MemoryStream();
		using (var gzip = new GZipStream(output, System.IO.Compression.CompressionLevel.Fastest))
		{
			gzip.Write(data, 0, data.Length);
		}
		return output.ToArray();
	}

	#endregion
}
