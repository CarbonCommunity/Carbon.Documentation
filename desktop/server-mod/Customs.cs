using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Ferrite;
using HarmonyLib;
using UnityEngine;

namespace MapTest;

/// <summary>Makes prefabs out of the editor's own monuments that Rust's rules can work with like with any other.</summary>
public static class Customs
{
	/// <summary>The prefab for Rust, by its path.</summary>
	private static readonly Dictionary<string, GameObject> Prefabs = [];
	private static readonly Dictionary<string, CustomPlace> Places = [];

	/// <summary>Rust leaves out those that aren't the prefab's own.</summary>
	private static readonly FieldInfo IsRoot = AccessTools.Field(typeof(DecorComponent), "isRoot");

	public static GameObject Find(string path) => path != null && Prefabs.TryGetValue(path, out var prefab) ? prefab : null;
	public static CustomPlace PlaceOf(string path) => path != null && Places.TryGetValue(path, out var place) ? place : null;

	public static void Make(CustomPlace place, string folder)
	{
		// Turned off, or Rust would take it for a monument that already stands somewhere. What it makes out of this is turned on.
		var prefab = new GameObject(place.Path);
		prefab.SetActive(false);
		Object.DontDestroyOnLoad(prefab);
		var info = prefab.AddComponent<MonumentInfo>();
		info.Tier = (MonumentTier)place.Tier;
		info.MinWorldSize = place.MinWorldSize;
		info.Bounds = new Bounds(place.Bounds[..3].ToVector(), place.Bounds[3..].ToVector() * 2);
		info.displayPhrase = new Translate.Phrase(place.Id, place.Id);
		var parameters = prefab.AddComponent<PrefabParameters>();
		parameters.Priority = (PrefabPriority)place.Priority;
		parameters.Count = place.Count;
		foreach (var link in place.Links)
		{
			var end = new GameObject("link");
			end.transform.SetParent(prefab.transform, false);
			end.transform.localPosition = link.At.ToVector();
			end.AddComponent<TerrainPathConnect>().Type = (InfrastructureType)link.Type;
		}

		// Rust keeps these away from the prefab, and finds them by its number.
		var id = StringPool.Add(place.Path);
		var rest = new GameObject($"{place.Path} rules");
		rest.SetActive(false);
		Object.DontDestroyOnLoad(rest);
		foreach (var anchor in place.Anchors)
		{
			var x = Add<TerrainAnchor>(rest, id, place.Path, anchor.At.ToVector());
			x.Extents = anchor.Extents;
			x.Offset = anchor.Offset;
		}
		IsRoot.SetValue(Add<DecorRotate>(rest, id, place.Path, Vector3.zero), true);
		// In the sea the ground is far below. Like the oil rigs it stands at the height of the water.
		if (place.Rule.StartsWith("PlaceMonumentsOffshore", System.StringComparison.Ordinal)) IsRoot.SetValue(Add<DecorSwim>(rest, id, place.Path, Vector3.zero), true);
		if (place.Land is { } land) SetLand(Add<Monument>(rest, id, place.Path, Vector3.zero), land, folder);
		Prefabs[place.Path] = prefab;
		Places[place.Path] = place;
	}

	private static T Add<T>(GameObject on, uint id, string name, Vector3 at) where T : PrefabAttribute
	{
		var x = on.AddComponent<T>();
		x.fullName = x.hierachyName = x.localName = name;
		x.prefabID = id;
		x.worldPosition = x.localPosition = at;
		x.worldRotation = x.localRotation = Quaternion.identity;
		x.worldForward = Vector3.forward;
		x.localScale = Vector3.one;
		x.prefabAttribute = PrefabAttribute.server;
		x.gameManager = GameManager.server;
		x.isServer = true;
		PrefabAttribute.server.Add(id, x);
		return x;
	}

	private static void SetLand(Monument on, CustomLand land, string folder)
	{
		on.size = land.Size.ToVector();
		on.extents = on.size / 2;
		on.offset = land.Offset.ToVector();
		on.Radius = land.Radius;
		on.Fade = land.Fade;
		on.SplatMask = (TerrainSplat.Enum)land.SplatMask;
		on.BiomeMask = (TerrainBiome.Enum)land.BiomeMask;
		on.TopologyMask = (TerrainTopology.Enum)land.TopologyMask;
		on.RemoveExistingTopology = land.RemovesTopology;
		on.AutoCliffSplat = land.CliffSplat;
		on.AutoCliffTopology = land.CliffTopology;
		on.HeightMap = true;
		on.AlphaMap = true;
		Texture2DRef Picture(string name) => land.Pictures.TryGetValue(name, out var x) ? ToRef(x, folder) : new Texture2DRef();
		on.heightmap = Picture("height");
		on.blendmap = Picture("blend");
		on.splatmap0 = Picture("splat0");
		on.splatmap1 = Picture("splat1");
		on.alphamap = Picture("alpha");
		on.biomemap = Picture("biome");
		on.topologymap = Picture("topology");
		on.watermap = new Texture2DRef();
	}

	private static Texture2DRef ToRef(CustomPicture picture, string folder)
	{
		var bytes = File.ReadAllBytes(Path.Combine(folder, picture.File));
		var pixels = new Color32[picture.Width * picture.Height];
		for (var i = 0; i < pixels.Length; i++) pixels[i] = new Color32(bytes[i * 4], bytes[i * 4 + 1], bytes[i * 4 + 2], bytes[i * 4 + 3]);
		var texture = new Texture2D(picture.Width, picture.Height, TextureFormat.RGBA32, false, true);
		texture.SetPixels32(pixels);
		texture.Apply();
		Object.DontDestroyOnLoad(texture);
		// Rust only looks for the file while it has no picture yet.
		var made = new Texture2DRef { guid = "map-editor" };
		AccessTools.Field(typeof(ResourceRef<Texture2D>), "_cachedObject").SetValue(made, texture);
		return made;
	}
}
