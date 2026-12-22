---
title: Testing
description: How Carbon's automated tests work, how to run them locally, how to add a test, and how CI uses them.
---

# Testing

Carbon is tested end to end: a test runner downloads a real Rust server, installs a Carbon build, and runs a test plugin inside the game.
Read this page if you want to run the tests on your machine, add a test, or understand a failing CI check.

## Quick start

1. Copy `src/Carbon.Tests/.env.example` to `src/Carbon.Tests/.env`.
2. Point `CarbonDownloadZipUrl` at the build you want to test (a release URL or a local `file:///` path). On Linux, use a `Carbon.Linux.*.tar.gz` build.
3. Load the variables and run the runner:

:::tabs
== Windows
```powershell
cd src\Carbon.Tests
Get-Content .env -Encoding UTF8 | ForEach-Object { if ($_ -match '^\s*([^#=]+)=(.*)$') { Set-Item "env:$($Matches[1].Trim())" $Matches[2] } }
dotnet run
```
== Linux
```bash
cd src/Carbon.Tests
sed -i '1s/^\xEF\xBB\xBF//' .env   # remove the byte order mark copied from .env.example
set -a; source .env; set +a
dotnet run
```
:::

In Rider you can use the `Carbon.Tests (DEV+ENV)` run configuration instead. It reads the same `.env` file.

The runner exits with code `0` when every test passes, and a non-zero code when any test fails.

## How it fits together

| Part | Where | What it does |
| --- | --- | --- |
| Test runner | `src/Carbon.Tests` | A .NET 10 console app. Prepares the server, starts it, reads the results. |
| Test framework | `src/Carbon.Components/Carbon.Test` | Runs inside Carbon. Provides `Carbon.Test.Integrations` and the `[Integrations.Test]` attribute. |
| Test plugin | `src/Carbon.Tests/Static/carbon/plugins/cszip_dev/Tests` | The actual tests. A multi-file plugin named `Tests`. |

## What the runner does

1. Downloads the Rust server (app `258550`) for `BranchName` into `WorkingDir`, using DepotDownloader.
2. Downloads and extracts the Carbon build from `CarbonDownloadZipUrl` (`.zip` or `.tar.gz`).
3. Copies `Static/carbon` (config and the test plugin) and `Static/server.cfg` into the server.
4. Adds `TESTS_NO_*` symbols to `carbon/config.json` for any test group you opted out of.
5. Starts `RustDedicated` on `CraggyIsland` and waits up to 10 minutes.
6. Reads `TEST_RESULT|...` lines from the server output and prints a summary. On GitHub Actions it also writes the job summary and annotations.

The test plugin quits the server when it is done. The exit code tells the runner whether anything failed.

## Settings

The runner reads environment variables. All of them are in `.env.example`.

| Variable | Example | What it does |
| --- | --- | --- |
| `WorkingDir` | `.dev` | Folder for the Rust server. Relative or absolute. |
| `BranchName` | `public` | Rust Steam branch to download. |
| `CarbonDownloadZipUrl` | `https://github.com/CarbonCommunity/Carbon/releases/download/edge_build/Carbon.Windows.Debug.zip` | The Carbon build to test. `file:///` paths work too. |
| `ForDebug__SkipRustServerIfPresent` | `false` | Don't download the server again if it is already there. |
| `ForDebug__SkipCarbonIfPresent` | `false` | Don't reinstall Carbon if it is already there. |
| `ForDebug__NoRustServerRun` | `false` | Prepare everything, but don't start the server. |

### Opt out of test groups

Set any of these to `true` to skip a group. The runner adds the matching symbol to Carbon's compiler, and the test plugin compiles without that group.

| Variable | Symbol |
| --- | --- |
| `Tests__NoHooks` | `TESTS_NO_HOOKS` |
| `Tests__NoLogging` | `TESTS_NO_LOGGING` |
| `Tests__NoPermission` | `TESTS_NO_PERMISSION` |
| `Tests__NoPermissionSqlMigration` | `TESTS_NO_PERMISSION_SQL_MIGRATION` |
| `Tests__NoProfiler` | `TESTS_NO_PROFILER` |
| `Tests__NoWebRequest` | `TESTS_NO_WEBREQUEST` |

::: tip Test your own build
Build with archives (for example `tools\build\win\build_debug.bat`, not the `_noarchive` version), then set `CarbonDownloadZipUrl` to the archive in `release/`, such as `file:///C:/src/Carbon/release/Carbon.Windows.Debug.zip`.
:::

## Write a test

Tests live in the `Tests` plugin, one file per area (`Tests.Hooks.cs`, `Tests.Timer.cs`, `Tests.Player.cs`, ...). Each area is a public nested class of `Tests`. The plugin finds every public nested class on startup and runs the methods marked with a test attribute.

```csharp
using Carbon.Test;

namespace Carbon.Plugins;

public partial class Tests
{
	public class ExampleTests
	{
		[Integrations.Test.Assert]
		public void math_still_works(Integrations.Test.Assert test)
		{
			test.IsTrue(1 + 1 == 2, "one plus one is two");
			test.IsNotNull(singleton, "plugin instance exists");
		}

		[Integrations.Test(Timeout = 5000)]
		public void can_fail_with_a_message(Integrations.Test test)
		{
			if (BasePlayer.activePlayerList == null)
			{
				test.Fail("player list is missing");
			}
		}
	}
}
```

- `[Integrations.Test]` runs a method. Call `test.Fail(...)` or `test.Fatal(...)` to fail it. If it returns without failing, it passes.
- `[Integrations.Test.Assert]` adds checks: `IsTrue`, `IsFalse`, `IsNull`, `IsNotNull`.
- A method can return a `Task` for async work. Async tests do not finish on their own: call `test.Complete()` when done, or the test times out.

| Attribute option | Default | What it does |
| --- | --- | --- |
| `Timeout` | `1000` | Maximum run time in milliseconds. `0` turns it off. |
| `CancelOnFail` | `true` | Treat any non-complete result as a fatal failure. |
| `Channel` | `1` | Test bed channel. Used to run groups of tests separately. |

Wrap tests that depend on an optional area in the matching symbol, for example `#if !TESTS_NO_WEBREQUEST`.

## How CI uses the tests

The workflow is `.github/workflows/common-test.yml`. It runs on both `ubuntu-24.04` and `windows-latest`.

| When | What gets tested |
| --- | --- |
| Every pull request (`pull-request.yml`) | The build made from the PR, using its own artifacts. Changes that only touch Markdown are skipped. |
| Every push to `main` (`edge-build.yml`) | The new edge build, after it is published. |
| Every `experimental` and `rust_beta/staging` build | That branch's new build, after it is published. |
| Manually (workflow dispatch) | The published build of the branch you pick, such as `production` or `rust_beta/staging`. |

Production is tested with its `Release` build; other branches use `Debug`. The PR check only passes if the build succeeds and every test passes.

### Profiler tests

The profiler has its own suite in `src/Carbon.Profiler.Tests`. CI runs it on a schedule against Rust's release and staging branches (`profiler-test-release.yml`, `profiler-test-staging.yml`). In Rider, use the `Carbon.Profiler.Tests (DEV+ENV)` run configuration.

## Related

- [Building from source](/devs/project/building-from-source)
- [Contributing](/devs/project/contributing)
- [Repository layout](/devs/project/repository-layout)
