using System.Text.Json.Nodes;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Sync;

/// <summary>Reads every module: what it is, its settings, permissions, commands, hooks and public API.</summary>
public static class Modules
{
	public static JsonArray Read(Source source, Source minimal)
	{
		var settings = new Settings(source);
		var modules = new JsonArray();

		foreach (var type in source.Types.Where(IsModule).OrderBy(x => x.Name, StringComparer.Ordinal))
		{
			var name = Source.Text(Property(type, "Name")) ?? type.Name.Replace("Module", string.Empty);
			var arguments = type.Parts.OfType<ClassDeclarationSyntax>().SelectMany(x => x.BaseList?.Types.Select(t => t.Type) ?? []).Select(Unqualified).OfType<GenericNameSyntax>().First().TypeArgumentList.Arguments;
			var config = arguments[0].ToString() is "EmptyModuleConfig" ? null : source.Find(arguments[0].ToString(), type);
			var data = arguments[1].ToString() is "EmptyModuleData" ? null : source.Find(arguments[1].ToString(), type);
			var fields = config != null ? settings.Fields(config) : null;
			var isOptional = type.Assembly == "Carbon.Modules";
			var doc = type.Parts.Select(Source.DocOf).FirstOrDefault(x => x?.Summary != null);
			var main = type.Parts.FirstOrDefault(x => (x as TypeDeclarationSyntax)?.Members.OfType<PropertyDeclarationSyntax>().Any(p => p.Identifier.Text == "Name") == true) ?? type.Parts[0];

			modules.Add(new JsonObject
			{
				["name"] = name,
				["type"] = type.FullName,
				["slug"] = Slug(type.Name.Replace("Module", string.Empty)),
				["assembly"] = type.Assembly,
				["version"] = Version(type),
				["summary"] = doc?.Summary,
				["remarks"] = doc?.Remarks,
				["enabledByDefault"] = Flag(type, "EnabledByDefault"),
				["forceEnabled"] = Flag(type, "ForceEnabled"),
				["marksModded"] = Flag(type, "ForceModded"),
				["inMinimal"] = !isOptional && minimal.Types.FirstOrDefault(x => x.FullName == type.FullName) is { } trimmed && !Flag(trimmed, "ForceDisabled"),
				["configPath"] = $"carbon/modules/{name}/config.json",
				["dataPath"] = data != null ? $"carbon/modules/{name}/data.json" : null,
				["config"] = fields,
				["permissions"] = Permissions(type, fields),
				["commands"] = ModuleCommands(type, fields),
				["hooks"] = Hooks(type),
				["api"] = Api(type),
				["phrases"] = Phrases(type),
				["file"] = Source.FileOf(main),
				["line"] = Source.LineOf(main)
			});
		}

		return modules;
	}

	private static bool IsModule(TypeInfo type) =>
		type.Parts.OfType<ClassDeclarationSyntax>().Any(x => !x.Modifiers.Any(SyntaxKind.AbstractKeyword) && x.BaseList?.Types.Any(t => Unqualified(t.Type) is GenericNameSyntax { Identifier.Text: "CarbonModule" }) == true);

	private static TypeSyntax Unqualified(TypeSyntax type) => type is QualifiedNameSyntax qualified ? qualified.Right : type;

	private static ExpressionSyntax? Property(TypeInfo type, string name)
	{
		var property = type.Members.OfType<PropertyDeclarationSyntax>().FirstOrDefault(x => x.Identifier.Text == name);
		return property?.ExpressionBody?.Expression ?? property?.Initializer?.Value;
	}

	private static bool Flag(TypeInfo type, string name) => Property(type, name)?.IsKind(SyntaxKind.TrueLiteralExpression) == true;

	private static string? Version(TypeInfo type) =>
		Property(type, "Version") is BaseObjectCreationExpressionSyntax { ArgumentList.Arguments: { Count: 3 } parts } ? string.Join('.', parts) : null;

	private static string Slug(string name) => string.Concat(name.Select((x, i) => char.IsUpper(x) && i > 0 && (!char.IsUpper(name[i - 1]) || i + 1 < name.Length && char.IsLower(name[i + 1])) ? $"-{x}" : $"{x}")).ToLowerInvariant();

	/// <summary>Resolves <c>ConfigInstance.A.B</c> to the setting it reads.</summary>
	private static (string Path, JsonNode? Default)? Setting(ExpressionSyntax expression, JsonArray? fields)
	{
		var text = expression.ToString().Replace("Singleton.", string.Empty);

		if (fields == null || !text.StartsWith("ConfigInstance."))
		{
			return null;
		}

		var path = new List<string>();
		JsonObject? field = null;

		foreach (var part in text["ConfigInstance.".Length..].Split('.'))
		{
			field = fields?.OfType<JsonObject>().FirstOrDefault(x => (x["name"] ?? x["key"])!.ToString() == part);

			if (field == null)
			{
				return null;
			}

			path.Add(field["key"]!.ToString());
			fields = field["fields"] as JsonArray;
		}

		return (string.Join('.', path), field?["default"]?.DeepClone());
	}

	private static IEnumerable<InvocationExpressionSyntax> Calls(TypeInfo type, params string[] names) =>
		type.Parts.SelectMany(x => x.DescendantNodes()).OfType<InvocationExpressionSyntax>().Where(x => x.Expression is MemberAccessExpressionSyntax access && names.Contains(access.Name.Identifier.Text));

