---
title: Test and contribute
description: Write tests that run on a real server, follow the code style and open a pull request that gets merged.
---

# Test and contribute

Fork the [repository](https://github.com/CarbonCommunity/Carbon), make your change on a branch, and open a pull request against `main`. GitHub then builds it and runs the tests on a real Rust server.

## Before you open it

- It builds in `Release`. Warnings are errors there, and Debug lets them pass.
- You ran it on a server. `tools\build\win\test_server.bat` [does that in one step](/devs/internals/building#run-your-build-on-a-server).
- Oxide plugins still compile. Anything public in `Carbon.Oxide` is used by plugins nobody on the team has seen.
- One change per pull request. Say what was wrong and how you checked that it's right now.

Only fixes for a Rust beta go to its branch, such as `rust_beta/staging`. Everything else goes to `main`.

## Write a test

A test is a method in a plugin. It runs inside the server, so it can use everything a plugin can.

```cs
using System.Threading.Tasks;
using Carbon.Test;

namespace Carbon.Plugins;

[Info("ChairTests", "You", "1.0.0")]
public class ChairTests : VanillaPlugin
{
	[Integrations.Test.Assert]
	private void knows_the_hook(Integrations.Test.Assert test)
	{
		test.IsTrue(Community.Runtime.HookManager.IsHook("OnChairComfort"), "OnChairComfort exists");
	}

	[Integrations.Test.Assert(Timeout = 3000f)]
	private async Task waits(Integrations.Test.Assert test)
	{
		await Task.Delay(500);
		test.IsNotNull(ConVar.Server.hostname, "the server has a name");
		test.Complete();
	}
}
```

Save it in `carbon/plugins` and run it from the server console:

```console
c.test_plugin ChairTests
```

An `async` test has to call `test.Complete()`, or it runs into its timeout. The others complete when the method returns.

| Option | Default | Does |
| --- | --- | --- |
| `Timeout` | `1000f` | Milliseconds until the test fails. `0` for no limit |
| `CancelOnFail` | `true` | Stops the test at the first failed check |
| `Channel` | `1` | Lets you run some tests and not others. `c.test_collect 2` picks up the tests of channel 2 in all plugins, then `c.test_run 2` runs them |

Inside, you have `IsTrue`, `IsFalse`, `IsNull`, `IsNotNull`, and `Log`, `Warn`, `Fail` and `Fatal` for the rest. [Integrations.Test.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Test/src/Integrations.Test.cs#L13)

## Add a test to Carbon

Carbon's own tests are one plugin in [the Tests folder](https://github.com/CarbonCommunity/Carbon/tree/main/src/Carbon.Tests/Static/carbon/plugins/cszip_dev/Tests), split by subject. Add yours to the file that fits, or make a new one in the same shape:

```cs
using Carbon.Test;

namespace Carbon.Plugins;

public partial class Tests
{
	public class Chairs
	{
		[Integrations.Test.Assert]
		public void knows_the_hook(Integrations.Test.Assert test)
		{
			test.IsTrue(Community.Runtime.HookManager.IsHook("OnChairComfort"), "OnChairComfort exists");
		}
	}
}
```

The nested class has to be public. Its name shows up in the results.

To run all of them the way GitHub does, copy `src/Carbon.Tests/.env.example` to `.env` and start the `Carbon.Tests` project with those variables set. It downloads a Rust server and a Carbon build, runs the plugin, and reads the results from the log. `CarbonDownloadZipUrl` can point to an archive you built, with a `file://` address. The [README](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Tests/README.md) lists the other variables.

## Write code that fits in

The formatting is checked by `src/.editorconfig`, so most of this happens on its own.

<!-- example: using System.Collections.Generic; -->
```cs
namespace Carbon.Components;

public class SeatCounter
{
	private readonly List<BaseChair> _chairs = new();

	public int Count => _chairs.Count;

	public void Add(BaseChair chair)
	{
		if (chair == null)
		{
			return;
		}

		_chairs.Add(chair);
	}
}
```

- Tabs, braces on their own line, file-scoped namespaces, `var` everywhere.
- Always write `private`, `public` and so on.
- Properties can be one-liners with `=>`. Methods get a body in braces.
- Look in the project's `GlobalUsings.cs` before you add a `using`. It may be there already.
- C# files end lines with CRLF, `.sh` files with LF.

Two rules that no tool checks:

**No Oxide outside `Carbon.Oxide`.** If your change in `Carbon.Common` needs something from Oxide, add an [extension point](/devs/internals/extension-points) and use it from the Oxide package. That's what keeps Carbon Vanilla possible.

**Keep it public and concrete.** Carbon has few interfaces with one implementation, and few `internal` classes. Plugin authors are supposed to be able to extend or replace things.

## What runs on GitHub

| When | What |
| --- | --- |
| Pull request | Build and tests. Skipped when only `.md` files changed |
| Push to `main` | Build, tests, and a new [edge release](https://github.com/CarbonCommunity/Carbon/releases/tag/edge_build) |
| Every day at 19:00 UTC | A build for Rust's staging branch |
| Started by hand | Production, experimental, `aux` and hook builds |

A merged change reaches servers on edge with the next build, and everyone else when the team makes a production build. The files are in [.github/workflows](https://github.com/CarbonCommunity/Carbon/tree/main/.github/workflows).

You can also help without touching the framework: this site is [a repository too](https://github.com/CarbonCommunity/Carbon.Documentation), and hook descriptions come from the [hook classes](/devs/internals/writing-hooks#the-attributes).
