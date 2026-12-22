---
title: Find what causes lag
description: Find the plugin that slows your server down, in about two minutes, with Carbon's own profiler.
---

# Find what causes lag

You need two minutes and the server console. First look who is suspicious, then record that plugin and read off which part of it is slow.

## Get a suspect

Do this while the server lags. A quiet server tells you nothing.

```console
c.plugins -t
```

The plugin that spent the most time comes first. The numbers count from the moment each plugin loaded, so compare the **hook time** with the **uptime**: 9 seconds after a week is nothing, 9 seconds after ten minutes is your culprit. **hook lag** counts the really long stalls, a second or more.

Also search the console for this line. Carbon prints it whenever a plugin holds up the server for more than a tenth of a second:

```console
hook 'OnEntitySpawned' took longer than 100ms [214ms]
```

The name of the plugin stands in front of it. `[GC]` at the end means the server cleaned up memory in the middle, so the plugin may not be to blame.

## Record it

<Steps>

### Start a 30 second recording

```console
c.profile.plugin Homes 30
```

Use the name of your suspect. Carbon reloads the plugin with measuring built in, records, and reloads it again without. The answer is:

```console
Recompiling 'Homes' with profiler hooks; profiling starts once it has loaded
```

### Wait, then save the result

After the 30 seconds, type:

```console
c.profiler.print
```

You get the path of a file ending in `.cprf` in the folder `carbon/profiles`.

### Open it

Drop the file on the [Profiler](/tools/profiler-panel/). It stays in your browser and isn't uploaded.

</Steps>

## Read the result

Pick your plugin and sort its calls by time.

- **Own time** is what a method did itself. A high value is the slow spot.
- **Total time** includes everything it called. High total with low own time means the cause is further down.
- **Calls** tells you whether something is slow or only happens far too often. A method called 40,000 times in 30 seconds is usually a missing check.
- **Allocated memory** matters when the server hangs for a moment again and again. That is the memory being cleaned up.

Send the file to the plugin's author. It says more than "your plugin lags".

## When no plugin stands out

Record everything at once. First tell the profiler to measure all plugins, then reload them:

```console
c.profiler.track plugin *
c.reload *
c.profile 60
```

After a minute, `c.profiler.print` saves it as before. When you are done, turn the measuring off, because it costs time itself:

```console
c.profiler.untrack plugin *
c.reload *
```

If plugins make up only a small part, it is the game: number of entities, map size or the machine. To see into Rust's own code, set `Enabled` to `true` in `carbon/config.profiler.json`. Then type `c.profiler.track assembly Assembly-CSharp`, restart the server and record as above. Set it back afterwards.

::: details All options of c.profile
`c.profile` without a number records until you type it again. `c.profileabort` stops and throws the recording away.

| Add | Records |
| --- | --- |
| `-c` | Calls |
| `-t` | How long they took |
| `-cm` | Memory used by each call |
| `-am` | Memory by type of object |
| `-gc` | Memory cleanups |
| `-sw` | Where each allocation came from. Slow, only on when you ask for it |

Without any of them you get all except `-sw`. `c.profiler.print` can also write a spreadsheet with `-c`, JSON with `-j` or a text table with `-t`.
:::

## Record without the console

The [browser panel](/owners/web-panel) can start, stop and open recordings.

<For edition="carbon vanilla">

So can the [admin panel](/owners/admin-panel) in the game, behind the purple button at the top right.

</For>
