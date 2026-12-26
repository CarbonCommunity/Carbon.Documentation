using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using Ferrite;
using HarmonyLib;
using UnityEngine;
using Debug = Ferrite.Debug;

namespace MapTest;

/// <summary>The world while Rust makes it, small enough to be drawn in the editor after every few steps.</summary>
/// <remarks>
/// A file with the length of some JSON as four bytes, that JSON, and then the land from south to north: heights as shorts with one more
/// along each side, eight bytes of grounds for each cell, five of biomes, and one for fresh water.
/// </remarks>
public static class LivePicture
{
	private const int Cells = 256;
	private const string Name = "live.bin";
	/// <summary>Rivers and lakes.</summary>
	private const int Fresh = (1 << 14) | (1 << 16);
	/// <summary>Not more often than this (ms), as each takes a moment.</summary>
	private const int Pause = 700;
	private static readonly List<Pin> Pins = [];
	private static readonly Stopwatch Since = Stopwatch.StartNew();

	private record Pin(float X, float Z, bool IsBig);
	private record About(uint Size, int Cells, int Objects, List<Pin> Pins, List<float[]> Lines);

	public static void NotePlace(Prefab prefab, Vector3 position)
	{
		if (!prefab.Object || prefab.Object.GetComponent<MonumentInfo>() is not { } info || !info) return;
		var reach = Math.Max(info.Bounds.extents.x, info.Bounds.extents.z);
		if (reach > 25) Pins.Add(new Pin(position.x, position.z, reach > 90));
	}

	/// <summary>Whether there is a new one.</summary>
	public static bool Take(string folder)
	{
		if (Since.ElapsedMilliseconds < Pause || !TerrainMeta.HeightMap || !TerrainMeta.SplatMap || !TerrainMeta.BiomeMap || !TerrainMeta.TopologyMap) return false;
		try
		{
			var path = TerrainMeta.Path;
			var lines = path ? new[] { "Roads", "Rails", "Rivers" }.SelectMany(x => AccessTools.Field(typeof(TerrainPath), x)?.GetValue(path) as List<PathList> ?? []).Select(x => x.Path?.Points).Where(x => x != null).Select(x => x.SelectMany(p => new[] { p.x, p.y, p.z }).ToArray()).ToList() : [];
			var about = JsonSerializer.SerializeToUtf8Bytes(new About(World.Size, Cells, World.Serialization.world.prefabs.Count, Pins, lines), new JsonSerializerOptions(JsonSerializerDefaults.Web));
			using var memory = new MemoryStream();
			using var writer = new BinaryWriter(memory);
			writer.Write(about.Length);
			writer.Write(about);
			for (var z = 0; z <= Cells; z++) for (var x = 0; x <= Cells; x++)
			{
				writer.Write((short)Math.Clamp((TerrainMeta.HeightMap.GetHeight((float)x / Cells, (float)z / Cells) + 500) / 1000 * 32766, 0, 32766));
			}
			var land = new byte[Cells * Cells * 14];
			for (var z = 0; z < Cells; z++) for (var x = 0; x < Cells; x++)
			{
				var (nx, nz, at) = ((x + 0.5f) / Cells, (z + 0.5f) / Cells, z * Cells + x);
				for (var i = 0; i < 8; i++) land[i * Cells * Cells + at] = (byte)(TerrainMeta.SplatMap.GetSplat(nx, nz, 1 << i) * 255);
				for (var i = 0; i < 5; i++) land[(8 + i) * Cells * Cells + at] = (byte)(TerrainMeta.BiomeMap.GetBiome(nx, nz, 1 << i) * 255);
				if ((TerrainMeta.TopologyMap.GetTopology(nx, nz) & Fresh) != 0) land[13 * Cells * Cells + at] = 1;
			}
			writer.Write(land);
			// Whoever reads it never gets a half one.
			var next = Path.Combine(folder, "live.next");
			File.WriteAllBytes(next, memory.ToArray());
			File.Move(next, Path.Combine(folder, Name), true);
		}
		catch (Exception ex)
		{
			// Only to look at: the map is made without it too.
			Debug.LogWarning($"No picture of the map: {ex.Message}");
			return false;
		}
		finally
		{
			Since.Restart();
		}
		return true;
	}
}
