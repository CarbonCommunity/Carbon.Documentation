---
title: Minimal
description: A smaller Carbon build that runs plugins but leaves out Carbon-only features like the Admin panel, optional modules and CarbonAuto.
---

# Minimal

Minimal is a smaller Carbon build. It runs your plugins the same way regular Carbon does, but leaves out Carbon's own extras such as the in-game Admin panel and CarbonAuto.

Pick it if you only want Carbon as a plugin loader and don't plan to use its built-in features.

## Install Minimal

1. Open [Getting Started](/owners/getting-started#releases) and expand the build you want (for example **Production**).
2. Download the **Minimal Build** for your operating system. The files are named `Carbon.Windows.Minimal.zip` and `Carbon.Linux.Minimal.tar.gz`.
3. Install it exactly like a normal Carbon build. See [Installing Carbon](/owners/installing-carbon).

To check which build you're running, type `c.version` in the server console. On Minimal, the output starts with `Carbon Minimal`.

::: tip Updates stay on Minimal
Carbon's self-updater knows which build you run. A Minimal server updates to the next Minimal build. See [Auto Updates](/owners/auto-updates).
:::

## What's different

| Feature | Regular Carbon | Minimal |
| --- | --- | --- |
| Plugins (`.cs` and `.cszip`), hooks and Oxide compatibility | Yes | Yes |
| [WebControlPanel](/owners/features/webcontrolpanel) | Yes | Yes |
| [Profiler](/owners/features/profiler) console commands | Yes | Yes |
| Developer modules plugins rely on ([Color Picker](/owners/modules/color-picker-module), [Date Picker](/owners/modules/date-picker-module), [File Picker](/owners/modules/file-picker-module), [Image DB](/owners/modules/image-db-module), [Modal](/owners/modules/modal-module)) | Yes | Yes |
| [Admin module](/owners/modules/admin-module) (the in-game admin panel) | Yes | No. It is always disabled. |
| [Optional modules](/owners/modules/what-are-modules) (AutoWipe, Gather Manager, Stack Manager, Vanish, Whitelist, Selective EAC) | Yes | No. They aren't shipped. |
| [CarbonAuto](/owners/features/carbonauto) variables (`c.craftingspeedmultiplier_wb1`, `c.custommapname`, and so on) | Yes | No |
| `c.editconfig` (opens the in-game config editor) | Yes | No |

Minimal is compiled with optimizations turned on, like the Release build.

## For plugin developers

Plugins compiled on a Minimal server get the `MINIMAL` conditional symbol. You can use it to skip code that needs a feature Minimal doesn't have:

```csharp
#if !MINIMAL
    // Code that uses the Admin module or CarbonAuto
#endif
```

See [Conditionals](/devs/features/conditionals) for the full list of symbols.

## Related

- [Getting Started](/owners/getting-started)
- [What are modules?](/owners/modules/what-are-modules)
- [CarbonAuto](/owners/features/carbonauto)
- [Flavors and Ferrite (developers)](/devs/project/flavors-and-ferrite)
