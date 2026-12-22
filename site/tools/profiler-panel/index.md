---
layout: page
title: Profiler
description: Open a recording from Carbon’s profiler and see which plugin takes the most time on your Rust server.
---

<script setup>
import { defineAsyncComponent } from 'vue'
const ProfilerTool = defineAsyncComponent(() => import('@/tools/profiler/ProfilerTool.vue'))
</script>

# Which plugin slows the server down?

Open a recording from Carbon’s profiler. You see how much time each plugin takes, and which of its methods take it.

<ClientOnly>
<ProfilerTool />
</ClientOnly>

<noscript>

This tool reads the recording in your browser and needs JavaScript for that.

</noscript>

## Record your server

Run these in the server console, or in the in-game console (F1) as an admin with auth level 2.

<Steps>

### Track all plugins

```
c.profiler.track plugin *
c.reload *
```

Carbon only records what it tracks, and starts once a plugin is loaded again. `c.reload *` reloads every plugin, so pick a quiet moment. After a restart, run `c.reload *` once more before you record.

### Record while it lags

```
c.profile 60
```

This records for 60 seconds and stops on its own. The console says `[MonoProfiler] Recording ended`. Without a number it runs until you enter `c.profile` again.

### Save the recording

```
c.profiler.print
```

The answer has the path of the file: `Exported profile output at '…'`. It is in `carbon/profiles` and ends in `.cprf`. Copy it to your computer and open it above.

### Stop tracking

```
c.profiler.untrack plugin *
c.reload *
```

Measuring takes a little time on every call, so switch it off when you are done.

</Steps>

## Record one plugin

```
c.profile.plugin MyPlugin 30
```

Carbon reloads the plugin with tracking, records it for 30 seconds and reloads it without. Then save with `c.profiler.print`. This works for plugins that are `.cs` files.

## Read the numbers

- **Time** is what a plugin takes on the main thread, the one that runs the game. Code of the game that a plugin calls counts for the plugin. If a plugin takes 100 ms of every second, a tenth of the server’s time goes there.
- **Memory** is what a plugin asks for, not what it keeps. The more it asks for, the more often the server stops to clean up.
- **Calls** tell you why it’s slow. Many calls means a hook that runs all the time. Few calls with a lot of time means one slow method.

To check a fix, record before and after it for the same length and drop both files here together. The older file counts as the one before.

More about lag on a server is in [Find what causes lag](/owners/performance). For your own plugins, see [Debug and profile](/devs/profiling).
