using Carbon.Examples;

// Usage: dotnet run --project examples -- <server folder> [options] [page or text in its path...]
//
//   <server folder>    A Rust server with Carbon 3.0 installed, Unity or Ferrite
//   --carbon <folder>  Take carbon/managed from here instead, for example from a newer build
//   --source <folder>  A Carbon checkout, to compare the excerpts of its source on the pages
//   --minimal          Compile the way Carbon Minimal does
//   --verbose          List every example, not only the ones with a problem

var paths = new List<string>();
string? managed = null, source = null;
bool minimal = false, verbose = false;

for (var i = 0; i < args.Length; i++)
{
	switch (args[i])
	{
		case "--carbon" when i + 1 < args.Length: managed = args[++i]; break;
		case "--source" when i + 1 < args.Length: source = args[++i]; break;
		case "--minimal": minimal = true; break;
		case "--verbose": verbose = true; break;
		default: paths.Add(args[i]); break;
	}
}

if (paths.Count == 0 || !Directory.Exists(paths[0]))
{
	Console.Error.WriteLine("Usage: dotnet run --project examples -- <server folder> [--carbon <managed folder>] [--source <Carbon checkout>] [--minimal] [--verbose] [page...]");
	return 1;
}

var root = Directory.GetCurrentDirectory();

while (!Directory.Exists(Path.Combine(root, "site")))
{
	root = Path.GetDirectoryName(root) ?? throw new DirectoryNotFoundException("Run this inside the documentation repository.");
}

var server = new Server(paths[0], managed);
server.ResolveAssemblies();

// Nothing above touches Roslyn: it isn't there until the server's assemblies resolve.
return Run.All(root, server, source, minimal, verbose, paths.Skip(1).ToArray());
