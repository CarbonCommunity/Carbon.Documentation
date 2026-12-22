---
title: Flavors and Ferrite
description: The difference between Carbon, Carbon Vanilla and Carbon for Ferrite, the defines each build uses, and which release each branch publishes.
---

# Flavors and Ferrite

Carbon 3.0 is built in several flavors from the same source. This page explains what each flavor contains, how to build it, which compile defines it sets, and where it gets released. Read it if you build Carbon yourself or write code that must work in every flavor.

::: info Carbon 3.0
Flavors and Ferrite builds only exist on the `main` branch (Carbon 3.0). The stable 2.x line on `production` ships a single flavor that always includes Oxide support.
:::

## The flavors

| Flavor | Runs on | Oxide plugins | Archive name |
| --- | --- | --- | --- |
| **Carbon** (default) | Rust on Unity (Mono) | Yes | `Carbon.<OS>.<Config>` |
| **Carbon Vanilla** | Rust on Unity (Mono) | No | `Carbon.<OS>.<Config>.Vanilla` |
| **Carbon for Ferrite** | Rust's .NET 11 server | Yes | `Carbon.<OS>.<Config>.Ferrite` |
| **Carbon Vanilla for Ferrite** | Rust's .NET 11 server | No | `Carbon.<OS>.<Config>.Ferrite.Vanilla` |

`<OS>` is `Windows` (`.zip`) or `Linux` (`.tar.gz`). `<Config>` is `Debug`, `Release` or `Minimal`.

### Carbon

The default flavor. It ships the Oxide compatibility package (`carbon/managed/packages/Carbon.Oxide.dll`) and the generated Oxide hooks (`Carbon.Hooks.Oxide.dll`). Oxide plugins and extensions work as they did on Carbon 2.x. New plugins made with `c.createplugin` use the `CarbonPlugin` base.

### Carbon Vanilla

The standalone framework, with no Oxide code at all. The Oxide package and Oxide hooks are left out. Plugins derive from `VanillaPlugin` and use only Carbon's own hooks (Base and Community).

Carbon Vanilla has no permissions, lang files, timers, web requests, plugin configs or data files. Plugin developers bring their own. See [Carbon 3.0 migration](/devs/project/carbon-3-migration).

### Carbon for Ferrite

Ferrite is Rust's .NET 11 server: no Mono and no `UnityEngine` assemblies. Carbon for Ferrite targets `net11.0` for any CPU. It can be combined with Vanilla.

Key differences from the Unity build:

