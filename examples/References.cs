using System.Reflection;
using Microsoft.CodeAnalysis;

namespace Carbon.Examples;

/// <summary>What a plugin compiles against, put together the way ScriptCompilationThread and FerriteCompilation do.</summary>
public class References
{
	private const BindingFlags Any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;

	private readonly Server _server;
	private readonly Dictionary<string, MetadataReference> _common = new(StringComparer.OrdinalIgnoreCase);
	private readonly Dictionary<string, MetadataReference> _packages = new(StringComparer.OrdinalIgnoreCase);
	private bool _isPublicizerReady;

	public References(Server server)
	{
		_server = server;

		var manager = server.Load("Carbon.Common").GetType("Carbon.Managers.AssemblyManager", true)!;
		var allowed = List(manager, "_whitelistLibs").Concat(List(manager, "_proxyLibs")).Prepend("0Harmony");
		var patched = Patched();

		if (server.IsFerrite)
		{
			AddFolder(server.Runtime);

			foreach (var (name, reference) in patched)
			{
				_common.TryAdd(name, reference);
			}

			AddFolder(server.Rust);
		}
		else
		{
			foreach (var (name, reference) in patched)
			{
				_common.Add(name, reference);
			}
		}

		foreach (var name in allowed)
		{
			if (!_common.ContainsKey(name) && server.Find(name) is { } file)
			{
				_common[name] = MetadataReference.CreateFromFile(file);
			}
		}

		foreach (var file in Directory.GetFiles(server.Modules, "*.dll").Where(Server.IsManaged))
		{
			_common.TryAdd(Path.GetFileNameWithoutExtension(file), MetadataReference.CreateFromFile(file));
		}

		foreach (var file in Directory.GetFiles(server.Packages, "*.dll"))
		{
			_packages[Path.GetFileNameWithoutExtension(file)] = MetadataReference.CreateFromFile(file);
		}
	}

	/// <summary>Carbon Vanilla is the same build without the packages folder.</summary>
	public List<MetadataReference> For(Edition edition)
	{
		return [.. _common.Values, .. edition == Edition.Oxide ? _packages.Values : Enumerable.Empty<MetadataReference>()];
	}

	/// <summary>The same with the fields that a folder of modifier files adds to Rust's classes.</summary>
	public List<MetadataReference> WithModifiers(Edition edition, string folder)
	{
		var references = For(edition);
		references[references.IndexOf(_common["Assembly-CSharp"])] = Publicize("Assembly-CSharp.dll", folder);
		return references;
	}

	private Dictionary<string, MetadataReference> Patched()
	{
		var files = _server.PatchedFiles();

		if (files.Count > 0)
		{
			return files.ToDictionary(x => x.Key, x => (MetadataReference)MetadataReference.CreateFromFile(x.Value), StringComparer.OrdinalIgnoreCase);
		}

		// The server doesn't run in developer mode, so there are no copies on disk.
		InitializePublicizer(null);

		var config = Startup("Carbon.Publicizer.Config").GetProperty("Singleton", Any)?.GetValue(null) ?? Startup("Carbon.Publicizer.Config").GetField("Singleton", Any)!.GetValue(null)!;
		dynamic publicizer = config.GetType().GetProperty("Publicizer")!.GetValue(config)!;

		return ((List<string>)publicizer.PublicizedAssemblies)
			.Where(x => File.Exists(Path.Combine(_server.Rust, x)))
			.ToDictionary(x => Path.GetFileNameWithoutExtension(x), x => Publicize(x, null), StringComparer.OrdinalIgnoreCase);
	}

	/// <summary>Runs Carbon's own publicizer in memory.</summary>
	private MetadataReference Publicize(string file, string? modifiers)
	{
		InitializePublicizer(modifiers);

		var patch = Activator.CreateInstance(Startup("Carbon.Publicizer.Patch"), _server.Rust, file)!;

		// A server finds protobuf-net, which saved modifiers need, by searching its own folder.
		dynamic resolver = patch.GetType().GetField("AssemblyResolver", Any)!.GetValue(null)!;
		resolver.AddSearchDirectory(_server.Lib);

		if (!(bool)patch.GetType().GetMethod("Execute")!.Invoke(patch, null)!)
		{
			throw new InvalidOperationException($"Carbon's patch of '{file}' didn't apply.");
		}

		dynamic assembly = patch.GetType().GetField("assembly")!.GetValue(patch)!;
		using var stream = new MemoryStream();
		assembly.Write((Stream)stream);
		return MetadataReference.CreateFromImage(stream.ToArray());
	}

	private void InitializePublicizer(string? modifiers)
	{
		if (!_isPublicizerReady || modifiers != null)
		{
			Startup("Carbon.Publicizer.Config").GetMethod("Init", Any)!.Invoke(null, [string.Empty]);
			Startup("Carbon.Publicizer.Patch").GetMethod("Init", Any)!.Invoke(null, [modifiers, _server.Managed, _server.Rust]);
			_isPublicizerReady = true;
		}
	}

	private Type Startup(string type)
	{
		return _server.Load("Carbon.Startup").GetType(type, true)!;
	}

	private void AddFolder(string folder)
	{
		foreach (var file in Directory.GetFiles(folder, "*.dll"))
		{
			var name = Path.GetFileNameWithoutExtension(file);

			if (!_common.ContainsKey(name) && !IsExcluded(name) && Server.IsManaged(file))
			{
				_common[name] = MetadataReference.CreateFromFile(file);
			}
		}
	}

	private static bool IsExcluded(string name)
	{
		return name.Equals(OperatingSystem.IsWindows() ? "Facepunch.Steamworks.Posix" : "Facepunch.Steamworks.Win64", StringComparison.OrdinalIgnoreCase)
			|| name.StartsWith("ferrite-", StringComparison.OrdinalIgnoreCase)
			|| name is "Ferrite.Mods.Analyzers" or "Ferrite.Mods.CodeFixes"
			|| name.EndsWith(".Tests", StringComparison.OrdinalIgnoreCase);
	}

	private static IEnumerable<string> List(Type type, string field)
	{
		return (IEnumerable<string>)type.GetField(field, Any)!.GetValue(null)!;
	}
}
