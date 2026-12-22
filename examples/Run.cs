using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Examples;

/// <summary>Goes through the pages and compiles what is on them.</summary>
public partial class Run
{
	/// <summary>For fragments that leave their usings to the text around them. Needing one of these is reported.</summary>
	private static readonly string[] CommonUsings =
	[
		"System", "System.Collections", "System.Collections.Generic", "System.IO", "System.Linq", "System.Threading.Tasks", "UnityEngine", "HarmonyLib",
		"Carbon.Base", "Carbon.Components", "Carbon.Core", "Carbon.Extensions", "Carbon.Modules"
	];

	private readonly string _root;
	private readonly string? _source;
	private readonly bool _verbose;
	private readonly Compiler _compiler;
	private readonly Checks _checks;

	private int _compiled, _excerpts, _problems, _notes;

	[GeneratedRegex(@"^[ \t]*(?<using>using\s+(static\s+)?[\w.]+(\s*=\s*[\w.<>]+)?\s*;)[ \t]*(//.*)?$", RegexOptions.Multiline)]
	private static partial Regex Using();

	[GeneratedRegex(@"\s+")]
	private static partial Regex Spaces();

	private Run(string root, Server server, string? source, bool minimal, bool verbose)
	{
		_root = root;
		_source = source;
		_verbose = verbose;
		_compiler = new Compiler(server, minimal);
		_checks = new Checks(Path.Combine(root, "data", "hooks.json"));
	}

	public static int All(string root, Server server, string? source, bool minimal, bool verbose, string[] filters)
	{
		var run = new Run(root, server, source, minimal, verbose);
		Console.WriteLine($"Carbon {run._compiler.CarbonProtocol} on {(server.IsFerrite ? "Ferrite" : "Unity")}, {server.Managed}\n");

		var pages = Directory.GetFiles(Path.Combine(root, "site"), "*.md", SearchOption.AllDirectories)
			.Where(x => !x.Contains(".vitepress") && !x.Contains("node_modules"))
			.Where(x => filters.Length == 0 || filters.Any(filter => x.Replace('\\', '/').Contains(filter.Replace('\\', '/'))))
			.Order(StringComparer.Ordinal);

		foreach (var page in pages)
		{
			run.Page(Blocks.Read(root, page));
		}

		Console.WriteLine($"\n{run._compiled} compilations, {run._excerpts} excerpts, {run._problems} problems, {run._notes} notes");
		return run._problems == 0 ? 0 : 1;
	}

	private void Page(List<Block> blocks)
	{
		var usings = new Dictionary<Edition, List<string>> { [Edition.Oxide] = [], [Edition.Vanilla] = [] };
		var libraries = new Dictionary<Edition, List<MetadataReference>> { [Edition.Oxide] = [], [Edition.Vanilla] = [] };
		var examples = blocks.Where(x => x.Language is "cs" or "csharp" or "c#").ToList();
		var modifiers = Modifiers(blocks);

		foreach (var block in examples)
		{
			if (block.Excerpt != null)
			{
				Excerpt(block);

				if (!IsFile(block.Code))
				{
					continue;
				}
			}

			// Every part of a class that is split over several blocks takes part, once.
			var parts = examples.Where(x => x == block || PartialClass(x) is { } name && name == PartialClass(block) && (x.Editions & block.Editions) != 0).ToList();

			foreach (var edition in new[] { Edition.Oxide, Edition.Vanilla })
			{
				if (!block.Editions.HasFlag(edition))
				{
					continue;
				}

				if (parts[0] == block)
				{
					Example(block, parts, edition, usings[edition], libraries[edition], modifiers);
				}

				// A fragment may lean on the usings of what the reader has seen above it.
				usings[edition].AddRange(Using().Matches(block.Code).Select(x => x.Groups["using"].Value));
			}
		}

		if (modifiers != null)
		{
			Directory.Delete(modifiers, true);
		}
	}

