---
title: Profiler (Mono)
description: How Carbon's native Mono profiler works, how to configure what it tracks, and how to use it from code.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
</script>

# Profiler (Mono)

Carbon ships a native profiler, written in Rust, that hooks into the Mono runtime. It records method calls, timings, memory allocations and garbage collections for plugins, modules, extensions and game assemblies.

This page covers developer-level details: the config, recording flags, and the C# API. For a step-by-step guide to recording and reading a profile, see [Profiler for owners](/owners/features/profiler).

![Mono Profiler Header](/misc/mono-profiler-header.webp){width=1640px height=502px}

## Quick start

1. Record everything that's tracked for 10 seconds:

   ```bash
   c.profile 10
   ```

2. When it finishes, export the result:

   ```bash
   c.profiler.print
   ```

3. Open the `.cprf` file from `carbon/profiles` in the [Profiler Panel](/tools/profiler-panel/), or view it in the Admin module's Profiler tab.

To profile a single plugin without changing the config:

```bash
c.profile.plugin MyPlugin 10
```

Carbon recompiles the plugin with profiler probes, records for 10 seconds, then recompiles it without them.

## What you can profile

| Category | Examples | Config list |
| --- | --- | --- |
| Game and library assemblies | `Assembly-CSharp`, `Facepunch.*`, `Rust.*`, `UnityEngine.*` | `Assemblies` |
| Plugins | `.cs` and `.cszip` plugins | `Plugins` |
| Modules | Carbon modules | `Modules` |
| Extensions | DLLs in `carbon/extensions` | `Extensions` |
| Harmony mods | DLLs in `HarmonyMods` | `Harmony` |

Only items listed in the config (or added with `c.profiler.track`) are instrumented. `c.profile.plugin` adds a plugin for one recording only.

## Config

The profiler reads `carbon/config.profiler.json`. If the file doesn't exist, it's created with defaults. This example tracks every plugin:

```json
{
  "Enabled": false,
  "TrackCalls": true,
  "SourceViewer": false,
  "Assemblies": [],
  "Plugins": ["*"],
  "Modules": [],
  "Extensions": [],
  "Harmony": []
}
```

| Key | Default | What it does |
| --- | --- | --- |
| `Enabled` | `false` | Start the profiler when the server boots. When `false`, it starts the first time you record, and only code loaded after that point is instrumented. |
| `TrackCalls` | `true` | Instrument method calls. Without it, only allocations and GC are recorded. Restart the server after changing it. |
| `SourceViewer` | `false` | Let authorized users view the source of profiled methods in the Admin module. |
| `Assemblies` | `[]` | Assembly names to track. |
| `Plugins` | `[]` | Plugin names to track. |
| `Modules` | `[]` | Module names to track. |
| `Extensions` | `[]` | Extension assembly names to track. |
| `Harmony` | `[]` | Harmony mod names to track. |

Use `*` in a list to track everything in that category.

::: tip
Set `Enabled` to `true` if you want to profile assemblies, modules or extensions. They load at startup, so the profiler has to be running before they load. Restart the server after changing it.
:::

Plugins are instrumented when they compile, so reloading a plugin is enough to start or stop tracking it.

## Commands

All need auth level 2.

| Command | What it does |
| --- | --- |
| `c.profile [duration] [flags]` | Starts recording. Without a duration, run it again to stop. |
| `c.profile.plugin <name> <duration> [flags]` | Profiles one plugin for a set time. |
| `c.profileabort` | Stops recording and throws the data away. |
| `c.profilestatus` | `true` while recording. |
| `c.profiler.print [-p\|-c\|-j\|-t]` | Exports the last recording to `carbon/profiles`. Proto (`.cprf`, default), CSV, JSON or a text table. |
| `c.profiler.tracks` | Lists everything tracked in the config. |
| `c.profiler.track <assembly\|plugin\|module\|ext> <name>` | Adds an item to the config. |
| `c.profiler.untrack <assembly\|plugin\|module\|ext> <name>` | Removes an item from the config. |
| `c.profiler.recwarns` | Print a reminder every 5 minutes while an open-ended recording runs. Default `true`. |

