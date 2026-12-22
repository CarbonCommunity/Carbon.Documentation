---
title: Profiler
description: Find out which plugins, modules or game code are slowing your server down, using Carbon's built-in profiler.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { ChartBarIcon } from 'lucide-vue-next'
</script>

# Profiler

Carbon has a built-in profiler. It records what your server spends its time and memory on, so you can see which plugin or module is causing lag.

Use it when your server's FPS drops, when it stutters, or when you want to check a new plugin before keeping it.

## Quick start: profile one plugin

The fastest way to check a single plugin:

1. In the server console, run:

   ```bash
   c.profile.plugin MyPlugin 30
   ```

   Carbon recompiles `MyPlugin` with profiling turned on, records for 30 seconds, then recompiles it back to normal.
2. When the recording ends, save it:

   ```bash
   c.profiler.print
   ```

   Carbon prints the path of the saved file, for example `carbon/profiles/profile-2026_01_31_142530.cprf`.
3. Open the [Profiler Panel](/tools/profiler-panel/) and drag the `.cprf` file onto the page, or click to pick it.

<CarbonButton :icon="ChartBarIcon" href="/tools/profiler-panel/" text="Open Profiler Panel"/><p></p>

## Quick start: profile the whole server

1. Choose what to track. To track all plugins, run:

   ```bash
   c.profiler.track plugin *
   ```

2. Reload your plugins, or restart the server. Plugins loaded before tracking was turned on are only profiled after they reload.
3. Record for 60 seconds:

   ```bash
   c.profile 60
   ```

4. When it finishes, run `c.profiler.print` and open the file in the [Profiler Panel](/tools/profiler-panel/).

::: tip Record while the problem happens
Profile when the server is busy or lagging. A recording of a quiet server won't show you much.
:::

## Other ways to use it

- **WebControlPanel**: the **Profiler** tab in the [Control Panel](/tools/control-panel/) can start and stop recordings, and list, load or delete saved ones. Recordings stopped from the panel are saved to the profiles folder automatically. See [WebControlPanel](/owners/features/webcontrolpanel).
- **In-game Admin panel**: the [Admin module](/owners/modules/admin-module) has a **Profiler** tab to view results in game.

## Commands

All commands need admin (auth level 2).

| Command | What it does |
| --- | --- |
| `c.profile [seconds] [flags]` | Starts recording. With a duration, it stops by itself. Without one, run `c.profile` again to stop. |
| `c.profile.plugin <name> <seconds> [flags]` | Profiles one plugin for the given time (at least 1 second), then puts it back to normal. Doesn't work on precompiled (`.dll`) plugins. |
| `c.profileabort` | Stops the current recording and throws its data away. |
| `c.profilestatus` | `True` while a recording is running. |
| `c.profiler.print [format]` | Saves the last recording to the profiles folder. See [Output formats](#output-formats). |
| `c.profiler.track <type> <name>` | Adds something to the tracking lists. Type is `assembly`, `plugin`, `module` or `ext`. Use `*` as the name to track everything of that type. |
| `c.profiler.untrack <type> <name>` | Removes something from the tracking lists. |
| `c.profiler.tracks` | Shows everything currently tracked. |
| `c.profiler.recwarns` | `true` (default) prints a reminder every 5 minutes while a recording without a time limit is running. |

Plugin changes from `c.profiler.track` apply when the plugin reloads. Assemblies, modules and extensions need a server restart.

### Recording flags

Add flags to `c.profile` or `c.profile.plugin` to choose what to record. With no flags, Carbon records calls, timings, memory and GC events (everything except `-sw`).

| Flag | Records |
| --- | --- |
| `-c` | Method calls (which code ran and how often). |
| `-t` | Timings for each call. |
| `-cm` | Memory allocated by each call. |
| `-am` | Advanced memory (allocations by type). |
| `-gc` | Garbage collection events. |
| `-sw` | Stack traces for allocations. |

Example: `c.profile 30 -c -t` records calls with timings for 30 seconds.

### Output formats

`c.profiler.print` saves to `carbon/profiles/` with a name like `profile-YYYY_MM_DD_HHMMSS`.

| Option | Format | Open with |
| --- | --- | --- |
| none or `-p` | `.cprf` (Carbon profile) | [Profiler Panel](/tools/profiler-panel/), the Control Panel, or the Admin panel |
| `-j` | `.json` | Any text editor or your own tools |
| `-c` | `.csv` | A spreadsheet |
| `-t` | `.txt` table | A text editor |

To save profiles somewhere else, start the server with `-carbon.profiledir "path"`.

## Config file

The profiler's settings live in `carbon/config.profiler.json`. Carbon creates it on first start:

```json
{
  "Enabled": false,
  "TrackCalls": true,
  "SourceViewer": false,
  "Assemblies": [],
  "Plugins": [],
  "Modules": [],
  "Extensions": [],
  "Harmony": []
}
```

| Key | Default | What it does |
| --- | --- | --- |
| `Enabled` | `false` | Starts the profiler when the server boots, so everything is instrumented from the start. When `false`, the profiler starts the first time you use a profiling command. |
| `TrackCalls` | `true` | Allows recording method calls. `c.profile.plugin` needs this. Changing it needs a restart. |
| `SourceViewer` | `false` | Lets admins view the source of profiled methods in the Admin panel. |
| `Assemblies` | empty | Game and library assemblies to track, for example `Assembly-CSharp`. |
| `Plugins` | empty | Plugin names to track. |
| `Modules` | empty | Carbon module names to track. |
| `Extensions` | empty | Extension names to track. |
| `Harmony` | empty | Harmony mod names to track. |

Use `*` in any list to track everything in it. Edit the file while the server is stopped, or use `c.profiler.track` and `c.profiler.untrack`, which save it for you.

::: warning Profiling has a cost
Tracking more code and recording more flags adds more overhead while recording. Track only what you need, and record for a short time.
:::

## Profiling without Carbon

There is also a standalone version of the profiler for vanilla Rust or Oxide servers. Its recordings open in the same [Profiler Panel](/tools/profiler-panel/). Download it from the [profiler release page](https://github.com/CarbonCommunity/Carbon/releases/tag/profiler_build).

## Related

- [Profiler Panel](/tools/profiler-panel/)
- [Mono profiler for developers](/devs/features/mono-profiler)
- [WebControlPanel](/owners/features/webcontrolpanel)
- [Commands reference](/references/commands/)