	private void Example(Block block, List<Block> parts, Edition edition, List<string> usings, List<MetadataReference> libraries, string? modifiers)
	{
		var isFile = IsFile(block.Code);
		var isModified = modifiers != null && block.Code.Contains("MODIFIERS_PATCHED");
		var references = isModified ? _compiler.References.WithModifiers(edition, modifiers!) : _compiler.References.For(edition);
		references.AddRange(libraries);

		if (edition == Edition.Vanilla && Regex.IsMatch(block.Code, @":\s*(CarbonPlugin|RustPlugin|CovalencePlugin)\b") && !block.Code.Contains("OXIDE_PUBLICIZED"))
		{
			Problem(block, edition, block.Line, "Carbon Vanilla readers see a plugin that doesn't run there");
			return;
		}

		Result result;

		if (isFile)
		{
			result = Compile(parts.Select(x => (x.Page, Text: $"{x.Context} {Numbered(x, x.Code)}")).ToList());
		}
		else
		{
			result = Fragment(usings.Distinct(), false);

			if (result.Errors.Count > 0)
			{
				var generous = Fragment(usings.Distinct(), true);

				if (generous.Errors.Count == 0)
				{
					Note(block, edition, block.Line, $"only compiles with more usings: {string.Join(", ", result.Errors.Select(x => x.GetMessage()).Distinct().Take(3))}");
					result = generous;
				}
				else if (generous.Errors.Count < result.Errors.Count)
				{
					result = generous;
				}
			}
		}

		_compiled++;

		foreach (var error in result.Errors.DistinctBy(x => (Line(x.Location), x.Id)).Take(8))
		{
			Problem(block, edition, Line(error.Location), $"{error.Id} {error.GetMessage()}");
		}

		// Generated code has warnings of its own. Values that nothing sets or reads yet are normal in a fragment.
		foreach (var warning in result.Warnings.Where(x => x.Location.SourceTree?.FilePath.StartsWith("site/") == true && x.Id is not ("CS0169" or "CS0414" or "CS0649" or "CS8632")))
		{
			Note(block, edition, Line(warning.Location), $"{warning.Id} {warning.GetMessage()}");
		}

		if (result.Errors.Count > 0)
		{
			return;
		}

		foreach (var (location, message) in _checks.Find(result.Compilation, edition))
		{
			Problem(block, edition, Line(location), message);
		}

		if (isFile && !block.Code.Contains("namespace Carbon.Plugins"))
		{
			// An extension: plugins further down the page may use it.
			libraries.Add(MetadataReference.CreateFromImage(result.Assembly!));
		}
		else if (isFile && !parts.Any(x => x.Code.Contains("[Info(")) && parts.Any(x => Regex.IsMatch(x.Code, @"\bclass\b")) && PartialClass(block) == null)
		{
			Problem(block, edition, block.Line, "a plugin without [Info] doesn't load");
		}

		if (_verbose)
		{
			Console.WriteLine($"  ok    {block.Location} [{edition}] {(isFile ? "file" : "fragment")}{(isModified ? " with modifiers" : "")}");
		}

		Result Compile(List<(string, string)> sources)
		{
			return _compiler.Compile("Example", sources, edition, references, isModified);
		}

		Result Fragment(IEnumerable<string> known, bool isGenerous)
		{
			return Wrap(block, edition, known, isGenerous, isModified)
				.Select(x => Compile([(block.Page, x)]))
				.MinBy(x => x.Errors.Any(y => y.Id.StartsWith("CS1") && y.Id.Length == 6) ? 1000 + x.Errors.Count : x.Errors.Count)!;
		}
	}

	// Not '#line hidden' around the code: Ferrite's source fix leaves such files alone.
	/// <summary>The fragment as members of a plugin, as statements of a method and as something that is only an attribute.</summary>
	private IEnumerable<string> Wrap(Block block, Edition edition, IEnumerable<string> known, bool isGenerous, bool isModified)
	{
		var context = block.Context ?? string.Empty;
		var contextUsings = Using().Matches(context.Replace(";", ";\n")).Select(x => x.Groups["using"].Value).ToList();
		var usings = Using().Matches(block.Code).Select(x => x.Groups["using"].Value).Concat(known).Concat(contextUsings);
		var body = Using().Replace(block.Code, string.Empty);
		var rest = contextUsings.Aggregate(context, (text, x) => text.Replace(x, string.Empty)).Trim();
		var members = rest.EndsWith(';') || rest.EndsWith('}') ? rest : string.Empty;
		var type = members.Length == 0 && Regex.IsMatch(rest, @"\bclass \w+") ? rest : string.Empty;
		var parameters = members.Length == 0 && type.Length == 0 ? rest : string.Empty;

		if (isGenerous)
		{
			usings = usings.Concat(CommonUsings.Select(x => $"using {x};"));
		}

		var options = _compiler.Options(edition, [body], isModified);
		var root = CSharpSyntaxTree.ParseText(body, options).GetCompilationUnitRoot();
		var isAssembly = root.AttributeLists.Count > 0 && root.Members.Count == 0;
		var header = $"{string.Join("\n", usings.Distinct())}\n{(isAssembly ? Numbered(block, body) : "")}\n#line 1 \"wrapper\"\nnamespace Carbon.Plugins;\n[Info(\"Example\", \"You\", \"1.0.0\")]\npublic partial class Example : {(edition == Edition.Oxide ? "CarbonPlugin" : "VanillaPlugin")}\n{{\n";

		if (isAssembly)
		{
			yield return $"{header}}}";
			yield break;
		}

		var code = Numbered(block, body);
		var asMembers = CSharpSyntaxTree.ParseText($"class X {{\n{members}\n{body}\n}}", options);

		if (!asMembers.GetDiagnostics().Any(x => x.Severity == DiagnosticSeverity.Error))
		{
			yield return type.Length > 0
				? $"{header}private {type}\n{{\n{code}\n#line 1 \"wrapper\"\n}}\n}}"
				: $"{header}{members}\n{code}\n#line 1 \"wrapper\"\n}}";
			yield break;
		}

		if (body.TrimStart().StartsWith('[') && body.TrimEnd().EndsWith(']'))
		{
			// An attribute shown on its own belongs to a patch or to a command.
			yield return body.Contains("AutoPatch")
				? $"{header}{code}\n#line 1 \"wrapper\"\npublic class ExamplePatch {{ }}\n}}"
				: $"{header}{code}\n#line 1 \"wrapper\"\nprivate void ExampleCommand(BasePlayer player, string command, string[] args) {{ }}\n}}";
			yield break;
		}

		yield return $"{header}{members}\nprivate void ExampleMethod({parameters})\n{{\n{code}\n#line 1 \"wrapper\"\n}}\n}}";
		yield return $"{header}{members}\nprivate void ExampleMethod({parameters})\n{{\n_ =\n{code}\n#line 1 \"wrapper\"\n;\n}}\n}}";
	}

