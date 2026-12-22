using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Runtime.Loader;

namespace Carbon.Examples;

/// <summary>The folders of a Rust server with Carbon, and the assemblies in them.</summary>
public class Server
{
	private readonly Dictionary<string, Assembly> _loaded = new(StringComparer.OrdinalIgnoreCase);

	public string Root { get; }
	public bool IsFerrite { get; }
	public string Rust { get; }
	public string Managed { get; }
	public string Runtime { get; } = Path.GetDirectoryName(typeof(object).Assembly.Location)!;

	public string Lib => Path.Combine(Managed, "lib");
	public string Modules => Path.Combine(Managed, "modules");
	public string Packages => Path.Combine(Managed, "packages");

	/// <summary>Folders Carbon searches for references, in its order.</summary>
	public string[] Folders => [Lib, Managed, Rust, Modules, Packages];

	public Server(string root, string? managed)
	{
		Root = Path.GetFullPath(root);
		IsFerrite = File.Exists(Path.Combine(Root, "bin", "Ferrite.Engine.dll"));
		Rust = IsFerrite ? Path.Combine(Root, "bin") : Path.Combine(Root, "RustDedicated_Data", "Managed");
		Managed = Path.GetFullPath(managed ?? Path.Combine(Root, "carbon", "managed"));

		foreach (var file in new[] { Path.Combine(Rust, "Assembly-CSharp.dll"), Path.Combine(Managed, "Carbon.Common.dll"), Path.Combine(Packages, "Carbon.Oxide.dll") })
		{
			if (!File.Exists(file))
			{
				throw new FileNotFoundException($"'{file}' is missing. It takes a server with Carbon + Oxide 3.0, which has the parts of the other editions too.");
			}
		}
	}

	/// <summary>Lets this process load the server's assemblies, to use Carbon's compiler steps instead of copying them.</summary>
	public void ResolveAssemblies()
	{
		AssemblyLoadContext.Default.Resolving += (context, name) =>
		{
			var file = Find(name.Name!);
			return file == null ? null : context.LoadFromAssemblyPath(file);
		};
	}

	/// <summary>Carbon's patched copies come first, as they do when a plugin compiles.</summary>
	public string? Find(string name)
	{
		return Folders.Select(x => Path.Combine(x, $"{name}.dll")).FirstOrDefault(File.Exists);
	}

	/// <summary>Copies of Rust's assemblies with public members, written by the server. Ferrite puts a hash into the name.</summary>
	public Dictionary<string, string> PatchedFiles()
	{
		var folder = IsFerrite ? Path.Combine(Root, "local", "preload", "patched") : Path.Combine(Root, "carbon", "developer", "patched_assemblies");

		return Directory.Exists(folder)
			? Directory.GetFiles(folder, "*.dll")
				.GroupBy(x => IsFerrite ? Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(x)) : Path.GetFileNameWithoutExtension(x))
				.ToDictionary(x => x.Key, x => x.OrderByDescending(File.GetLastWriteTimeUtc).First(), StringComparer.OrdinalIgnoreCase)
			: [];
	}

	public Assembly Load(string name)
	{
		if (!_loaded.TryGetValue(name, out var assembly))
		{
			_loaded[name] = assembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(Find(name) ?? throw new FileNotFoundException($"{name}.dll"));
		}

		return assembly;
	}

	public static bool IsManaged(string file)
	{
		try
		{
			using var reader = new PEReader(File.OpenRead(file));
			return reader.HasMetadata && reader.GetMetadataReader().IsAssembly;
		}
		catch (BadImageFormatException)
		{
			return false;
		}
	}
}
