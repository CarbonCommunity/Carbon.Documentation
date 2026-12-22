using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Carbon.Sync;
using Microsoft.CodeAnalysis.CSharp.Syntax;

// Usage: dotnet run --project sync -- <Carbon repository> <output folder>

if (args.Length < 2 || !Directory.Exists(Path.Combine(args[0], "src", "Carbon.Components")))
{
	Console.Error.WriteLine("Usage: dotnet run --project sync -- <Carbon repository> <output folder>");
	return 1;
}

var root = Path.GetFullPath(args[0]);
var output = Path.GetFullPath(args[1]);
var source = new Source(root, "WIN", "DEBUG");
var minimal = new Source(root, "WIN", "MINIMAL");
var settings = new Settings(source);

// The site links to this commit on GitHub, so commits that aren't pushed yet don't count.
var unpushed = Git("rev-list --reverse HEAD --not --remotes")?.Split('\n')[0].Trim();
var commit = (unpushed != null ? Git($"rev-parse --quiet --verify {unpushed}^") : null) ?? Git("rev-parse HEAD");

Write("meta", new JsonObject
{
	["commit"] = commit,
	["branch"] = Git("rev-parse --abbrev-ref HEAD"),
	["date"] = Git($"log -1 --format=%cI {commit}")
});

var modules = Modules.Read(source, minimal);
Write("modules", modules);

// Commands. Core plugins register theirs under "c." (and "carbon.").
var core = new[] { "Carbon.Core.CorePlugin", "Oxide.Compatibility.OxideCore" };
var minimalCommands = minimal.Types.Where(x => core.Contains(x.FullName)).SelectMany(x => Commands.Of(x, "c.")).Select(x => x["name"]!.ToString()).ToHashSet();
var commands = new List<JsonObject>();

foreach (var type in source.Types.Where(x => core.Contains(x.FullName)))
{
	foreach (var command in Commands.Of(type, "c."))
	{
		command["inVanilla"] = type.Assembly != "Carbon.Oxide";
		command["inMinimal"] = minimalCommands.Contains(command["name"]!.ToString());
		command["group"] = Path.GetFileNameWithoutExtension(command["file"]!.ToString()).Split('.')[^1];
		commands.Add(command);
	}
}

Write("commands", new JsonArray(commands.OrderBy(x => x["name"]!.ToString(), StringComparer.Ordinal).ToArray<JsonNode>()));

// Command line switches.
var switches = source.Types.Where(x => x.FullName == "Carbon.Switches" || x.Assembly == "Carbon.Oxide")
	.SelectMany(type => type.Members.OfType<MethodDeclarationSyntax>(), (type, member) => (Type: type, Method: member))
	.Select(x => (x.Type, x.Method, Attribute: Source.Attribute(x.Method, "Switch")))
	.Where(x => x.Attribute != null)
	.Select(x => (JsonNode)new JsonObject
	{
		["name"] = Source.Text(Source.Argument(x.Attribute!, -1, "Name")),
		["help"] = Source.Text(Source.Argument(x.Attribute!, -1, "Help")),
		["inVanilla"] = x.Type.Assembly != "Carbon.Oxide",
		["file"] = Source.FileOf(x.Method),
		["line"] = Source.LineOf(x.Method)
	});
Write("switches", new JsonArray(switches.ToArray()));

// carbon/config.json, and the sections the Oxide package adds to it.
var config = settings.Fields(Required("Carbon.Core.Config"));

config.Add(new JsonObject
{
	["key"] = "Language",
	["type"] = "string",
	["summary"] = Source.DocOf(Required("Oxide.Compatibility.OxideLanguages").Members.OfType<PropertyDeclarationSyntax>().First(x => x.Identifier.Text == "Server"))?.Summary,
	["oxideOnly"] = true,
	["default"] = "en"
});

config.Add(new JsonObject
{
	["key"] = "Permissions",
	["type"] = "PermissionsConfig",
	["summary"] = Source.DocOf(Required("Oxide.Compatibility.PermissionsConfig").Parts[0])?.Summary,
	["oxideOnly"] = true,
	["fields"] = settings.Fields(Required("Oxide.Compatibility.PermissionsConfig"))
});

Write("config", config);
Write("webpanel-config", settings.Fields(Required("Carbon.WebControlPanel.Config")));

// Lifecycle events, with the comment that groups them.
var events = new JsonArray();
var group = string.Empty;

foreach (var member in ((EnumDeclarationSyntax)Required("Carbon.Events.CarbonEvent").Parts[0]).Members)
{
	var comment = member.GetLeadingTrivia().Select(x => x.ToString().Trim()).LastOrDefault(x => x.StartsWith("//") && !x.StartsWith("///"));
	group = comment?.TrimStart('/', ' ') ?? group;
	events.Add(new JsonObject { ["name"] = member.Identifier.Text, ["group"] = group, ["summary"] = Source.DocOf(member)?.Summary });
}

Write("events", events);

var api = ApiReader.Read(source);
Write("api", api);

Console.WriteLine($"{modules.Count} modules, {commands.Count} commands, {events.Count} events, {api.Count} types with {api.Sum(x => (x!["members"] as JsonArray)?.Count ?? 0)} members");
return 0;

// A rename in Carbon should fail the sync, not quietly publish an empty page.
TypeInfo Required(string name) => source.Types.FirstOrDefault(x => x.FullName == name) ?? throw new InvalidOperationException($"{name} isn't in Carbon's source anymore, update the sync tool.");

void Write(string name, JsonNode value)
{
	Directory.CreateDirectory(output);
	var options = new JsonSerializerOptions { WriteIndented = true, IndentCharacter = '\t', IndentSize = 1, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, NewLine = "\n" };
	var path = Path.Combine(output, name + ".json");
	var text = value.ToJsonString(options) + "\n";

	// A running dev server keeps these files open, and reloads the page for each one that is written.
	if (!File.Exists(path) || File.ReadAllText(path) != text)
	{
		File.WriteAllText(path, text);
	}
}

string? Git(string arguments)
{
	using var process = Process.Start(new ProcessStartInfo("git", $"-C \"{root}\" {arguments}") { RedirectStandardOutput = true });
	var text = process?.StandardOutput.ReadToEnd().Trim();
	process?.WaitForExit();
	return string.IsNullOrEmpty(text) ? null : text;
}
