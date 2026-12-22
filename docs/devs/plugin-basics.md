---
title: Plugin Basics
description: The core building blocks of a Carbon plugin, from base classes and lifecycle hooks to configs, data files and console commands.
---

# Plugin Basics

This page covers the pieces every Carbon plugin uses: base classes, required attributes, lifecycle hooks, configs, data files, language files, talking to other plugins and logging.
Read it after [Creating Your First Plugin](/devs/creating-your-first-plugin), or keep it open as a reference while you work.

## Quick start

Save this as `carbon/plugins/HelloWorld.cs` on a server running Carbon. Carbon compiles and loads it within a few seconds.

```csharp
namespace Carbon.Plugins;

[Info("HelloWorld", "YourName", "1.0.0")]
[Description("Says hello when the server is ready.")]
public class HelloWorld : CarbonPlugin
{
    private void OnServerInitialized(bool initial)
    {
        Puts("Hello world!");
    }
}
```

You should see `[HelloWorld] Hello world!` in the server console.

::: tip
Run `c.createplugin "MyPlugin" "YourName" "What it does"` in the server console. Carbon writes a ready-to-edit `CarbonPlugin` template to `carbon/plugins/MyPlugin.cs`.
:::

## Base classes

Your plugin class must derive from one of these:

| Base class | Namespace | Use it when |
| --- | --- | --- |
| `CarbonPlugin` | `Carbon.Plugins` | You write a new plugin for Carbon. It has everything `RustPlugin` has, plus Carbon extras like `CreateCUI()` and command cooldown helpers. |
| `RustPlugin` | `Oxide.Plugins` | You want the plugin to also run on Oxide. |
| `CovalencePlugin` | `Oxide.Plugins` | You are porting an Oxide plugin that uses the Covalence API (`IPlayer`, universal commands). Supported for compatibility. |

All three have the same Oxide libraries: `permission`, `lang`, `timer`, `webrequest`, `cmd`, `plugins`, `covalence` and `Config`.

Put the class in `namespace Carbon.Plugins` or `namespace Oxide.Plugins`. One class per file, and the class name should match the file name.

::: info Carbon 3.0
3.0 adds `VanillaPlugin`, a base class with only hooks, commands and CUI. It has no Oxide libraries (no `permission`, `lang`, `timer` or `Config`). `CarbonPlugin` and `RustPlugin` keep working as before. [Learn more](/devs/project/carbon-3-migration)
:::

## Plugin attributes

| Attribute | Required | What it does |
| --- | --- | --- |
| `[Info("Title", "Author", "1.0.0")]` | Yes | Sets the plugin's title, author and version. Carbon refuses to load a plugin without it. |
| `[Description("...")]` | No | A one-line description of what the plugin does. |

The version can be a string (`"1.0.0"`) or a number (`1.0`).

## Lifecycle hooks

Carbon calls these hooks on your plugin, in this order. All of them are optional.

| Order | Hook | When it runs | Typical use |
| --- | --- | --- | --- |
| 1 | `LoadDefaultConfig()` | Only when the plugin's config file doesn't exist yet. | Write default config values. |
| 2 | `LoadDefaultMessages()` | Once, before `Init`. | Register language messages. |
| 3 | `Init()` | Right after the config is loaded. The server may not be ready yet. | Register permissions, read config, set up fields. |
| 4 | `Loaded()` (and `OnLoaded()`) | Right after `Init`. | Same as `Init`. Both exist for Oxide compatibility. |
| 5 | `OnServerInitialized(bool initial)` | When the server finishes starting. If the server is already running (for example after `c.reload`), it runs right after `Loaded`. `initial` is `true` only on the first load since startup. | Anything that touches the world, entities or players. |
| 6 | `Unload()` | When the plugin is unloaded or reloaded, or the server shuts down. | Destroy UI, save data, clean up. |

```csharp
namespace Carbon.Plugins;

[Info("Lifecycle", "YourName", "1.0.0")]
public class Lifecycle : CarbonPlugin
{
    private void Init() => Puts("Init");

    private void Loaded() => Puts("Loaded");

    private void OnServerInitialized(bool initial) => Puts($"Server ready (first load: {initial})");

    private void Unload() => Puts("Unloaded");
}
```

::: tip
Write hooks as `private` methods. That's the convention Carbon and Oxide look for. Find every available hook in the [hooks reference](/references/hooks/).
:::

## Where plugin files go

| Folder | What goes there |
| --- | --- |
| `carbon/plugins` | Your `.cs` plugin files (and `.cszip` packages). |
| `carbon/configs` | Plugin config files, one `PluginName.json` each. |
| `carbon/data` | Data files your plugin writes. |
| `carbon/lang` | Language files, in one folder per language (`carbon/lang/en/PluginName.json`). |
| `carbon/logs` | Log files written with `LogToFile`. |

Server owners can move these folders with startup switches like `-carbon.scriptdir`. See [switches](/references/switches/).

## Hot reload

Carbon watches `carbon/plugins` for changes. When script watchers are on (the default):

- Save a file and Carbon recompiles and reloads that plugin.
- Add a new file and Carbon loads it.
- Delete a file and Carbon unloads the plugin.

If a plugin fails to compile, Carbon prints the errors to the console and keeps the server running.

| Command | Default | What it does |
| --- | --- | --- |
| `c.scriptwatchers` | `true` | Turns file watching on or off. When off, use `c.load` and `c.unload`. |
| `c.scriptwatchersoption` | `0` | `0` watches only the top of `carbon/plugins`. `1` also watches subfolders. |

