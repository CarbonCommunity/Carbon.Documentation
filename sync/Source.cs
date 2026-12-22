using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Sync;

/// <summary>One type, with every partial declaration of it merged.</summary>
public sealed class TypeInfo
{
	public required string Assembly { get; init; }
	public required string Namespace { get; init; }
	/// <summary>Name including containing types, like <c>VanishConfig.EffectConfig</c>.</summary>
	public required string Path { get; init; }
	public required string Name { get; init; }
	public List<BaseTypeDeclarationSyntax> Parts { get; } = [];

	public string FullName => Namespace.Length == 0 ? Path : $"{Namespace}.{Path}";
	public IEnumerable<MemberDeclarationSyntax> Members => Parts.OfType<TypeDeclarationSyntax>().SelectMany(x => x.Members);
	public IEnumerable<string> Bases => Parts.SelectMany(x => x.BaseList?.Types.Select(t => t.Type.ToString()) ?? []).Distinct();
}

/// <summary>Carbon's source parsed under one set of preprocessor symbols.</summary>
public sealed class Source
{
	public string Root { get; }
	public List<TypeInfo> Types { get; } = [];

	private readonly Dictionary<string, List<TypeInfo>> _byName = [];

	public Source(string root, params string[] symbols)
	{
		Root = root;

		var options = new CSharpParseOptions(LanguageVersion.Preview, DocumentationMode.Parse, preprocessorSymbols: symbols);
		var components = System.IO.Path.Combine(root, "src", "Carbon.Components");
		var types = new Dictionary<string, TypeInfo>();

		foreach (var project in Directory.GetDirectories(components).Order(StringComparer.Ordinal))
		{
			var assembly = System.IO.Path.GetFileName(project);
			var source = System.IO.Path.Combine(project, "src");

			if (!Directory.Exists(source))
			{
				continue;
			}

			foreach (var file in Directory.GetFiles(source, "*.cs", SearchOption.AllDirectories).Order(StringComparer.Ordinal))
			{
				var tree = CSharpSyntaxTree.ParseText(File.ReadAllText(file), options, System.IO.Path.GetRelativePath(root, file).Replace('\\', '/'));
				Collect(assembly, tree.GetRoot(), types);
			}
		}

		Types.AddRange(types.Values);

		foreach (var type in Types)
		{
			if (!_byName.TryGetValue(type.Name, out var list))
			{
				_byName[type.Name] = list = [];
			}

			list.Add(type);
		}
	}

	private static void Collect(string assembly, SyntaxNode root, Dictionary<string, TypeInfo> types)
	{
		foreach (var node in root.DescendantNodes(x => x is not BlockSyntax).OfType<BaseTypeDeclarationSyntax>())
		{
			var containers = node.Ancestors().OfType<BaseTypeDeclarationSyntax>().Reverse().Select(NameOf);
			var path = string.Join('.', containers.Append(NameOf(node)));
			var ns = string.Join('.', node.Ancestors().OfType<BaseNamespaceDeclarationSyntax>().Reverse().Select(x => x.Name.ToString()));
			var key = $"{assembly}|{ns}|{path}";

			if (!types.TryGetValue(key, out var type))
			{
				types[key] = type = new TypeInfo { Assembly = assembly, Namespace = ns, Path = path, Name = node.Identifier.Text };
			}

			type.Parts.Add(node);
		}
	}

	public static string NameOf(BaseTypeDeclarationSyntax node) =>
		node.Identifier.Text + ((node as TypeDeclarationSyntax)?.TypeParameterList?.ToString() ?? string.Empty);

	/// <summary>Finds a type the way code inside <paramref name="scope"/> would see it: nested first, then same namespace, then anywhere.</summary>
	public TypeInfo? Find(string name, TypeInfo? scope = null)
	{
		name = name.TrimEnd('?');
		var simple = name.Split('.')[^1];

		if (!_byName.TryGetValue(simple, out var candidates))
		{
			return null;
		}

		var matches = candidates.Where(x => x.Path == name || x.Path.EndsWith("." + name)).ToList();

		if (scope != null)
		{
			for (var path = scope.Path; ; path = path[..path.LastIndexOf('.')])
			{
				var nested = matches.FirstOrDefault(x => x.Namespace == scope.Namespace && x.Path == $"{path}.{name}");

				if (nested != null)
				{
					return nested;
				}

				if (!path.Contains('.'))
				{
					break;
				}
			}

			var sibling = matches.FirstOrDefault(x => x.Assembly == scope.Assembly && x.Namespace == scope.Namespace && x.Path == name);

			if (sibling != null)
			{
				return sibling;
			}
		}

		return matches.OrderBy(x => x.Path.Count(c => c == '.')).FirstOrDefault();
	}

	public static AttributeSyntax? Attribute(MemberDeclarationSyntax member, params string[] names) =>
		member.AttributeLists.SelectMany(x => x.Attributes).FirstOrDefault(x => names.Contains(AttributeName(x)));

	public static string AttributeName(AttributeSyntax attribute)
	{
		var name = attribute.Name.ToString().Split('.')[^1];
		return name.EndsWith("Attribute") ? name[..^"Attribute".Length] : name;
	}

