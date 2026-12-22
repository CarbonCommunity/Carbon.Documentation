using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Sync;

/// <summary>Reads every public type and member, with its XML documentation.</summary>
public static partial class ApiReader
{
	/// <summary>Projects whose public types are meant to be used, by plugins or by packages.</summary>
	private static readonly string[] Assemblies = ["Carbon.SDK", "Carbon.Common", "Carbon.Oxide", "Carbon.Modules", "Carbon.Test"];

	public static JsonArray Read(Source source)
	{
		var result = new JsonArray();
		var slugs = new HashSet<string>();

		foreach (var type in source.Types.Where(x => Assemblies.Contains(x.Assembly) && IsPublic(x)).OrderBy(x => x.FullName, StringComparer.Ordinal))
		{
			var doc = type.Parts.Select(Source.DocOf).FirstOrDefault(x => x?.Summary != null) ?? type.Parts.Select(Source.DocOf).FirstOrDefault(x => x != null);
			var main = type.Parts.OrderByDescending(x => x.BaseList != null).ThenByDescending(x => x.Span.Length).First();
			var slug = SlugCharacters().Replace(type.FullName, "-").Trim('-').ToLowerInvariant();

			while (!slugs.Add(slug))
			{
				slug += "-" + type.Assembly.Split('.')[^1].ToLowerInvariant();
			}

			var isInterface = main is InterfaceDeclarationSyntax;
			var members = main is EnumDeclarationSyntax @enum
				? Settings.EnumValues(@enum).Select(x => new JsonObject { ["kind"] = "value", ["name"] = x.Name, ["signature"] = $"{x.Name} = {x.Value}", ["summary"] = Source.DocOf(x.Node)?.Summary, ["line"] = Source.LineOf(x.Node) })
				: type.Members.Where(x => IsVisible(x, isInterface)).SelectMany(Expand).Select(Member).OfType<JsonObject>();

			result.Add(Clean(new JsonObject
			{
				["slug"] = slug,
				["name"] = type.Path,
				["namespace"] = type.Namespace,
				["assembly"] = type.Assembly,
				["kind"] = main switch
				{
					InterfaceDeclarationSyntax => "interface",
					EnumDeclarationSyntax => "enum",
					StructDeclarationSyntax => "struct",
					RecordDeclarationSyntax => "record",
					ClassDeclarationSyntax when type.Bases.Any(x => x.EndsWith("Attribute")) => "attribute",
					_ => "class"
				},
				["declaration"] = Declaration(type, main),
				["bases"] = new JsonArray(type.Bases.Select(x => (JsonNode)x).ToArray()),
				["summary"] = doc?.Summary,
				["remarks"] = doc?.Remarks,
				["example"] = doc?.Example,
				["obsolete"] = Obsolete(main),
				["file"] = Source.FileOf(main),
				["line"] = Source.LineOf(main),
				["members"] = new JsonArray(members.ToArray<JsonNode>())
			}));
		}

		return result;
	}

	private static bool IsPublic(TypeInfo type) => type.Parts.Any(x => x.Modifiers.Any(SyntaxKind.PublicKeyword)) &&
		type.Parts[0].Ancestors().OfType<BaseTypeDeclarationSyntax>().All(x => x.Modifiers.Any(SyntaxKind.PublicKeyword) || x.Modifiers.Any(SyntaxKind.PartialKeyword));

	private static bool IsVisible(MemberDeclarationSyntax member, bool isInterface) => member is not BaseTypeDeclarationSyntax &&
		(isInterface || member.Modifiers.Any(SyntaxKind.PublicKeyword) || member.Modifiers.Any(SyntaxKind.ProtectedKeyword) && !member.Modifiers.Any(SyntaxKind.PrivateKeyword));

	/// <summary>One field declaration can declare several fields.</summary>
	private static IEnumerable<MemberDeclarationSyntax> Expand(MemberDeclarationSyntax member) => member is FieldDeclarationSyntax { Declaration.Variables.Count: > 1 } field
		? field.Declaration.Variables.Select(x => field.WithDeclaration(field.Declaration.WithVariables(SyntaxFactory.SingletonSeparatedList(x))))
		: [member];

	public static JsonObject? Member(MemberDeclarationSyntax member)
	{
		var (kind, name) = member switch
		{
			ConstructorDeclarationSyntax x => ("constructor", x.Identifier.Text),
			MethodDeclarationSyntax x => ("method", x.Identifier.Text),
			PropertyDeclarationSyntax x => ("property", x.Identifier.Text),
			IndexerDeclarationSyntax => ("property", "this[]"),
			FieldDeclarationSyntax x => ("field", x.Declaration.Variables[0].Identifier.Text),
			EventFieldDeclarationSyntax x => ("event", x.Declaration.Variables[0].Identifier.Text),
			EventDeclarationSyntax x => ("event", x.Identifier.Text),
			DelegateDeclarationSyntax x => ("delegate", x.Identifier.Text),
			OperatorDeclarationSyntax x => ("operator", "operator " + x.OperatorToken.Text),
			ConversionOperatorDeclarationSyntax x => ("operator", $"{x.ImplicitOrExplicitKeyword.Text} operator {x.Type}"),
			_ => (null, null)
		};

		if (kind == null)
		{
			return null;
		}

		var doc = Source.DocOf(member);
		var parameters = (member as BaseMethodDeclarationSyntax)?.ParameterList.Parameters;

		return Clean(new JsonObject
		{
			["kind"] = kind,
			["name"] = name,
			["signature"] = Signature(member),
			["summary"] = doc?.Summary,
			["remarks"] = doc?.Remarks,
			["returns"] = doc?.Returns,
			["example"] = doc?.Example,
			["params"] = parameters is { Count: > 0 } && doc?.Params.Count > 0
				? new JsonArray(parameters.Value.Where(x => doc.Params.GetValueOrDefault(x.Identifier.Text) is { Length: > 0 }).Select(x => (JsonNode)new JsonObject { ["name"] = x.Identifier.Text, ["summary"] = doc.Params[x.Identifier.Text] }).ToArray())
				: null,
			["obsolete"] = Obsolete(member),
			["file"] = member.SyntaxTree.FilePath.Length > 0 ? Source.FileOf(member) : null,
			["line"] = member.SyntaxTree.FilePath.Length > 0 ? Source.LineOf(member) : null
		});
	}