- **Boot:** Carbon starts from Ferrite's preloader instead of Doorstop. The archive holds `carbon/` and `preload/Carbon.Ferrite.dll`. You start the server with `RustDedicated` as usual.
- **No changes to server files:** Carbon only writes to `carbon/` and its preload file. Ferrite keeps patched assemblies in `local/preload/patched`.
- **Disable:** `-carbon.disable` (or Ferrite's `--no-preload`) starts the server without Carbon.
- **Fail-safe:** if Carbon fails while preloading, the server stops instead of running half-patched. The error tells you to use `--no-preload` or remove `preload/Carbon.Ferrite.dll` to start without Carbon.
- **Uninstall:** delete `carbon/` and `preload/Carbon.Ferrite.dll`. No need to verify game files.
- **Plugins:** each plugin loads into its own collectible `AssemblyLoadContext`, unloaded when a recompile replaces it.
- **Extensions and modules:** Unity-built assemblies are adapted with Ferrite's `ModFix.FixAssembly`. A changed extension needs a restart.
- **Profiler:** the Mono profiler API doesn't exist on .NET, so `MonoProfiler` uses a managed backend with the same API and data.

## Building each flavor

Run the scripts in `tools/build/win` (`.bat`) or `tools/build/linux` (`.sh`).

| Command | Builds |
| --- | --- |
| `build_debug` / `build_release` / `build_minimal` | Carbon, Carbon Vanilla, and Carbon for Ferrite (Ferrite only if the Rust files have the preloader). |
| `build.bat Debug auto auto` | Carbon only. |
| `build.bat Debug auto auto -vanilla` | Carbon Vanilla only. |
| `build.bat Debug auto auto -ferrite` | Carbon for Ferrite only. |
| `build.bat Debug auto auto -ferrite -vanilla` | Carbon Vanilla for Ferrite. |

Add `_noarchive` to the `build_*` scripts to skip the archive. Output goes to `release/.tmp/<Config><Flavor>`, and archives to `release/`.

The flags map to MSBuild properties:

| Flag | MSBuild property | Effect |
| --- | --- | --- |
| `-vanilla` | `-p:CarbonVanilla=true` | Defines `VANILLA`. Leaves out `Carbon.Oxide` and `Carbon.Hooks.Oxide`. |
| `-ferrite` | `-p:CarbonFerrite=true` | Defines `FERRITE`, targets `net11.0`, builds `src/Carbon.Ferrite.slnf`. |

To build for Ferrite you need Ferrite's assemblies. `update` downloads them into `rust/windows_ferrite` and `rust/linux_ferrite`. Pass `-unity` to skip Ferrite, or a Ferrite branch (`update new-engine`) to get only that one.

`tools/build/win/test_server.bat -ferrite` builds Carbon for Ferrite, deploys it to a server under `.tmp/servers/<branch>` and starts it.

## Compile defines

Use these with `#if` in shared code.

| Define | Set when |
| --- | --- |
| `WIN` / `UNIX` | Windows configs / `*Unix` configs. One is always set. |
| `DEBUG` | `Debug` and `DebugUnix`. |
| `MINIMAL` | `Minimal` and `MinimalUnix` (trimmed build). |
| `VANILLA` | Carbon Vanilla. |
| `FERRITE` | Carbon for Ferrite. |
| `EDGE`, `EXPERIMENTAL`, `PROD`, `RUST_RELEASE`, `RUST_STAGING`, `RUST_AUX01`…`RUST_AUX04` | The release channel, taken from the git branch when the define argument is `auto`. |
| `HOOKGEN` | Compile `Carbon.Hooks.Oxide` from generated source instead of downloading it. |
| `PINNED_HOOKS` | Never download hooks at runtime. Always load the shipped ones. No standard build script sets it. |

`Release` has no define of its own. `Release` and `Minimal` treat warnings as errors.

### Writing code for Unity and Ferrite

Ferrite's engine types have different names. Shared code uses `Engine.X` for a qualified engine type. It resolves to `UnityEngine.X` or `Ferrite.X` (see `src/.msbuild/EngineGlobalUsings.cs`). Use `#if FERRITE` where the runtimes really differ.

```csharp
// Works in both builds
Engine.Object.DontDestroyOnLoad(gameObject);

#if FERRITE
var startup = Assembly.LoadFrom(path);
#else
var startup = Assembly.Load(File.ReadAllBytes(path));
#endif
```

## Releases

Every build workflow run publishes a Unity release and a Ferrite release from the same commit and version. Their notes link to each other.

| Carbon branch | Rust branch | Unity release | Ferrite branch | Ferrite release |
| --- | --- | --- | --- | --- |
| `main` | `release` | `edge_build` | `new-engine-release` | `edge_ferrite_build` |
| `production` | `release` | `production_build` | `new-engine-release` | `production_ferrite_build` |
| `experimental` | selected | `experimental_build` | follows the Rust branch | `experimental_ferrite_build` |
| `rust_beta/release` | `release` | `rustbeta_release_build` | `new-engine-release` | `rustbeta_release_ferrite_build` |
| `rust_beta/staging` | `staging` | `rustbeta_staging_build` | `new-engine-staging` | `rustbeta_staging_ferrite_build` |

Notes:

- `production` is built from Rust's `release` branch right before Rust moves it to `public`. The Ferrite counterpart of `public` is `new-engine`.
- Rust's `aux` branches (`rustbeta_aux01_build` and so on) have no Ferrite counterpart and skip Ferrite.
- If a Ferrite branch ships without the preloader (`Ferrite.Mods.Preload.dll`), the workflow skips Ferrite with a warning and tries again on the next run.
- Each flavor's archives are attached to its release. Self-updating stays on the installed flavor: a Vanilla server updates to Vanilla, a Ferrite server to Ferrite.
- Ferrite builds find their release through `https://api.carbonmod.gg/releases`, or the GitHub release's `.info` file if the API is unreachable.

Hooks follow the same split. One `hook-build.yml` run builds Unity and Ferrite hooks from the same `Rust.opj`, under the same protocol. See [Hook pipeline](/devs/project/hook-pipeline).

## Related

- [Architecture](/devs/project/architecture)
- [Building from source](/devs/project/building-from-source)
- [Carbon 3.0 migration](/devs/project/carbon-3-migration)
- [Carbon 3.0 for server owners](/owners/carbon-3)
- [Minimal build](/owners/features/minimal)
- [Release notes](/references/release-notes/)