	private static JsonArray Permissions(TypeInfo type, JsonArray? fields)
	{
		var result = new Dictionary<string, JsonObject>();

		foreach (var call in Calls(type, "Register", "Allows"))
		{
			if (!call.Expression.ToString().StartsWith("AccessControl.") || call.ArgumentList.Arguments.Count < 2)
			{
				continue;
			}

			var argument = call.ArgumentList.Arguments[call.Expression.ToString().EndsWith(".Register") ? 0 : 1].Expression;

			if (argument is ConditionalAccessExpressionSyntax)
			{
				continue;
			}

			foreach (var item in Expanded(type, argument))
			{
				result.TryAdd(item, new JsonObject { ["name"] = item, ["setting"] = null });
			}

			var setting = Setting(argument, fields);
			var name = setting?.Default?.ToString() ?? Source.Text(argument) ?? Constant(type, argument);

			if (!string.IsNullOrEmpty(name) && !name.Contains('{'))
			{
				result.TryAdd(name, new JsonObject { ["name"] = name, ["setting"] = setting?.Path });
			}
		}

		return new JsonArray(result.OrderBy(x => x.Key, StringComparer.Ordinal).Select(x => (JsonNode)x.Value).ToArray());
	}

	/// <summary>Resolves <c>$"adminmodule.{Names[i]}"</c> to one permission for each item of the array.</summary>
	private static IEnumerable<string> Expanded(TypeInfo type, ExpressionSyntax expression)
	{
		if (expression is not InterpolatedStringExpressionSyntax { Contents: [InterpolatedStringTextSyntax prefix, InterpolationSyntax { Expression: ElementAccessExpressionSyntax { Expression: IdentifierNameSyntax list } }] })
		{
			yield break;
		}

		var value = type.Members.OfType<FieldDeclarationSyntax>().SelectMany(x => x.Declaration.Variables).FirstOrDefault(x => x.Identifier.Text == list.Identifier.Text)?.Initializer?.Value
			?? Property(type, list.Identifier.Text);

		foreach (var item in value?.DescendantNodesAndSelf().OfType<LiteralExpressionSyntax>() ?? [])
		{
			if (Source.Text(item) is { } text)
			{
				yield return prefix.TextToken.ValueText + text;
			}
		}
	}

	private static string? Constant(TypeInfo type, ExpressionSyntax expression) => expression is IdentifierNameSyntax name
		? Source.Text(type.Members.OfType<FieldDeclarationSyntax>().SelectMany(x => x.Declaration.Variables).FirstOrDefault(x => x.Identifier.Text == name.Identifier.Text)?.Initializer?.Value)
		: null;

	private static JsonArray ModuleCommands(TypeInfo type, JsonArray? fields)
	{
		var commands = Commands.Of(type).ToList();

		foreach (var call in Calls(type, "AddChatCommand", "AddConsoleCommand", "AddCommand"))
		{
			if (call.ArgumentList.Arguments.FirstOrDefault()?.Expression is not { } argument || Setting(argument, fields) is not { } setting)
			{
				continue;
			}

			var names = setting.Default is JsonArray list ? list.Select(x => x?.ToString()) : [setting.Default?.ToString()];

			foreach (var name in names.Where(x => !string.IsNullOrEmpty(x)))
			{
				commands.Add(new JsonObject
				{
					["name"] = name,
					["kind"] = ((MemberAccessExpressionSyntax)call.Expression).Name.Identifier.Text switch { "AddChatCommand" => "chat", "AddConsoleCommand" => "console", _ => "both" },
					["setting"] = setting.Path,
					["help"] = null,
					["file"] = Source.FileOf(call),
					["line"] = Source.LineOf(call)
				});
			}
		}

		return new JsonArray(commands.DistinctBy(x => $"{x["kind"]}{x["name"]}").ToArray<JsonNode>());
	}

	/// <summary>Methods Carbon may call as hooks. The site keeps the ones that are in the hook list.</summary>
	private static JsonArray Hooks(TypeInfo type) => new(type.Members.OfType<MethodDeclarationSyntax>()
		.Where(x => !x.Modifiers.Any(SyntaxKind.OverrideKeyword) && !x.Modifiers.Any(SyntaxKind.StaticKeyword) && (x.Identifier.Text.StartsWith("On") || x.Identifier.Text.StartsWith("Can") || x.Identifier.Text.StartsWith("I")))
		.Select(x => x.Identifier.Text).Distinct().Order(StringComparer.Ordinal).Select(x => (JsonNode)x).ToArray());

	private static JsonArray Api(TypeInfo type) => new(type.Members
		.Where(x => x.Modifiers.Any(SyntaxKind.PublicKeyword) && !x.Modifiers.Any(SyntaxKind.OverrideKeyword) && x is MethodDeclarationSyntax)
		.Select(x => (JsonNode)ApiReader.Member(x)!).ToArray());

	private static JsonObject? Phrases(TypeInfo type)
	{
		var method = type.Members.OfType<MethodDeclarationSyntax>().FirstOrDefault(x => x.Identifier.Text == "GetDefaultPhrases");
		var result = new JsonObject();

		foreach (var entry in method?.DescendantNodes().OfType<AssignmentExpressionSyntax>() ?? [])
		{
			if (entry.Left is ImplicitElementAccessSyntax access && Source.Text(access.ArgumentList.Arguments[0].Expression) is { } key && Source.Text(entry.Right) is { } value)
			{
				result.TryAdd(key, value);
			}
		}

		return result.Count > 0 ? result : null;
	}
}
