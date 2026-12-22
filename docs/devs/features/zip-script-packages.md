---
title: ZIP Scripts & Packages
description: Split one plugin across many files and ship it as a single .cszip archive.
---

# ZIP Scripts & Packages

A `.cszip` file is a ZIP archive that holds one plugin split across several `.cs` files. Use it when a plugin grows too big for one file and `#region` blocks aren't enough.

Carbon compiles every file in the archive together as one plugin. Oxide doesn't support `.cszip`.

## Quick start

1. Split your plugin into files that each declare the same `partial` class.
2. Zip the `.cs` files together.
3. Rename the archive to `MyPlugin.cszip`.
4. Drop it in `carbon/plugins`.

Carbon loads it like any other plugin and reloads it when the file changes.

## Splitting a plugin

### The main file

One file holds the `[Info]` attribute and the base class.

```csharp
// MyPlugin.cs
namespace Carbon.Plugins;

[Info("MyPlugin", "You", "1.0.0")]
public partial class MyPlugin : CarbonPlugin
{
    private void OnServerInitialized()
    {
        Puts("MyPlugin loaded.");
    }
}
```

### The other files

Every other file uses the same namespace and the same `partial` class name. You don't need to repeat the base class.

```csharp
// MyPlugin.Commands.cs
namespace Carbon.Plugins;

public partial class MyPlugin
{
    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        player.ChatMessage("Hello world!");
    }
}
```

```csharp
// MyPlugin.Hooks.cs
namespace Carbon.Plugins;

public partial class MyPlugin
{
    private void OnPlayerConnected(BasePlayer player)
    {
        Puts($"{player.displayName} joined.");
    }
}
```

The file names inside the archive don't matter. A pattern like `MyPlugin.Commands.cs` keeps things easy to find.

## Rules

- Put only `.cs` files in the archive. Every entry is read as source code.
- The archive name doesn't have to match the plugin name, but it helps.
- Folders inside the archive are fine.
- One archive is one plugin.

## Developing with cszip_dev

Zipping after every change is slow. On **Debug builds** of Carbon you can work with plain folders instead:

1. Create a folder in `carbon/plugins/cszip_dev` named after your plugin, for example `carbon/plugins/cszip_dev/MyPlugin`.
2. Put your `.cs` files in it (subfolders are fine).
3. Carbon compiles the folder as one plugin and reloads it whenever any file changes.

![CSZIP Sample](/misc/cszip-sample.webp){width=654px height=247px}

When you're done, zip the folder's contents into a `.cszip` to ship it.

::: warning
`cszip_dev` only works on Debug builds. Release and Minimal builds ignore the folder. Don't use it on a live server.
:::

## Related settings

These keys in `carbon/config.json` control how `.cszip` files are watched.

| Key | Default | What it does |
| --- | --- | --- |
| `Watchers.ZipScriptWatchers` | `true` | Reload `.cszip` plugins (and `cszip_dev` folders) when they change. |
| `Processors.ZipScriptProcessingRate` | `0.5` | Seconds between checks for changed archives. |
| `Watchers.ScriptWatcherOption` | `TopDirectoryOnly` | Set to `AllDirectories` to also load `.cs` and `.cszip` files from subfolders of `carbon/plugins`. Folders named `backups` or `debug` are skipped. |

::: info Carbon 3.0
`.cszip` files and `cszip_dev` folders work the same in 3.0. Behind the scenes, the old script processors were replaced by plugin sources (`Community.Runtime.PluginSources`). [Learn more](/devs/project/carbon-3-migration)
:::

## Related

- [Creating your first plugin](/devs/creating-your-first-plugin)
- [Plugin basics](/devs/plugin-basics)
- [Local server hosting](/devs/local-server-hosting)