## Config files

The simplest approach is a typed class. Carbon saves it as `carbon/configs/PluginName.json`.

```csharp
namespace Carbon.Plugins;

[Info("ConfigExample", "YourName", "1.0.0")]
public class ConfigExample : CarbonPlugin
{
    private Configuration config;

    private class Configuration
    {
        public string WelcomeMessage = "Welcome to the server!";
        public int MaxHomes = 3;
    }

    // Runs only when the config file doesn't exist yet
    protected override void LoadDefaultConfig()
    {
        config = new Configuration();
    }

    protected override void LoadConfig()
    {
        base.LoadConfig();
        config = Config.ReadObject<Configuration>();
        SaveConfig(); // writes any new fields back to the file
    }

    protected override void SaveConfig() => Config.WriteObject(config);
}
```

Owners can reload a config without reloading the plugin with `c.reloadconfig PluginName`. Reloading the plugin is safer.

## Data files

Use data files for things your plugin writes at runtime, like player stats. They live in `carbon/data`.

```csharp
using System.Collections.Generic;
using Oxide.Core;

namespace Carbon.Plugins;

[Info("DataExample", "YourName", "1.0.0")]
public class DataExample : CarbonPlugin
{
    private Dictionary<ulong, int> kills;

    private void Init()
    {
        // Reads carbon/data/DataExample.json, or returns an empty dictionary
        kills = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, int>>(Name);
    }

    private void Unload() => SaveData();

    private void OnServerSave() => SaveData();

    private void SaveData()
    {
        Interface.Oxide.DataFileSystem.WriteObject(Name, kills);
    }
}
```

## Language files

Register messages in `LoadDefaultMessages`, then look them up per player. Carbon writes the defaults to `carbon/lang/en/PluginName.json` so owners can translate them.

```csharp
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("LangExample", "YourName", "1.0.0")]
public class LangExample : CarbonPlugin
{
    protected override void LoadDefaultMessages()
    {
        lang.RegisterMessages(new Dictionary<string, string>
        {
            ["Welcome"] = "Welcome, {0}!"
        }, this);
    }

    private void OnPlayerConnected(BasePlayer player)
    {
        var message = lang.GetMessage("Welcome", this, player.UserIDString);
        player.ChatMessage(string.Format(message, player.displayName));
    }
}
```

## Calling other plugins

Add a field with `[PluginReference]`. Carbon fills it in when the other plugin is loaded, and sets it to `null` when it isn't. The field name must match the other plugin's name, or pass the name to the attribute.

```csharp
using Oxide.Core.Plugins;

namespace Carbon.Plugins;

[Info("ShopExample", "YourName", "1.0.0")]
public class ShopExample : CarbonPlugin
{
    [PluginReference]
    private Plugin Economics;

    private double GetBalance(BasePlayer player)
    {
        // Call returns default (0) if Economics isn't loaded or doesn't return a double
        return Economics?.Call<double>("Balance", player.UserIDString) ?? 0;
    }
}
```

`[PluginReference]` options:

| Option | What it does |
| --- | --- |
| `Name` | The plugin to look up, if it differs from the field name. |
| `MinVersion` | Refuse to load if the other plugin is older than this version. |
| `IsRequired` | Refuse to load until the other plugin is loaded. |

To let other plugins call yours, add a `private` method. Its name is what they pass to `Call`.

To raise your own hook for every plugin to listen to, call `Interface.CallHook("OnMyEvent", arg1, arg2)` (add `using Oxide.Core;`).

## Logging

| Method | Output |
| --- | --- |
| `Puts("message")` | Normal console line, prefixed with `[PluginTitle]`. |
| `PrintWarning("message")` | Yellow warning line. |
| `PrintError("message")` | Red error line. |
| `LogToFile("file", "text", this)` | Appends a timestamped line to `carbon/logs/PluginName/pluginname_file-YYYY-MM-DD.txt`. |
| `PrintToChat(player, "message")` | Chat message to one player. Leave out the player to message everyone. |

All of them accept format arguments, for example `Puts("{0} joined", player.displayName)`.

## Console commands for developers

Run these in the server console or RCON. They need auth level 2 when run by a player.

| Command | What it does |
| --- | --- |
| `c.plugins` | Lists loaded plugins. |
| `c.load PluginName` | Loads a plugin. `c.load *` loads all. |
| `c.unload PluginName` | Unloads a plugin and marks it ignored until you load it again. `c.unload *` unloads all. |
| `c.reload PluginName` | Reloads a plugin. `c.reload *` reloads all. |
| `c.plugininfo PluginName` | Shows a plugin's hooks, hook times and memory use. |
| `c.plugincmds PluginName` | Lists a plugin's chat and console commands. |
| `c.reloadconfig PluginName` | Reloads a plugin's config file without reloading the plugin. |
| `c.createplugin "Name" "Author" "Description"` | Creates a new plugin file from a template. |
| `c.hooks` | Lists hooks and how many plugins use them. |

`c.load`, `c.unload` and `c.reload` accept several names at once, for example `c.reload PluginA PluginB`. See every command in the [commands reference](/references/commands/).

## Related

- [Creating Your First Plugin](/devs/creating-your-first-plugin)
- [Commands](/devs/features/commands)
- [Permissions](/devs/features/permissions)
- [Timers](/devs/features/timers)
- [Creating Hooks](/devs/creating-hooks)
- [Hooks reference](/references/hooks/)