	/// <summary>An attribute argument by parameter name, or by position when it was passed without one.</summary>
	public static ExpressionSyntax? Argument(AttributeSyntax attribute, int position, params string[] names)
	{
		var arguments = attribute.ArgumentList?.Arguments;

		if (arguments == null)
		{
			return null;
		}

		foreach (var argument in arguments)
		{
			var name = argument.NameColon?.Name.Identifier.Text ?? argument.NameEquals?.Name.Identifier.Text;

			if (name != null && names.Contains(name, StringComparer.OrdinalIgnoreCase))
			{
				return argument.Expression;
			}
		}

		return position >= 0 && position < arguments.Value.Count && arguments.Value[position] is { NameColon: null, NameEquals: null } positional ? positional.Expression : null;
	}

	public static string? Text(ExpressionSyntax? expression) => expression switch
	{
		LiteralExpressionSyntax { Token.Value: string value } => value,
		InterpolatedStringExpressionSyntax interpolated => string.Concat(interpolated.Contents.Select(x => x is InterpolatedStringTextSyntax text ? text.TextToken.ValueText : x.ToString())),
		BinaryExpressionSyntax { RawKind: (int)SyntaxKind.AddExpression } add when Text(add.Left) is { } left && Text(add.Right) is { } right => left + right,
		_ => null
	};

	public static string FileOf(SyntaxNode node) => node.SyntaxTree.FilePath;
	public static int LineOf(SyntaxNode node)
	{
		var token = node switch
		{
			BaseTypeDeclarationSyntax type => type.Identifier,
			MethodDeclarationSyntax method => method.Identifier,
			PropertyDeclarationSyntax property => property.Identifier,
			ConstructorDeclarationSyntax constructor => constructor.Identifier,
			_ => node.GetFirstToken()
		};
		return token.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
	}

	public static Doc? DocOf(SyntaxNode node)
	{
		var trivia = node.GetLeadingTrivia().Select(x => x.GetStructure()).OfType<DocumentationCommentTriviaSyntax>().LastOrDefault();

		if (trivia == null)
		{
			return null;
		}

		var lines = trivia.ToFullString().Split('\n').Select(x => x.Trim('\r').TrimStart()).Select(x => x.StartsWith("///") ? x[3..] : x);
		XElement xml;

		try
		{
			xml = XElement.Parse($"<doc>{string.Join('\n', lines)}</doc>", LoadOptions.PreserveWhitespace);
		}
		catch (System.Xml.XmlException)
		{
			return null;
		}

		var doc = new Doc
		{
			Summary = Doc.Render(xml.Element("summary")),
			Remarks = Doc.Render(xml.Element("remarks")),
			Returns = Doc.Render(xml.Element("returns")),
			Example = Doc.Code(xml.Element("example")),
			Params = xml.Elements("param").Concat(xml.Elements("typeparam"))
				.Where(x => x.Attribute("name") != null)
				.GroupBy(x => x.Attribute("name")!.Value)
				.ToDictionary(x => x.Key, x => Doc.Render(x.First()) ?? string.Empty)
		};

		return doc;
	}
}

public sealed class Doc
{
	public string? Summary { get; init; }
	public string? Remarks { get; init; }
	public string? Returns { get; init; }
	public string? Example { get; init; }
	public Dictionary<string, string> Params { get; init; } = [];

	/// <summary>XML documentation as one line of Markdown.</summary>
	public static string? Render(XElement? element)
	{
		if (element == null)
		{
			return null;
		}

		var text = string.Concat(element.Nodes().Select(Node));
		text = string.Join("\n\n", text.Split("\n\n").Select(x => string.Join(' ', x.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))).Where(x => x.Length > 0));
		return text.Length == 0 ? null : text;

		static string Node(XNode node) => node switch
		{
			XText value => value.Value.Replace("\n\n", "\n"),
			XElement { Name.LocalName: "c" or "code" } code => $"`{code.Value.Trim()}`",
			XElement { Name.LocalName: "see" or "seealso" } see => see.Attribute("langword") is { } word ? $"`{word.Value}`" :
				see.Attribute("cref") is { } cref ? $"`{cref.Value.Split(':')[^1].Replace('{', '<').Replace('}', '>')}`" : see.Value,
			XElement { Name.LocalName: "paramref" or "typeparamref" } reference => $"`{reference.Attribute("name")?.Value}`",
			XElement { Name.LocalName: "para" or "br" or "item" } block => "\n\n" + string.Concat(block.Nodes().Select(Node)) + "\n\n",
			XElement other => string.Concat(other.Nodes().Select(Node)),
			_ => string.Empty
		};
	}

	/// <summary>The code of an example, without the indentation of its comment.</summary>
	public static string? Code(XElement? element)
	{
		if (element == null)
		{
			return null;
		}

		var lines = (element.Element("code") ?? element).Value.Split('\n').ToList();

		while (lines.Count > 0 && string.IsNullOrWhiteSpace(lines[0])) lines.RemoveAt(0);
		while (lines.Count > 0 && string.IsNullOrWhiteSpace(lines[^1])) lines.RemoveAt(lines.Count - 1);

		if (lines.Count == 0)
		{
			return null;
		}

		var indent = lines.Where(x => !string.IsNullOrWhiteSpace(x)).Min(x => x.Length - x.TrimStart().Length);
		return string.Join('\n', lines.Select(x => x.Length >= indent ? x[indent..] : x.TrimStart()));
	}
}
