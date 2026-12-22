using System.Text.RegularExpressions;

namespace Carbon.Examples;

[Flags]
public enum Edition
{
	None = 0,
	Oxide = 1,
	Vanilla = 2,
	All = Oxide | Vanilla
}

/// <summary>A code block of a page.</summary>
public class Block
{
	public required string Page { get; init; }

	/// <summary>Line of the first line of code, counted from 1.</summary>
	public required int Line { get; init; }

	public required string Language { get; init; }

	/// <summary>The text in brackets: a file name or the title of a tab.</summary>
	public required string Label { get; init; }

	public required string Code { get; init; }

	/// <summary>Who sees it, from the For tags around it.</summary>
	public required Edition Editions { get; init; }

	/// <summary>What the page takes for granted: usings, members, the class around it, or parameters for loose statements.</summary>
	public string? Context { get; init; }

	/// <summary>The file in Carbon's source the block is quoted from.</summary>
	public string? Excerpt { get; init; }

	public string Location => $"{Page}:{Line}";
}

/// <summary>
/// Reads the code blocks of a page. A comment above a block tells what can't be seen from the code:
/// <code>
/// &lt;!-- example: CUI cui, LUI.LuiContainer window --&gt;   parameters
/// &lt;!-- example: private int _votes; --&gt;                 members
/// &lt;!-- example: class Messages : DefaultBridgeMessages --&gt;   the class it belongs to
/// &lt;!-- example: using System.Linq; --&gt;                 usings the text asks for
/// &lt;!-- only: carbon --&gt;                         every reader sees it, but it runs on these editions only
/// &lt;!-- excerpt: src/Carbon.Components/... --&gt;           quoted from Carbon, compared with that file
/// </code>
/// </summary>
public static partial class Blocks
{
	[GeneratedRegex(@"^\s*(?<fence>`{3,})(?<language>[\w#+-]*)(?<info>.*)$")]
	private static partial Regex Fence();

	[GeneratedRegex(@"\[(?<label>[^\]]+)\]")]
	private static partial Regex Label();

	[GeneratedRegex(@"<For\b(?<attributes>[^>]*)>|</For>")]
	private static partial Regex For();

	[GeneratedRegex(@"edition=""(?<editions>[^""]*)""")]
	private static partial Regex Editions();

	[GeneratedRegex(@"^\s*<!--\s*(?<kind>example|excerpt|only):\s*(?<text>.+?)\s*-->\s*$")]
	private static partial Regex Directive();

	public static List<Block> Read(string root, string file)
	{
		var result = new List<Block>();
		var page = Path.GetRelativePath(root, file).Replace('\\', '/');
		var lines = File.ReadAllLines(file);
		var visible = new Stack<Edition>([Edition.All]);
		string? context = null, excerpt = null;
		Edition? only = null;

		for (var i = 0; i < lines.Length; i++)
		{
			var fence = Fence().Match(lines[i]);

			if (!fence.Success)
			{
				var directive = Directive().Match(lines[i]);

				if (directive.Success)
				{
					var text = directive.Groups["text"].Value;

					if (directive.Groups["kind"].Value == "example")
					{
						context = text;
					}
					else if (directive.Groups["kind"].Value == "only")
					{
						only = Parse(text);
					}
					else
					{
						excerpt = text;
					}

					continue;
				}

				foreach (Match tag in For().Matches(lines[i]))
				{
					if (tag.Value == "</For>")
					{
						visible.Pop();
						continue;
					}

					var editions = Editions().Match(tag.Value);
					visible.Push(visible.Peek() & (editions.Success ? Parse(editions.Groups["editions"].Value) : Edition.All));
				}

				if (!string.IsNullOrWhiteSpace(lines[i]) && !lines[i].StartsWith(":::"))
				{
					context = excerpt = null;
					only = null;
				}

				continue;
			}

			var start = i + 1;
			var end = start;

			while (end < lines.Length && !lines[end].TrimStart().StartsWith(fence.Groups["fence"].Value))
			{
				end++;
			}

			// A before and after in one block is two examples.
			var isChange = lines[start..end].Any(x => x.Contains("[!code --]"));

			foreach (var hidden in isChange ? new[] { "[!code ++]", "[!code --]" } : ["[!code --]"])
			{
				result.Add(new Block
				{
					Page = page,
					Line = start + 1,
					Language = fence.Groups["language"].Value.ToLowerInvariant(),
					Label = Label().Match(fence.Groups["info"].Value).Groups["label"].Value,
					Code = string.Join('\n', lines[start..end].Select(x => x.Contains(hidden) ? string.Empty : x)),
					Editions = only ?? visible.Peek(),
					Context = context,
					Excerpt = excerpt
				});
			}

			context = excerpt = null;
			only = null;
			i = end;
		}

		return result;
	}

	private static Edition Parse(string editions)
	{
		var result = Edition.None;

		foreach (var edition in editions.Split(' ', StringSplitOptions.RemoveEmptyEntries))
		{
			result |= edition == "vanilla" ? Edition.Vanilla : Edition.Oxide;
		}

		return result;
	}
}
