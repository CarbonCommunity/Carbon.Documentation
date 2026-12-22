using System.Collections;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Examples;

public record Result(CSharpCompilation Compilation, List<Diagnostic> Errors, List<Diagnostic> Warnings, byte[]? Assembly);

/// <summary>
/// Compiles sources the way Carbon's ScriptCompilationThread does. The steps with code of their own (Oxide translation,
/// InternalCallHook, polyfills, Ferrite's source fix) are called in the server's assemblies.
/// </summary>
public partial class Compiler
{
	private const BindingFlags Any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;

	private readonly Server _server;
	private readonly bool _isMinimal;
	private readonly MethodInfo _translate, _findPlugin, _generate, _polyfill;
	private readonly MethodInfo? _addUsings, _fix;
	private readonly Type _sourceFile;
	private readonly int[] _rust, _carbon;

	public References References { get; }
	public string CarbonProtocol { get; }

	[GeneratedRegex(@"\b(?<side>RUST|CARBON)_(?<mode>ABV|BLW|IS)_(?<version>\d+(_\d+)*)\b")]
	private static partial Regex VersionSymbol();

	[GeneratedRegex(@"^[ \t]*#(el)?if.*$", RegexOptions.Multiline)]
	private static partial Regex Condition();

	[GeneratedRegex(@"^([ \t]*using[ \t]+UnityEngine[ \t]*;)", RegexOptions.Multiline)]
	private static partial Regex UnityImport();

	public Compiler(Server server, bool isMinimal)
	{
		_server = server;
		_isMinimal = isMinimal;

		var common = server.Load("Carbon.Common");

		// The pages describe the split into Carbon and Carbon.Oxide, which some early 3.0 builds don't have yet.
		if (common.GetType("Carbon.Components.AccessControl") == null)
		{
			throw new InvalidOperationException($"'{server.Managed}' has Carbon {common.GetName().Version}, which is older than the 3.0 these pages describe.");
		}

		References = new References(server);

		var hooks = common.GetType("Carbon.Generator.InternalCallHook", true)!;

		_sourceFile = common.GetType("Carbon.Jobs.SourceFile") ?? common.GetTypes().Single(x => x.Name == "SourceFile");
		_findPlugin = hooks.GetMethod("FindPluginInfo", Any)!;
		_generate = hooks.GetMethod("GeneratePartial", Any)!;
		_addUsings = hooks.GetMethod("AddFileUsings", Any);
		_polyfill = common.GetType("Carbon.Jobs.ScriptCompilerPolyfills", true)!.GetMethod("InjectMissingPolyfills", Any)!;
		_translate = server.Load("Carbon.Oxide").GetType("Oxide.Compatibility.OxideSourceTranslator", true)!.GetMethod("Transform", Any)!;
		_fix = server.IsFerrite ? server.Load("Ferrite.Mods.Fix").GetExportedTypes().Single(x => x.Name == "ModFix").GetMethods(Any).Single(x => x.Name == "FixSource" && x.GetParameters().Length == 3) : null;

		CarbonProtocol = common.GetCustomAttribute<AssemblyFileVersionAttribute>()!.Version;
		_carbon = CarbonProtocol.Split('.').Take(3).Select(int.Parse).ToArray();

		var protocol = server.Load("Rust.Global").GetType("Rust.Protocol", true)!;
		_rust = new[] { "network", "save", "report" }.Select(x => Convert.ToInt32(protocol.GetField(x)!.GetRawConstantValue())).ToArray();

	}

	public CSharpParseOptions Options(Edition edition, IEnumerable<string> sources, bool isModified = false)
	{
		List<string> symbols = ["CARBON", "RUST", OperatingSystem.IsWindows() ? "WIN" : "UNIX", "RUST_RELEASE"];

		if (_server.IsFerrite)
		{
			symbols.Add("FERRITE");
			symbols.AddRange((IEnumerable<string>)(_fix!.DeclaringType!.GetProperty("Defines", Any)?.GetValue(null) ?? _fix.DeclaringType.GetField("Defines", Any)!.GetValue(null)!));
		}

		if (edition == Edition.Oxide)
		{
			symbols.Add("OXIDE_PUBLICIZED");
		}

		if (_isMinimal)
		{
			symbols.Add("MINIMAL");
		}

		if (isModified)
		{
			symbols.Add("MODIFIERS_PATCHED");
		}

		foreach (var source in sources)
		{
			foreach (Match condition in Condition().Matches(source))
			{
				symbols.AddRange(VersionSymbol().Matches(condition.Value).Where(IsTrue).Select(x => x.Value));
			}
		}

		return new CSharpParseOptions(LanguageVersion.Preview).WithPreprocessorSymbols(symbols.Distinct());
	}

