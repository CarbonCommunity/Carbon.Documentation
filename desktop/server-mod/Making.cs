using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Ferrite;
using Ferrite.WorldGeneration;
using HarmonyLib;
using UnityEngine;
using Debug = Ferrite.Debug;

namespace MapTest;

/// <summary>One step of Rust's generator, as it was for this map.</summary>
/// <param name="Folders">What was there to choose from, before the plan.</param>
public record RuleReport(string Key, string Script, string Name, string Description, bool HasRun, double Seconds, Dictionary<string, double> Fields, Dictionary<string, string[]> Folders);
public record PrefabReport(float Count, int Priority, int? Tier, int? MinWorldSize);
/// <param name="At">Of its first object among all of the map's.</param>
public record PlacedReport(string Id, int At, int Count, float[] Position, float[] Rotation);
/// <param name="Unknown">Changes in the plan that this version of Rust has nothing for.</param>
public record MapReport(List<RuleReport> Rules, Dictionary<string, PrefabReport> Prefabs, List<PlacedReport> Placed, List<string> Unknown);

/// <summary>
/// Makes a map with Rust's own generator and the changes from the editor. Only when the app says where the plan is;
/// the server is ended as soon as the map is written.
/// </summary>
public static class Making
{
	private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
	private static readonly Dictionary<ProceduralComponent, Dictionary<string, string[]>> Folders = [];
	private static readonly Dictionary<ProceduralComponent, double> Times = [];
	private static readonly HashSet<string> Changed = [];
	private static ProceduralComponent[] _rules = [];
	private static string[] _keys = [];
	private static Stopwatch _time;
	/// <summary>The one that runs.</summary>
	private static int _current = -1;

	public static readonly string Folder = Environment.GetEnvironmentVariable("MAP_EDITOR_PLAN");
	public static bool IsOn => !string.IsNullOrEmpty(Folder);
	public static MapPlan Plan { get; private set; }
	public static readonly MapReport Report = new([], [], [], []);

	/// <summary>Before Rust starts with the map.</summary>
	public static void Prepare(WorldSetup setup)
	{
		Plan = MapPlan.Read(Folder);
		_rules = setup.GetComponentsInChildren<ProceduralComponent>(true);
		_keys = KeysOf(_rules);
		if (Plan.Config is { } config) ConVar.World.configString = config.GetRawText();
		foreach (var rule in _rules) if ((Plan.Without ?? []).Any(x => rule.GetType().Name.StartsWith(x, StringComparison.Ordinal))) rule.Mode = 0;
		foreach (var (key, change) in Plan.Rules ?? [])
		{
			var at = Array.IndexOf(_keys, key);
			if (at < 0)
			{
				Report.Unknown.Add(key);
				continue;
			}
			if (change.IsOff) _rules[at].Mode = 0;
			foreach (var (path, value) in change.Fields ?? []) if (!RuleFields.Set(_rules[at], path, value)) Report.Unknown.Add($"{key} {path}");
		}
		foreach (var custom in Plan.Customs ?? [])
		{
			Customs.Make(custom, Folder);
			if (Array.IndexOf(_keys, custom.Rule) < 0) Report.Unknown.Add(custom.Rule);
		}
		MapStages.StageStarted += OnStarted;
		MapStages.StageEnded += OnEnded;
	}

	/// <summary>What the editor calls them: the script and the name of its object, with a number when there are more. Only those that are on count, as the editor doesn't read the others.</summary>
	private static string[] KeysOf(ProceduralComponent[] rules)
	{
		var counts = new Dictionary<string, int>();
		return rules.Select(rule =>
		{
			var key = $"{rule.GetType().Name}/{rule.gameObject.name}";
			if (!rule.gameObject.activeSelf || !rule.enabled) return $"{key} (off)";
			counts[key] = counts.GetValueOrDefault(key) + 1;
			return counts[key] == 1 ? key : $"{key}#{counts[key]}";
		}).ToArray();
	}