	private static string? Obsolete(MemberDeclarationSyntax member) =>
		Source.Attribute(member, "Obsolete") is { } attribute ? Source.Text(Source.Argument(attribute, 0, "message")) ?? "Obsolete." : null;

	private static string Declaration(TypeInfo type, BaseTypeDeclarationSyntax node)
	{
		var keyword = node switch
		{
			TypeDeclarationSyntax declaration => declaration.Keyword.Text,
			EnumDeclarationSyntax declaration => declaration.EnumKeyword.Text,
			_ => string.Empty
		};
		var modifiers = string.Join(' ', type.Parts.SelectMany(x => x.Modifiers).Select(x => x.Text).Distinct().Where(x => x != "partial"));
		var bases = type.Bases.ToList();
		var parameters = (node as TypeDeclarationSyntax)?.ParameterList?.ToString();
		return Flatten($"{modifiers} {keyword} {Source.NameOf(node)}{parameters}{(bases.Count > 0 ? " : " + string.Join(", ", bases) : string.Empty)}");
	}

	private static string Signature(MemberDeclarationSyntax member)
	{
		var bare = member.WithAttributeLists([]).WithoutTrivia();

		bare = bare switch
		{
			MethodDeclarationSyntax x => x.WithBody(null).WithExpressionBody(null).WithSemicolonToken(default),
			ConstructorDeclarationSyntax x => x.WithBody(null).WithExpressionBody(null).WithInitializer(null).WithSemicolonToken(default),
			OperatorDeclarationSyntax x => x.WithBody(null).WithExpressionBody(null).WithSemicolonToken(default),
			ConversionOperatorDeclarationSyntax x => x.WithBody(null).WithExpressionBody(null).WithSemicolonToken(default),
			PropertyDeclarationSyntax x => x.WithAccessorList(Accessors(x.AccessorList)).WithExpressionBody(null).WithInitializer(null).WithSemicolonToken(default),
			IndexerDeclarationSyntax x => x.WithAccessorList(Accessors(x.AccessorList)).WithExpressionBody(null).WithSemicolonToken(default),
			EventDeclarationSyntax x => x.WithAccessorList(null),
			FieldDeclarationSyntax x when !x.Modifiers.Any(SyntaxKind.ConstKeyword) => x.WithDeclaration(x.Declaration.WithVariables(SyntaxFactory.SeparatedList(x.Declaration.Variables.Select(v => v.WithInitializer(null))))),
			FieldDeclarationSyntax x => x,
			_ => bare
		};

		return Flatten(new WithoutComments().Visit(bare).NormalizeWhitespace().ToFullString().TrimEnd(';'));
	}

	private static AccessorListSyntax Accessors(AccessorListSyntax? list) => SyntaxFactory.AccessorList(SyntaxFactory.List(
		(list?.Accessors ?? SyntaxFactory.SingletonList(SyntaxFactory.AccessorDeclaration(SyntaxKind.GetAccessorDeclaration)))
			.Where(x => !x.Modifiers.Any(SyntaxKind.PrivateKeyword) && !x.Modifiers.Any(SyntaxKind.InternalKeyword))
			.Select(x => x.WithAttributeLists([]).WithBody(null).WithExpressionBody(null).WithSemicolonToken(SyntaxFactory.Token(SyntaxKind.SemicolonToken)))));

	private static string Flatten(string text) => Whitespace().Replace(text, " ").Trim();

	private static JsonObject Clean(JsonObject value)
	{
		foreach (var key in value.Where(x => x.Value == null || x.Value is JsonArray { Count: 0 }).Select(x => x.Key).ToList())
		{
			value.Remove(key);
		}

		return value;
	}

	private sealed class WithoutComments : CSharpSyntaxRewriter
	{
		public override SyntaxTrivia VisitTrivia(SyntaxTrivia trivia) =>
			trivia.IsKind(SyntaxKind.WhitespaceTrivia) || trivia.IsKind(SyntaxKind.EndOfLineTrivia) ? trivia : default;
	}

	[GeneratedRegex("[^A-Za-z0-9]+")]
	private static partial Regex SlugCharacters();

	[GeneratedRegex(@"\s+")]
	private static partial Regex Whitespace();
}
