using System.Text.Json.Nodes;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Sync;

/// <summary>Reads commands and variables declared with attributes.</summary>
public static class Commands
{
	/// <param name="prefix">Added to names, like Carbon does for its core plugins.</param>
	public static IEnumerable<JsonObject> Of(TypeInfo type, string prefix = "")
	{
		foreach (var member in type.Members)
		{
			foreach (var attribute in member.AttributeLists.SelectMany(x => x.Attributes))
			{
				var kind = Source.AttributeName(attribute) switch
				{
					"ConsoleCommand" or "RConCommand" => "console",
					"ChatCommand" => "chat",
					"Command" => "both",
					"CommandVar" => "variable",
					"CarbonAutoVar" or "CarbonAutoModdedVar" => "auto",
					_ => null
				};

				if (kind == null || Source.Text(Source.Argument(attribute, 0, "name")) is not { } name)
				{
					continue;
				}

				var isAuto = kind == "auto";
				var help = Source.Text(Source.Argument(attribute, isAuto ? 2 : 1, "help"));

				var command = new JsonObject
				{
					["name"] = kind == "chat" ? name : prefix + name,
					["kind"] = kind,
					["help"] = help ?? Source.DocOf(member)?.Summary,
					["file"] = Source.FileOf(member),
					["line"] = Source.LineOf(member)
				};

				if (Source.Attribute(member, "AuthLevel") is { } level && Source.Argument(level, 0, "group") is LiteralExpressionSyntax { Token.Value: int auth })
				{
					command["auth"] = auth;
				}

				if (isAuto)
				{
					command["label"] = Source.Text(Source.Argument(attribute, 1, "displayName"));
					command["modded"] = Source.AttributeName(attribute) == "CarbonAutoModdedVar" || Source.Argument(attribute, -1, "forceModded")?.IsKind(SyntaxKind.TrueLiteralExpression) == true;
				}

				if (kind is "auto" or "variable")
				{
					command["type"] = member switch
					{
						FieldDeclarationSyntax field => field.Declaration.Type.ToString(),
						PropertyDeclarationSyntax property => property.Type.ToString(),
						_ => null
					};

					if (member is FieldDeclarationSyntax { Declaration.Variables: [{ Initializer.Value: { } value }] })
					{
						command["default"] = value.ToString();
					}
				}

				yield return command;
			}
		}

		// Registered by code instead of an attribute: cmd.AddConsoleCommand("name", ..., help: "...").
		foreach (var call in type.Parts.SelectMany(x => x.DescendantNodes()).OfType<InvocationExpressionSyntax>())
		{
			if (call.Expression is not MemberAccessExpressionSyntax { Name.Identifier.Text: "AddConsoleCommand" or "AddChatCommand" or "AddCommand" } access ||
			    call.FirstAncestorOrSelf<BaseTypeDeclarationSyntax>()?.Identifier.Text != type.Name ||
			    call.ArgumentList.Arguments.FirstOrDefault()?.Expression is not { } first || Source.Text(first) is not { } name || name.Contains('{'))
			{
				continue;
			}

			var isChat = access.Name.Identifier.Text == "AddChatCommand";
			ExpressionSyntax? Named(string argument) => call.ArgumentList.Arguments.FirstOrDefault(x => x.NameColon?.Name.Identifier.Text == argument)?.Expression;

			yield return new JsonObject
			{
				["name"] = isChat ? name : prefix + name,
				["kind"] = isChat ? "chat" : access.Name.Identifier.Text == "AddCommand" ? "both" : "console",
				["help"] = Source.Text(Named("help")),
				["file"] = Source.FileOf(call),
				["line"] = Source.LineOf(call),
				["auth"] = Named("authLevel") is LiteralExpressionSyntax { Token.Value: int auth } ? auth : null
			};
		}
	}
}
