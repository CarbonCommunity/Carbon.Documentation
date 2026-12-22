---
title: File Picker Module
description: Open Carbon's built-in file browser for a player and get the selected server file path back in your plugin.
---

# File Picker Module

The File module shows a player an in-game browser of the server's files. They can open folders, pick a file, or delete files. Use it in admin tools that need to load or choose a file from disk.

![File Picker](/misc/filepicker_a.webp){width=1640px height=502px}

::: danger
Every file in the browser has a **Delete** button. Clicking it twice in quick succession deletes the file from the server. There is no undo. Only open the browser for trusted admins, and limit it to a safe folder.
:::

## Quick start

```csharp
using Carbon.Base;
using Carbon.Core;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("FileDemo", "you", "1.0.0")]
public class FileDemo : CarbonPlugin
{
    [ChatCommand("files")]
    private void FilesCommand(BasePlayer player, string command, string[] args)
    {
        if (!player.IsAdmin) return;

        var dataFolder = Defines.GetDataFolder(); // full path to carbon/data

        BaseModule.GetModule<FileModule>().Open(player, "Pick a data file", dataFolder, dataFolder, "json",
            onConfirm: (p, browser) => p.ChatMessage($"Selected: {browser.SelectedFile}"));
    }
}
```

## Module facts

| | |
|---|---|
| Class | `FileModule` (namespace `Carbon.Modules`) |
| Module name | `File` |
| Always enabled | Yes. Owners can't turn it off. |
| Config | None |
| Source | [FileModule.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modules/FileModule/FileModule.cs) |

## API

### Open

```csharp
public FileModule.FileBrowser Open(BasePlayer player,
    string title,
    string directory,
    string directoryLimit,
    string extension,
    Action<BasePlayer, FileModule.FileBrowser> onConfirm = null,
    Action<BasePlayer, FileModule.FileBrowser> onCancel = null,
    Func<FileModule.FileBrowser.Item, string> onExtraInfo = null)
```

| Parameter | What it does |
|---|---|
| `player` | Who sees the browser. |
| `title` | Header text. |
| `directory` | The folder to open first. |
| `directoryLimit` | The player can only enter folders whose path contains this text. Pass `null` or `""` for no limit. |
| `extension` | Only show files with this extension, without the dot (`"json"`, `"txt"`). Pass `null` or `""` to show all files. |
| `onConfirm` | Runs when the player clicks a file. Read the path from `browser.SelectedFile`. The browser closes first. |
| `onCancel` | Runs when the player closes the browser. |
| `onExtraInfo` | Optional. Return a short text to show next to each entry. |

The browser draws on the next frame. Folders are listed first (A–Z), then files (newest first), with their date and size.

::: tip
Use full paths for `directory` and `directoryLimit`, for example from `Defines.GetDataFolder()` or `Defines.GetConfigsFolder()` (namespace `Carbon.Core`). Relative paths are resolved from the server's working directory.
:::

### Close

```csharp
public void Close(BasePlayer player)
```

Closes the browser for `player`.

### FileBrowser

`Open` returns the `FileModule.FileBrowser` it created. You can change it before it draws.

| Member | What it is |
|---|---|
| `SelectedFile` | Full path of the file the player clicked. Set before `onConfirm` runs. |
| `Title` | Header text. |
| `DirectoryLimit` | The folder limit. |
| `Extension` | The filter, stored with a leading dot. |
| `BackgroundColor` | Background as a Rust color string. Default `"0 0 0 0.99"`. |

`FileBrowser.Item` (passed to `onExtraInfo`) has `Name`, `Path`, `IsDirectory` and `Info` (a `FileInfo`, only set for files).

## Full example

This plugin lets admins pick a JSON file from `carbon/data` and shows its size next to each file.

```csharp
using System.IO;
using Carbon.Base;
using Carbon.Core;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("DataBrowser", "you", "1.0.0")]
[Description("Browse JSON files in carbon/data.")]
public class DataBrowser : CarbonPlugin
{
    [ChatCommand("databrowse")]
    private void BrowseCommand(BasePlayer player, string command, string[] args)
    {
        if (!player.IsAdmin)
        {
            player.ChatMessage("Admins only.");
            return;
        }

        var root = Defines.GetDataFolder();
        var files = BaseModule.GetModule<FileModule>();

        var browser = files.Open(player, "Data files", root, root, "json",
            onConfirm: (p, b) =>
            {
                var text = File.ReadAllText(b.SelectedFile);
                p.ChatMessage($"{Path.GetFileName(b.SelectedFile)}: {text.Length} characters");
            },
            onCancel: (p, b) => p.ChatMessage("Closed."),
            onExtraInfo: item => item.IsDirectory ? "folder" : $"{item.Info.Length / 1024} KB");

        browser.BackgroundColor = "0.1 0.1 0.1 0.98";
    }
}
```

## Related

- [Integrating modules](/devs/modules/integrating-modules)
- [Modal module](/devs/modules/modal-module)
- [File Picker for server owners](/owners/modules/file-picker-module)
