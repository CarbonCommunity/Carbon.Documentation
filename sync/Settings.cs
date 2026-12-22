using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Sync;

/// <summary>Reads config classes: their JSON keys, types, defaults and descriptions.</summary>
public sealed class Settings(Source source)
{
	private const int MaxDepth = 5;

	public JsonArray Fields(TypeInfo type, int depth = 0)
	{
		var fields = new JsonArray();

		foreach (var member in type.Members)
		{
			if (!member.Modifiers.Any(SyntaxKind.PublicKeyword) || member.Modifiers.Any(SyntaxKind.StaticKeyword) || member.Modifiers.Any(SyntaxKind.ConstKeyword) ||
			    Source.Attribute(member, "JsonIgnore", "JsonExtensionData") != null)
			{
				continue;
			}

			switch (member)
			{
				case FieldDeclarationSyntax field:
					foreach (var variable in field.Declaration.Variables)
					{
						fields.Add(Field(type, member, variable.Identifier.Text, field.Declaration.Type, variable.Initializer?.Value, false, depth));
					}
					break;

				case PropertyDeclarationSyntax property when property.ExplicitInterfaceSpecifier == null:
					var isReadOnly = property.AccessorList?.Accessors.All(x => x.IsKind(SyntaxKind.GetAccessorDeclaration)) ?? true;
					fields.Add(Field(type, member, property.Identifier.Text, property.Type, property.Initializer?.Value ?? property.ExpressionBody?.Expression, isReadOnly, depth));
					break;
			}
		}

		return fields;
	}

	private JsonObject Field(TypeInfo owner, MemberDeclarationSyntax member, string name, TypeSyntax type, ExpressionSyntax? value, bool isReadOnly, int depth)
	{
		var json = Source.Attribute(member, "JsonProperty");
		var key = json != null ? Source.Text(Source.Argument(json, 0, "propertyName")) ?? name : name;
		var result = new JsonObject { ["key"] = key, ["type"] = type.ToString() };

		if (key != name)
		{
			result["name"] = name;
		}

		if (Source.DocOf(member)?.Summary is { } summary)
		{
			result["summary"] = summary;
		}

		if (isReadOnly)
		{
			result["readOnly"] = true;
		}

		var declared = source.Find(type.ToString(), owner);

		if (declared?.Parts[0] is EnumDeclarationSyntax @enum)
		{
			result["options"] = new JsonArray(EnumValues(@enum).Select(x => (JsonNode)new JsonObject { ["name"] = x.Name, ["value"] = x.Value }).ToArray());
		}
		else if (declared != null && depth < MaxDepth && IsCreation(value))
		{
			var fields = Fields(declared, depth + 1);
			var instance = Value(value!, type, owner, depth) as JsonObject;

			// An initializer can override what the class declares.
			foreach (var field in fields.OfType<JsonObject>())
			{
				if (instance?[field["key"]!.ToString()] is { } @default)
				{
					field["default"] = @default.DeepClone();
				}
			}

			result["fields"] = fields;
			result["default"] = instance;
			return result;
		}

		if (value == null)
		{
			result["default"] = type.ToString() switch
			{
				"bool" => false,
				"int" or "uint" or "long" or "ulong" or "float" or "double" or "short" or "byte" => 0,
				_ => null
			};
		}
		else if (TryValue(value, type, owner, depth, out var @default))
		{
			result["default"] = @default;
		}
		else
		{
			// Only known at run time, like generated passwords.
			result["defaultCode"] = value.ToString();
		}

		return result;
	}