	private static void OnStarted(int index, string description)
	{
		_current = index;
		_time = Stopwatch.StartNew();
		Talk.Say(new News("making", Text: description, Part: (double)index / _rules.Length));
	}

	private static void OnEnded(int index, string description)
	{
		Times[_rules[index]] = _time.Elapsed.TotalSeconds;
		_current = -1;
		if (LivePicture.Take(Folder)) Talk.Say(new News("making", Text: description, Part: (index + 1d) / _rules.Length, HasPicture: true));
	}

	/// <summary>What a rule gets to choose from in a folder.</summary>
	public static string[] Choose(string folder, string[] names, bool areRepeated)
	{
		if (_current < 0) return names;
		folder = folder.TrimEnd('/').ToLower();
		var rule = _rules[_current];
		if (!Folders.TryGetValue(rule, out var seen)) Folders[rule] = seen = [];
		var single = names.Distinct().ToArray();
		seen[folder] = single;

		var replaced = (Plan.Customs ?? []).Where(x => x.Rule == _keys[_current] && x.Replaces != null).Select(x => x.Replaces).ToHashSet();
		var all = new List<string>();
		foreach (var name in single)
		{
			var change = Plan.Prefabs?.GetValueOrDefault(name);
			if (replaced.Contains(name) || change is { IsOff: true }) continue;
			var count = areRepeated && change?.Count is { } wanted ? (int)Math.Ceiling(wanted) : names.Count(x => x == name);
			all.AddRange(Enumerable.Repeat(name, count));
		}
		foreach (var custom in Plan.Customs ?? [])
		{
			if (custom.Rule == _keys[_current] && Path.GetDirectoryName(custom.Path)!.Replace('\\', '/') == folder) all.AddRange(Enumerable.Repeat(custom.Path, areRepeated ? custom.Count : 1));
		}
		all.Sort(StringComparer.Ordinal);
		return [.. all];
	}

	/// <summary>The first time a rule looks at a prefab: notes what Rust has for it, and puts in what the plan has.</summary>
	public static void Change(string path, GameObject prefab)
	{
		if (_current < 0 || !prefab || !path.Contains("/autospawn/") || !Changed.Add(path)) return;
		var parameters = prefab.GetComponent<PrefabParameters>();
		var info = prefab.GetComponent<MonumentInfo>();
		Report.Prefabs[path] = new PrefabReport(parameters ? parameters.Count : 1, parameters ? (int)parameters.Priority : (int)PrefabPriority.Default, info ? (int)info.Tier : null, info ? info.MinWorldSize : null);
		if (Plan.Prefabs?.GetValueOrDefault(path) is not { } change) return;
		if (change.Priority is { } priority) (parameters ? parameters : prefab.AddComponent<PrefabParameters>()).Priority = (PrefabPriority)priority;
		if (!info) return;
		if (change.Tier is { } tier) info.Tier = (MonumentTier)tier;
		if (change.MinWorldSize is { } size) info.MinWorldSize = size;
	}

	/// <summary>Puts what an own monument is made of into the map.</summary>
	public static void Place(CustomPlace custom, Vector3 position, Quaternion rotation, Vector3 scale)
	{
		var prefabs = World.Serialization.world.prefabs;
		var at = rotation.eulerAngles;
		Report.Placed.Add(new PlacedReport(custom.Id, prefabs.Count, custom.Objects.Length, [position.x, position.y, position.z], [at.x, at.y, at.z]));
		foreach (var x in custom.Objects)
		{
			World.Serialization.AddPrefab(x.Category, x.Id, position + rotation * Vector3.Scale(scale, x.Position.ToVector()), rotation * Quaternion.Euler(x.Rotation.ToVector()), Vector3.Scale(scale, x.Scale.ToVector()));
		}
	}