	public Result Compile(string name, IReadOnlyList<(string Path, string Text)> sources, Edition edition, IEnumerable<MetadataReference> references, bool isModified = false)
	{
		var all = references.ToList();
		var options = Options(edition, sources.Select(x => x.Text), isModified);
		var texts = Prepare(sources, edition, options);
		var trees = new List<SyntaxTree>();
		var originals = new List<SyntaxTree>();
		var classes = new List<ClassDeclarationSyntax>();
		var usings = new List<string>();
		var isPlugin = false;

		foreach (var (path, text) in texts)
		{
			var tree = CSharpSyntaxTree.ParseText(text, options, path, Encoding.UTF8);
			var root = tree.GetCompilationUnitRoot();
			originals.Add(tree);

			object?[] arguments = [root, null, 0, 0, classes];

			if ((bool)_findPlugin.Invoke(null, arguments)!)
			{
				isPlugin = true;

				var ns = (BaseNamespaceDeclarationSyntax)arguments[1]!;
				var plugin = classes[0];
				var partial = plugin.Modifiers.Any(SyntaxKind.PartialKeyword) ? plugin : plugin.WithModifiers(plugin.Modifiers.Add(SyntaxFactory.ParseToken(" partial ")));
				var changed = ns.WithMembers(ns.Members.RemoveAt((int)arguments[3]!).Insert((int)arguments[3]!, partial));

				root = root.WithMembers(root.Members.RemoveAt((int)arguments[2]!).Insert((int)arguments[2]!, changed));
				trees.Insert(0, CSharpSyntaxTree.ParseText(root.ToFullString(), options, path, Encoding.UTF8));
			}
			else
			{
				trees.Add(tree);
			}

			if (_addUsings != null)
			{
				_addUsings.Invoke(null, [tree.GetCompilationUnitRoot(), usings]);
			}
			else
			{
				// Builds before 2026-12-18 took every using as it is.
				usings.AddRange(tree.GetCompilationUnitRoot().Usings.Select(x => x.ToString()));
			}
		}

		if (isPlugin && !texts.Any(x => x.Text.Contains("override object InternalCallHook")))
		{
			var body = CSharpSyntaxTree.ParseText(string.Join("\n", texts.Select(x => x.Text)), options, name, Encoding.UTF8).GetCompilationUnitRoot();
			object?[] arguments = [body, null, options, name, classes, Path.GetTempPath(), usings, all, originals];
			_generate.Invoke(null, arguments);

			if (arguments[1] is CompilationUnitSyntax generated)
			{
				trees.Add(generated.SyntaxTree);
			}
		}

		_polyfill.Invoke(null, [trees, all, options]);

		var compilation = CSharpCompilation.Create($"Script.{name}", trees, all,
			new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, optimizationLevel: OptimizationLevel.Release, deterministic: true, warningLevel: 4, allowUnsafe: true));

		using var stream = new MemoryStream();
		var emitted = compilation.Emit(stream);
		var diagnostics = emitted.Diagnostics.Where(x => !x.GetMessage().Contains("Assuming assembly reference")).ToList();

		return new Result(compilation, diagnostics.Where(x => x.Severity == DiagnosticSeverity.Error).ToList(),
			diagnostics.Where(x => x.Severity == DiagnosticSeverity.Warning).ToList(), emitted.Success ? stream.ToArray() : null);
	}

	private List<(string Path, string Text)> Prepare(IReadOnlyList<(string Path, string Text)> sources, Edition edition, CSharpParseOptions options)
	{
		var texts = sources.ToList();

		if (_fix != null)
		{
			for (var i = 0; i < texts.Count; i++)
			{
				var type = _fix.GetParameters()[2].ParameterType;
				var settings = Activator.CreateInstance(type)!;
				type.GetProperty("Defines")!.SetValue(settings, options.PreprocessorSymbolNames.ToList());
				var fixedSource = _fix.Invoke(null, [texts[i].Path, texts[i].Text, settings])!;
				var text = (string)fixedSource.GetType().GetProperty("Text")!.GetValue(fixedSource)!;
				texts[i] = (texts[i].Path, UnityImport().Replace(text, "$1 using Ferrite;"));
			}
		}

		if (edition != Edition.Oxide)
		{
			return texts;
		}

		var batch = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(_sourceFile))!;

		foreach (var (path, text) in texts)
		{
			var file = Activator.CreateInstance(_sourceFile)!;
			_sourceFile.GetProperty("FilePath")!.SetValue(file, path);
			_sourceFile.GetProperty("FileName")!.SetValue(file, Path.GetFileName(path));
			_sourceFile.GetProperty("Content")!.SetValue(file, text);
			batch.Add(file);
		}

		for (var i = 0; i < texts.Count; i++)
		{
			_sourceFile.GetProperty("Batch")!.SetValue(batch[i], batch);
			var translated = (string?)_translate.Invoke(null, [batch[i], texts[i].Text, options]) ?? texts[i].Text;
			_sourceFile.GetProperty("Content")!.SetValue(batch[i], translated);
			texts[i] = (texts[i].Path, translated);
		}

		return texts;
	}

	/// <summary>HookCaller.HandleVersionConditionals, which needs a running server.</summary>
	private bool IsTrue(Match symbol)
	{
		var expected = symbol.Groups["version"].Value.Split('_').Select(int.Parse).Concat([0, 0]).Take(3).ToArray();
		var current = symbol.Groups["side"].Value == "RUST" ? _rust : _carbon;
		var order = current.Zip(expected).Select(x => x.First.CompareTo(x.Second)).FirstOrDefault(x => x != 0);

		return symbol.Groups["mode"].Value switch
		{
			"ABV" => order > 0,
			"BLW" => order < 0,
			_ => order == 0
		};
	}
}
