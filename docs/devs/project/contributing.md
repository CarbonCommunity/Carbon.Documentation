---
title: Contributing
description: How to contribute to Carbon, which branch to target, the code conventions to follow, and how to add a community hook.
---

# Contributing

Carbon is open source and accepts pull requests. This page explains which branch to use, how a pull request is checked, and the code rules to follow.
Read it before you open your first pull request.

## Quick start

1. Fork [CarbonCommunity/Carbon](https://github.com/CarbonCommunity/Carbon) and clone your fork.
2. Create a branch from `main`.
3. Run `setup.bat` (or `./setup.sh`) and make your change. See [Building from source](/devs/project/building-from-source).
4. Make sure a **Release** build has no warnings and the tests pass.
5. Open a pull request against `main`.

For bugs and ideas, [open an issue](https://github.com/CarbonCommunity/Carbon/issues) or ask on [Discord](https://discord.gg/carbonmod) first.

## Branches

Each Carbon branch tracks a Rust Steam branch and publishes its own build.

| Carbon branch | Rust branch | Build | What it is |
| --- | --- | --- | --- |
| `main` | `release` | `edge_build` | The main development branch. Carbon 3.0 today. Built on every push. |
| `experimental` | `release` | `experimental_build` | Features being tried out. Usually kept in sync with `main`. Built by hand. |
| `production` | `release` | `production_build` | The stable release (Carbon 2.x today). Built by hand on release day. |
| `rust_beta/release` | `release` | `rustbeta_release_build` | Testing against Rust's release branch. |
| `rust_beta/staging` | `staging` | `rustbeta_staging_build` | Rust's staging (beta) branch. Built daily and on every push. |
| `rust_beta/aux01` ... `aux04` | `aux01` ... `aux04` | `rustbeta_aux01_build` ... | Rust's experimental branches. Limited support. |

**Target `main`** unless your change only makes sense for one of Rust's beta branches. When unsure, use `main`.

## What happens to your pull request

Opening or updating a pull request runs `.github/workflows/pull-request.yml`:

1. **Build**: builds Carbon the same way a release does (`common-build.yml`). Release and Minimal builds treat warnings as errors.
2. **Tests**: runs the end-to-end tests on Linux and Windows against that build (`common-test.yml`). See [Testing](/devs/project/testing).

Changes that only touch Markdown files (and `.gitignore`) skip these checks. Make sure both checks pass. `.github/CODEOWNERS` assigns the maintainers as reviewers.

## Language and platform rules

| Rule | Why |
| --- | --- |
| Target **.NET Framework 4.8** (`net48`). | Rust's server runs Carbon on Unity's Mono runtime. Don't use .NET Core or .NET 5+ only APIs. |
| Use any modern C# syntax. | `LangVersion` is `preview`. Polyfills backfill features like ranges and indexes onto net48. |
| **x64** only. | Rust's dedicated server is 64-bit. |
| Keep Release builds **warning-free**. | `TreatWarningsAsErrors` is on for Release and Minimal. |

### Conditional compilation

Guard code that only applies to one platform or build with these symbols:

| Symbol | Set when |
| --- | --- |
| `WIN` / `UNIX` | Windows build / Linux (`*Unix`) build. Exactly one is always set. |
| `DEBUG` | Debug builds. |
| `MINIMAL` | Minimal builds (no admin panel or modules). |
| `VANILLA` | Carbon Vanilla builds (no Oxide code). |
| `FERRITE` | Carbon for Ferrite builds (Rust's .NET 11 server). |

```csharp
#if UNIX
	var path = "/tmp/carbon";
#else
	var path = "C:\\temp\\carbon";
#endif
```

For engine types that differ between Unity and Ferrite, use the `Engine.` alias (for example `Engine.Vector3`). It points at `UnityEngine` on Mono and `Ferrite` on .NET 11. See [Flavors and Ferrite](/devs/project/flavors-and-ferrite).

### Keep Oxide out of the core (3.0)

In Carbon 3.0, these projects **must not reference Oxide**: `Carbon.Common`, `Carbon.SDK`, `Carbon.Bootstrap`, `Carbon`, `Carbon.Compat`, `Carbon.Modules`, and the Base and Community hooks.

Anything Oxide-specific goes into `Carbon.Oxide`. If Oxide needs something from the core, add a public extension point instead of an Oxide special case. See [Extension points](/devs/project/extension-points).

## Code style

Style is defined in `src/.editorconfig`, and your IDE applies it. Most rules are suggestions, so the build won't stop you: follow them yourself. The most important rules:

- **Tabs** for indentation (size 4).
- **Allman braces**: the opening brace goes on its own line, also before `else`, `catch` and `finally`.
- **File-scoped namespaces**: `namespace Carbon;`
- **`var`** everywhere.
- **Block bodies** for methods and constructors. Expression bodies are fine for properties.
- **Access modifiers** on every non-interface member.
- **CRLF** line endings and **UTF-8 with BOM** for C# files. Shell scripts (`.sh`) use **LF**.
- Lines up to **160** characters.
- Some projects (`Carbon.Common`, `Carbon.Compat`, `Carbon.Oxide`) declare common namespaces in a `GlobalUsings.cs`. Don't import those again.

```csharp
namespace Carbon.Managers;

public class ExampleManager
{
	private readonly List<string> _names = new();

	public int Count => _names.Count;

	public void Add(string name)
	{
		if (string.IsNullOrEmpty(name))
		{
			return;
		}

		_names.Add(name);
	}
}
```

Beyond the rules: **match the code around you**. Carbon is a large codebase. Follow the naming and patterns of the file you are editing.

### Good habits

- Keep systems `public` and overridable. Plugin developers are expected to extend or replace them.
- Keep `Carbon.SDK` small. It holds only low-level types needed below `Carbon.Common`. Prefer concrete public classes in `Carbon.Common` over interfaces with one implementation.
- When you change plugin-facing or `Carbon.Oxide` code, keep it compatible with existing Oxide plugins.
- Keep the GPL v3 copyright header on files that have one.

## Add a community hook

Community hooks are hand-written Harmony patches in `src/Carbon.Hooks/Carbon.Hooks.Community/src`. They are grouped in folders by category (`Entity`, `Player`, `Item`, ...).

Use this when a hook you need does not exist. Oxide's hooks are generated and should not be edited by hand.

```csharp
using Carbon.Hooks;

namespace Carbon.Hooks;

public partial class Category_Entity
{
	public partial class BasePlayer_Entity
	{
		[HookAttribute.Patch("OnChairComfort", "OnChairComfort", typeof(BaseChair), "GetComfort", new System.Type[] { })]

		[MetadataAttribute.Info("Overrides the amount of comfort chairs give to players.")]
		[MetadataAttribute.Parameter("chair", typeof(BaseChair))]
		[MetadataAttribute.Return(typeof(float))]

		public class OnChairComfort : Patch
		{
			public static bool Prefix(ref BaseChair __instance, ref float __result)
			{
				// 3306666476 is the ID of "OnChairComfort" (HookStringPool.GetOrAdd)
				if (HookCaller.CallStaticHook(3306666476, __instance) is float hookValue)
				{
					__result = hookValue;
					return false; // skip the original method
				}

				return true;
			}
		}
	}
}
```

1. Pick the category folder and add one file per hook, named after the hook.
2. Put the class inside `Category_<Category>` and a nested class for the target type.
3. Add `[HookAttribute.Patch]` with the hook name, the Rust type, the method and its parameter types.
4. Add `MetadataAttribute` lines (`Info`, `Parameter`, `Return`, `Category`). They feed the [hooks reference](/references/hooks/).
5. Write a Harmony `Prefix` and/or `Postfix`. Call the hook with `HookCaller.CallStaticHook` and the hook's numeric ID. The ID is a hash of the hook name, from `HookStringPool.GetOrAdd("HookName")`.

This is the real `OnChairComfort` hook from `Entity/OnChairComfort.cs`. A plugin can return a `float` from `OnChairComfort` to change a chair's comfort. Copy the pattern from an existing hook in the same folder, and check the target method's signature in the publicized assemblies in `rust/`.

::: tip
Community hooks are compiled with every Carbon build, so your hook ships in the next edge build after it is merged.
:::

For how hooks are generated, versioned and loaded, see [Hook pipeline](/devs/project/hook-pipeline). For adding hooks from inside a plugin, see [Creating hooks](/devs/creating-hooks).

::: info Carbon 2.x
On `production`, a normal build downloads the published `Carbon.Hooks.Community.dll` from Carbon's CDN instead of shipping your local one. Build with the `HOOKGEN` define to test your own hooks there. Target `main` for new hooks. [What changes in 3.0](/devs/project/carbon-3-migration)
:::

## Related

- [Building from source](/devs/project/building-from-source)
- [Testing](/devs/project/testing)
- [Repository layout](/devs/project/repository-layout)
- [Architecture](/devs/project/architecture)