	/// <summary>Puts the editor's land in the place of Rust's.</summary>
	public static bool UseLand()
	{
		if (Plan.Heights == null) return false;
		var bytes = File.ReadAllBytes(Path.Combine(Folder, Plan.Heights));
		var map = TerrainMeta.HeightMap;
		if (bytes.Length != map.Data.Length * 2) throw new InvalidDataException($"The land has {bytes.Length / 2} heights, and Rust wants {map.Data.Length}.");
		map.FromByteArray(bytes);
		return true;
	}

	public static void Finish(string file)
	{
		for (var i = 0; i < _rules.Length; i++)
		{
			var rule = _rules[i];
			Report.Rules.Add(new RuleReport(_keys[i], rule.GetType().Name, rule.gameObject.name, rule.Description, Times.ContainsKey(rule), Math.Round(Times.GetValueOrDefault(rule), 3), RuleFields.Read(rule), Folders.GetValueOrDefault(rule)));
		}
		File.WriteAllText(Path.Combine(Folder, "report.json"), JsonSerializer.Serialize(Report, Options));
		if (File.Exists(file)) Talk.Say(new News("made", Path.GetFullPath(file)));
		else Fail("Rust couldn’t write the map.");
	}

	public static void Fail(string problem) => Talk.Say(new News("broken", Problem: problem));
}

[HarmonyPatch(typeof(WorldSetup), nameof(WorldSetup.InitCoroutine))]
public static class WorldStarts
{
	public static bool Prepare() => Making.IsOn;

	public static void Prefix(WorldSetup __instance)
	{
		try
		{
			Making.Prepare(__instance);
		}
		catch (Exception ex)
		{
			Debug.LogError(ex);
			Making.Fail(ex.Message);
		}
	}
}

[HarmonyPatch(typeof(Prefab), "FindPrefabNames")]
public static class PrefabChoice
{
	public static bool Prepare() => Making.IsOn;
	public static void Postfix(string strPrefab, bool useProbabilities, ref string[] __result) => __result = Making.Choose(strPrefab, __result, useProbabilities);
}

[HarmonyPatch(typeof(GameManager), nameof(GameManager.FindPrefab), typeof(string))]
public static class PrefabFound
{
	public static bool Prepare() => Making.IsOn;

	public static bool Prefix(string strPrefab, ref GameObject __result)
	{
		if (Customs.Find(strPrefab) is not { } prefab) return true;
		__result = prefab;
		return false;
	}

	public static void Postfix(string strPrefab, GameObject __result)
	{
		if (Customs.PlaceOf(strPrefab) == null) Making.Change(strPrefab, __result);
	}
}

[HarmonyPatch(typeof(World), nameof(World.AddPrefab), typeof(string), typeof(Prefab), typeof(Vector3), typeof(Quaternion), typeof(Vector3))]
public static class PrefabPlaced
{
	private static readonly MethodInfo Spawn = AccessTools.DeclaredMethod(typeof(World), "SpawnPrefab");

	public static bool Prepare() => Making.IsOn;

	public static bool Prefix(string category, Prefab prefab, Vector3 position, Quaternion rotation, Vector3 scale)
	{
		LivePicture.NotePlace(prefab, position);
		if (Customs.PlaceOf(prefab.Name) is not { } custom) return true;
		Making.Place(custom, position, rotation, scale);
		// Fits the land to it, and tells what comes later that something is here.
		Spawn.Invoke(null, [category, prefab, position, rotation, scale]);
		return false;
	}
}

[HarmonyPatch(typeof(GenerateHeight), nameof(GenerateHeight.Process))]
public static class OwnLand
{
	public static bool Prepare() => Making.IsOn;

	public static bool Prefix()
	{
		try
		{
			return !Making.UseLand();
		}
		catch (Exception ex)
		{
			Making.Fail(ex.Message);
			return true;
		}
	}
}

[HarmonyPatch(typeof(WorldSerialization), nameof(WorldSerialization.Save), typeof(string))]
public static class WorldSaved
{
	public static bool Prepare() => Making.IsOn;
	public static void Postfix(string fileName) => Making.Finish(fileName);
}
