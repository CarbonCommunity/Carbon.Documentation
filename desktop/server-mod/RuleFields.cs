using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using Ferrite;

namespace MapTest;

/// <summary>The settings of a rule by name, as the editor reads them out of the game's files. The same names there and here.</summary>
public static class RuleFields
{
	private static bool IsNumber(Type type) => type.IsEnum || type == typeof(bool) || type == typeof(int) || type == typeof(float);
	/// <summary>Settings within settings, but nothing of the engine.</summary>
	private static bool IsGroup(Type type) => type.IsClass && type.Assembly == typeof(ProceduralComponent).Assembly && !typeof(Ferrite.Object).IsAssignableFrom(type);
	private static IEnumerable<FieldInfo> FieldsOf(Type type) => type.GetFields(BindingFlags.Instance | BindingFlags.Public).Where(x => !x.IsNotSerialized);

	public static Dictionary<string, double> Read(object from)
	{
		var all = new Dictionary<string, double>();
		Collect(from, "", all, 0);
		return all;
	}

	private static void Collect(object from, string at, Dictionary<string, double> all, int depth)
	{
		if (from == null || depth > 4) return;
		if (from is IList list)
		{
			for (var i = 0; i < list.Count; i++) if (list[i] is { } item && IsGroup(item.GetType())) Collect(item, $"{at}{i}.", all, depth + 1);
			return;
		}
		foreach (var field in FieldsOf(from.GetType()))
		{
			var value = field.GetValue(from);
			if (value is LayerMask) continue;
			if (IsNumber(field.FieldType)) all[at + field.Name] = field.FieldType.IsEnum ? Convert.ToInt32(value) : Convert.ToDouble(value, CultureInfo.InvariantCulture);
			else if (value is IList || IsGroup(field.FieldType)) Collect(value, $"{at}{field.Name}.", all, depth + 1);
		}
	}

	/// <summary>Whether there is such a setting. Another version of Rust may not have it.</summary>
	public static bool Set(object on, string path, double value)
	{
		var parts = path.Split('.');
		foreach (var part in parts[..^1])
		{
			if (on is IList list) on = int.TryParse(part, out var i) && i < list.Count ? list[i] : null;
			else on = on?.GetType().GetField(part)?.GetValue(on);
		}
		if (on?.GetType().GetField(parts[^1]) is not { } field || !IsNumber(field.FieldType)) return false;
		var type = field.FieldType;
		field.SetValue(on, type.IsEnum ? Enum.ToObject(type, (int)value) : type == typeof(bool) ? value != 0 : type == typeof(int) ? (int)Math.Round(value) : (object)(float)value);
		return true;
	}
}