Use the `-carbon.profiledir <path>` launch switch if you need the exports somewhere else. See the [Switches reference](/references/switches/).

## Recording flags

Flags pick what a recording collects. Pass them after the duration. With no flags, Carbon uses calls, call memory, advanced memory, timings and GC.

| Flag | Name | What it records |
| --- | --- | --- |
| `-c` | `Calls` | Which methods ran and how often. `-t` needs it, and `-cm` needs it (or `-sw`). |
| `-t` | `Timings` | Time spent in each call. Slows the server noticeably while recording. |
| `-cm` | `CallMemory` | Memory allocated by each call. |
| `-am` | `AdvancedMemory` | Allocations grouped by type. |
| `-gc` | `GCEvents` | Garbage collections and pause time. |
| `-sw` | `StackWalkAllocations` | Walks the stack on each allocation to find who made it. Expensive. |

```bash
# Calls and timings only, for 30 seconds
c.profile 30 -c -t
```

Timings are only measured on the main thread.

## Using the profiler from code

The API lives in the static `MonoProfiler` class (`Carbon.Components` namespace). Call it from the main thread.

### Measure allocations in a block

`BeginAllocationScope` and `EndAllocationScope` count the bytes the main thread allocates in between. This works without a recording running.

```csharp
using Carbon.Components;

private void MeasureRebuild()
{
    if (!MonoProfiler.BeginAllocationScope())
    {
        return; // Profiler unavailable or busy recording
    }

    RebuildCache();

    var bytes = MonoProfiler.EndAllocationScope();
    Puts($"RebuildCache allocated {bytes:n0} bytes.");
}
```

- Only call `EndAllocationScope` when `BeginAllocationScope` returned `true`.
- Scopes nest up to 16 deep. Each allocation counts toward the innermost open scope only. Scopes deeper than 16 return `0`.

### Record from code

```csharp
using Carbon.Components;

// Record for 5 seconds with the default flags
MonoProfiler.ToggleProfilingTimed(5f, MonoProfiler.AllFlags, flags =>
{
    var sample = MonoProfiler.Sample.Create();
    sample.Resample();
    Puts(sample.ToTable());
});
```

| Member | What it does |
| --- | --- |
| `MonoProfiler.IsRecording` | `true` while recording. |
| `MonoProfiler.ToggleProfiling(flags)` | Starts or stops recording. |
| `MonoProfiler.ToggleProfilingTimed(seconds, flags, onEnded)` | Records for a set time, then calls `onEnded`. |
| `MonoProfiler.RecordingStopped` | Event raised when a recording stops. |
| `MonoProfiler.Sample.Create()` / `Resample()` | Takes a snapshot of the last recording's results. |
| `Sample.ToProto()` / `ToJson(indented)` / `ToCSV()` / `ToTable()` | Exports a sample. |
| `MonoProfiler.Sample.Load(bytes)` | Loads a `.cprf` file. |
| `sample.Compare(other)` | Compares two samples. |

## Standalone profiler

There is also a standalone build of the profiler that runs as a Harmony mod, without Carbon. Use it on vanilla or Oxide servers. Its recordings can be opened in a Carbon server or the [Profiler Panel](/tools/profiler-panel/).

<CarbonButton href="https://github.com/CarbonCommunity/Carbon/releases/tag/profiler_build" text="Standalone Profiler" external/>

The standalone build uses `carbon.*` commands, such as `carbon.profile`, `carbon.profile_plugin`, `carbon.export_profile` and `carbon.update_profiler`.

::: info Carbon 3.0
On Ferrite (the .NET build of Carbon 3.0), Mono's profiler API isn't available, so `MonoProfiler` uses a managed backend with the same API and data. Game assemblies on disk can't be profiled there; plugins, modules and extensions can. [Learn more](/devs/project/flavors-and-ferrite)
:::

## Related

- [Profiler for server owners](/owners/features/profiler)
- [Profiler Panel](/tools/profiler-panel/)
- [Commands reference](/references/commands/)