	private void Excerpt(Block block)
	{
		if (_source == null)
		{
			return;
		}

		_excerpts++;
		var file = Path.Combine(_source, block.Excerpt!);

		if (!File.Exists(file))
		{
			Problem(block, Edition.All, block.Line, $"'{block.Excerpt}' isn't in Carbon's source");
			return;
		}

		// Lines may be left out or broken, but what is there has to be there, in order. Comments may be ours.
		var source = Spaces().Replace(File.ReadAllText(file), string.Empty);
		var lines = block.Code.Split('\n').Select(x => Spaces().Replace(x, string.Empty)).ToArray();
		var first = Array.FindIndex(lines, x => x.Length > 0 && !x.StartsWith("//"));
		var best = first;

		for (var start = source.IndexOf(lines[first], StringComparison.Ordinal); start >= 0 && best < lines.Length; start = source.IndexOf(lines[first], start + 1, StringComparison.Ordinal))
		{
			var position = start;
			var line = first;

			while (line < lines.Length)
			{
				if (lines[line].Length > 0 && !lines[line].StartsWith("//"))
				{
					var found = source.IndexOf(lines[line], position, StringComparison.Ordinal);

					if (found < 0)
					{
						break;
					}

					position = found + lines[line].Length;
				}

				line++;
			}

			best = Math.Max(best, line);
		}

		if (best < lines.Length)
		{
			Problem(block, Edition.All, block.Line + best, $"not in '{block.Excerpt}': {block.Code.Split('\n')[best].Trim()}");
		}
		else if (_verbose)
		{
			Console.WriteLine($"  ok    {block.Location} excerpt");
		}
	}

	/// <summary>Writes the modifier files a page shows to a folder. A single field shown on its own joins the first of them.</summary>
	private static string? Modifiers(List<Block> blocks)
	{
		var files = blocks.Where(x => x.Language == "json" && x.Label.Contains("carbon/modifiers/")).ToList();

		if (files.Count == 0)
		{
			return null;
		}

		var folder = Directory.CreateTempSubdirectory("carbon-examples").FullName;
		var fields = blocks.Where(x => x.Language == "json" && x.Code.TrimStart().StartsWith("{ \"Name\"")).Select(x => x.Code.Trim());

		foreach (var (file, i) in files.Select((x, i) => (x, i)))
		{
			var code = i == 0 ? fields.Aggregate(file.Code, (text, field) => text.Replace("\"Fields\": [", $"\"Fields\": [ {field},")) : file.Code;
			File.WriteAllText(Path.Combine(folder, Path.GetFileName(file.Label)), code);
		}

		return folder;
	}

	private static bool IsFile(string code)
	{
		return Regex.IsMatch(code, @"^\s*namespace\s+[\w.]+", RegexOptions.Multiline);
	}

	private static string? PartialClass(Block block)
	{
		var match = Regex.Match(block.Code, @"\bpartial class (?<name>\w+)");
		return match.Success && IsFile(block.Code) ? $"{Regex.Match(block.Code, @"namespace\s+([\w.]+)").Groups[1].Value}.{match.Groups["name"].Value}" : null;
	}

	/// <summary>Errors then point at the line on the page.</summary>
	private static string Numbered(Block block, string code)
	{
		return $"\n#line {block.Line} \"{block.Page}\"\n{code}";
	}

	private static int Line(Location location)
	{
		var span = location.GetMappedLineSpan();
		return span.HasMappedPath && span.Path != "wrapper" ? span.StartLinePosition.Line + 1 : 0;
	}

	private void Problem(Block block, Edition edition, int line, string message)
	{
		_problems++;
		Console.WriteLine($"  FAIL  {block.Page}:{(line == 0 ? block.Line : line)} [{edition}] {message}");
	}

	private void Note(Block block, Edition edition, int line, string message)
	{
		_notes++;
		Console.WriteLine($"  note  {block.Page}:{(line == 0 ? block.Line : line)} [{edition}] {message}");
	}
}
