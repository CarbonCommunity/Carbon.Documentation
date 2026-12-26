using System;
using System.Collections;
using System.Reflection;
using Ferrite;
using HarmonyLib;
using Object = Ferrite.Object;

namespace MapTest;

/// <summary>
/// What Carbon does with a map: routes, wires, loot, NPCs, zones. It reads that by itself whenever Rust has loaded a map,
/// but only sets it up when the server starts, and never expects another map. So this forgets the old one and sets up
/// the new one. By name, as the mod also has to load without Carbon and with any version of it.
/// </summary>
public static class CarbonMap
{
	private static Type Extras => AccessTools.TypeByName("Carbon.Components.WorldExtras");
	private const BindingFlags Static = BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;

	/// <summary>Before the old map's entities go, or Carbon would bring them back.</summary>
	public static void Forget()
	{
		if (Extras is not { } extras) return;
		// Its zones, with their markers and NPCs.
		AccessTools.TypeByName("Carbon.Components.MapZones")?.GetMethod("Load", Static)?.Invoke(null, [null]);
		// What brings things back, walks NPCs and drives Bradleys.
		var runtime = AccessTools.TypeByName("Carbon.Community").GetProperty("Runtime", Static)!.GetValue(null);
		var holder = (GameObject)AccessTools.Property(runtime!.GetType(), "RuntimeObject").GetValue(runtime);
		foreach (var x in holder.GetComponents<MonoBehaviour>()) if (x.GetType().DeclaringType == extras) Object.Destroy(x);

		foreach (var field in extras.GetFields(Static))
		{
			if (field.IsLiteral || field.GetValue(null) is not { } value) continue;
			if (value is Component) field.SetValue(null, null);
			else if (value is IEnumerable and not string and not Array) value.GetType().GetMethod("Clear", Type.EmptyTypes)?.Invoke(value, null);
		}
		AccessTools.Property(extras, "Data").SetValue(null, null);
	}

	/// <summary>Once everything is there.</summary>
	public static void SetUp() => Extras?.GetMethod("Apply", Static)?.Invoke(null, null);
}
