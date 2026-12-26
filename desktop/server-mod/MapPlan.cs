using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using Ferrite;
using UnityEngine;

namespace MapTest;

/// <summary>What a map is made of, instead of what Rust would do. The editor writes this, see `generate/plan.ts` and `model/rust-maker.ts`.</summary>
/// <param name="Config">Rust's own world settings: how much of each tier and biome.</param>
/// <param name="Without">Rules that don't run, by how the names of their scripts begin.</param>
/// <param name="Heights">A file with the land to use instead of Rust's own.</param>
public record MapPlan(Dictionary<string, RuleChange> Rules, Dictionary<string, PrefabChange> Prefabs, JsonElement? Config, string[] Without, CustomPlace[] Customs, string Heights)
{
	private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

	public static MapPlan Read(string folder) => JsonSerializer.Deserialize<MapPlan>(File.ReadAllText(Path.Combine(folder, "plan.json")), Options);
}

/// <param name="Fields">Numbers by where they are in the rule, like Filter.BiomeType or Side.0.Density.</param>
public record RuleChange(bool IsOff, Dictionary<string, double> Fields);

public record PrefabChange(bool IsOff, float? Count, int? Tier, int? Priority, int? MinWorldSize);

/// <summary>A monument that Rust doesn't have. For Rust it is a prefab without anything in it, and what is really there goes into the map in its place.</summary>
/// <param name="Path">A name of its own in the folder that the rule reads.</param>
/// <param name="Rule">The only rule that gets it.</param>
/// <param name="Replaces">The prefab it takes the place of.</param>
/// <param name="Bounds">The middle, then half the size.</param>
public record CustomPlace(string Id, string Path, string Rule, string Replaces, int Count, int Tier, int Priority, int MinWorldSize, float[] Bounds, CustomAnchor[] Anchors, CustomLink[] Links, CustomLand Land, CustomObject[] Objects);

public record CustomAnchor(float[] At, float Extents, float Offset);
public record CustomLink(float[] At, int Type);
/// <param name="Rotation">In degrees, as maps have it.</param>
public record CustomObject(uint Id, string Category, float[] Position, float[] Rotation, float[] Scale);

/// <summary>The land under it, in the pictures that Rust's own monuments have.</summary>
/// <param name="Pictures">Files with RGBA by which picture it is.</param>
public record CustomLand(float[] Size, float[] Offset, float Radius, float Fade, int SplatMask, int BiomeMask, int TopologyMask, bool RemovesTopology, bool CliffSplat, bool CliffTopology, Dictionary<string, CustomPicture> Pictures);
public record CustomPicture(string File, int Width, int Height);

public static class Numbers
{
	public static Vector3 ToVector(this float[] x) => new(x[0], x[1], x[2]);
}