	public static IEnumerable<(string Name, long Value, EnumMemberDeclarationSyntax Node)> EnumValues(EnumDeclarationSyntax node)
	{
		var next = 0L;
		var known = new Dictionary<string, long>();

		foreach (var member in node.Members)
		{
			if (member.EqualsValue != null)
			{
				next = Evaluate(member.EqualsValue.Value, known) ?? next;
			}

			known[member.Identifier.Text] = next;
			yield return (member.Identifier.Text, next, member);
			next++;
		}

		static long? Evaluate(ExpressionSyntax expression, Dictionary<string, long> known) => expression switch
		{
			LiteralExpressionSyntax { Token.Value: IConvertible value } => Convert.ToInt64(value, CultureInfo.InvariantCulture),
			PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.UnaryMinusExpression } minus => -Evaluate(minus.Operand, known),
			ParenthesizedExpressionSyntax inner => Evaluate(inner.Expression, known),
			IdentifierNameSyntax name when known.TryGetValue(name.Identifier.Text, out var value) => value,
			BinaryExpressionSyntax { RawKind: (int)SyntaxKind.LeftShiftExpression } shift => Evaluate(shift.Left, known) << (int?)Evaluate(shift.Right, known),
			BinaryExpressionSyntax { RawKind: (int)SyntaxKind.BitwiseOrExpression } or => Evaluate(or.Left, known) | Evaluate(or.Right, known),
			_ => null
		};
	}

	private static bool IsCreation(ExpressionSyntax? value) => value is BaseObjectCreationExpressionSyntax;

	private JsonNode? Value(ExpressionSyntax value, TypeSyntax? type, TypeInfo owner, int depth) => TryValue(value, type, owner, depth, out var result) ? result : null;

	/// <summary>The JSON Newtonsoft writes for a default value, when it can be known from the source alone.</summary>
	private bool TryValue(ExpressionSyntax value, TypeSyntax? type, TypeInfo owner, int depth, out JsonNode? result)
	{
		result = null;

		switch (value)
		{
			case ParenthesizedExpressionSyntax inner:
				return TryValue(inner.Expression, type, owner, depth, out result);

			case LiteralExpressionSyntax literal:
				result = literal.Token.Value switch
				{
					string text => text,
					bool flag => flag,
					int number => number,
					long number => number,
					uint number => number,
					ulong number => number,
					float number => JsonNode.Parse(number.ToString("R", CultureInfo.InvariantCulture)),
					double number => JsonNode.Parse(number.ToString("R", CultureInfo.InvariantCulture)),
					_ => null
				};
				return true;

			case PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.UnaryMinusExpression } minus when TryValue(minus.Operand, type, owner, depth, out var operand) && operand != null:
				result = JsonNode.Parse("-" + operand.ToJsonString());
				return true;

			case MemberAccessExpressionSyntax { RawKind: (int)SyntaxKind.SimpleMemberAccessExpression } access:
				var qualified = access.ToString();

				if (qualified is "string.Empty" or "String.Empty")
				{
					result = string.Empty;
					return true;
				}

				if (source.Find(access.Expression.ToString(), owner)?.Parts[0] is EnumDeclarationSyntax @enum)
				{
					foreach (var item in EnumValues(@enum))
					{
						if (item.Name == access.Name.Identifier.Text)
						{
							result = item.Value;
							return true;
						}
					}
				}

				return KnownEnums.TryGetValue(qualified, out var known) && (result = known) != null;

			case IdentifierNameSyntax name:
				var constant = owner.Members.OfType<FieldDeclarationSyntax>().SelectMany(x => x.Declaration.Variables).FirstOrDefault(x => x.Identifier.Text == name.Identifier.Text);
				return constant?.Initializer != null && TryValue(constant.Initializer.Value, type, owner, depth, out result);

			case CollectionExpressionSyntax collection:
				return TryItems(collection.Elements.Select(x => (x as ExpressionElementSyntax)?.Expression), ElementType(type), owner, depth, out result);

			case ArrayCreationExpressionSyntax { Initializer: { } items } array:
				return TryItems(items.Expressions, array.Type.ElementType, owner, depth, out result);

			case ImplicitArrayCreationExpressionSyntax array:
				return TryItems(array.Initializer.Expressions, ElementType(type), owner, depth, out result);

			case BaseObjectCreationExpressionSyntax creation:
				return TryCreation(creation, creation is ObjectCreationExpressionSyntax { Type: var explicitType } ? explicitType : type, owner, depth, out result);

			default:
				return false;
		}
	}

	private bool TryItems(IEnumerable<ExpressionSyntax?> items, TypeSyntax? type, TypeInfo owner, int depth, out JsonNode? result)
	{
		var array = new JsonArray();
		result = array;

		foreach (var item in items)
		{
			if (item == null || !TryValue(item, type, owner, depth, out var value))
			{
				return false;
			}

			array.Add(value);
		}

		return true;
	}

	private bool TryCreation(BaseObjectCreationExpressionSyntax creation, TypeSyntax? type, TypeInfo owner, int depth, out JsonNode? result)
	{
		result = null;
		var name = type?.ToString() ?? string.Empty;

		if (name.Contains("Dictionary<"))
		{
			var map = new JsonObject();
			result = map;
			var valueType = (type as GenericNameSyntax)?.TypeArgumentList.Arguments.LastOrDefault();

			foreach (var entry in creation.Initializer?.Expressions ?? [])
			{
				var (key, item) = entry switch
				{
					AssignmentExpressionSyntax { Left: ImplicitElementAccessSyntax access } assignment => (access.ArgumentList.Arguments[0].Expression, assignment.Right),
					InitializerExpressionSyntax { Expressions.Count: 2 } pair => (pair.Expressions[0], pair.Expressions[1]),
					_ => ((ExpressionSyntax?)null, (ExpressionSyntax?)null)
				};

				if (key == null || item == null || !TryValue(item, valueType, owner, depth, out var itemValue))
				{
					return false;
				}

				// Newtonsoft writes enum keys by name.
				var entryKey = key is MemberAccessExpressionSyntax member ? member.Name.Identifier.Text : Source.Text(key) ?? key.ToString();
				map[entryKey] = itemValue;
			}

			return true;
		}

		if (name.Contains("List<") || name.Contains("HashSet<") || name.EndsWith("[]"))
		{
			return TryItems(creation.Initializer?.Expressions ?? [], ElementType(type), owner, depth, out result);
		}

		if (source.Find(name, owner) is not { } declared || depth >= MaxDepth || creation.ArgumentList?.Arguments.Count > 0)
		{
			return false;
		}

		var instance = new JsonObject();

		foreach (var field in Fields(declared, depth + 1).OfType<JsonObject>())
		{
			instance[field["key"]!.ToString()] = field["default"]?.DeepClone();
		}

		foreach (var assignment in creation.Initializer?.Expressions.OfType<AssignmentExpressionSyntax>() ?? [])
		{
			if (TryValue(assignment.Right, null, declared, depth + 1, out var value))
			{
				instance[assignment.Left.ToString()] = value;
			}
		}

		result = instance;
		return true;
	}

	private static TypeSyntax? ElementType(TypeSyntax? type) => type switch
	{
		ArrayTypeSyntax array => array.ElementType,
		GenericNameSyntax generic => generic.TypeArgumentList.Arguments.FirstOrDefault(),
		NullableTypeSyntax nullable => ElementType(nullable.ElementType),
		_ => null
	};

	/// <summary>Enums from .NET and Unity, whose source isn't in the repository.</summary>
	private static readonly Dictionary<string, int> KnownEnums = new()
	{
		["SearchOption.TopDirectoryOnly"] = 0,
		["SearchOption.AllDirectories"] = 1,
		["TextAnchor.UpperLeft"] = 0,
		["TextAnchor.UpperCenter"] = 1,
		["TextAnchor.UpperRight"] = 2,
		["TextAnchor.MiddleLeft"] = 3,
		["TextAnchor.MiddleCenter"] = 4,
		["TextAnchor.MiddleRight"] = 5,
		["TextAnchor.LowerLeft"] = 6,
		["TextAnchor.LowerCenter"] = 7,
		["TextAnchor.LowerRight"] = 8
	};
}
