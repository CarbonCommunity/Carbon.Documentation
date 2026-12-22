---
title: Integrating Modules
description: How to use Carbon's built-in modules from your plugins, and how to write and ship your own module.
---

# Integrating Modules

Modules are features built into Carbon, like the admin panel, the color picker or the image database. This page shows how to use them from a plugin, and how to build your own module as a DLL.

If you only want to know what modules are and how to turn them on, see [What are modules?](/owners/modules/what-are-modules).

## Quick start

Get a module with `BaseModule.GetModule<T>()` and call its methods.

```csharp
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("ModuleDemo", "you", "1.0.0")]
public class ModuleDemo : CarbonPlugin
{
    private ColorPickerModule _colorPicker;

    private void OnServerInitialized()
    {
        _colorPicker = BaseModule.GetModule<ColorPickerModule>();
    }

    [ChatCommand("pickcolor")]
    private void PickColor(BasePlayer player, string command, string[] args)
    {
        _colorPicker.Open(player, (hex, raw, alpha) =>
        {
            player.ChatMessage($"You picked {hex} (alpha {alpha})");
        });
    }
}
```

## Getting a module

All modules derive from `BaseModule` (namespace `Carbon.Base`). It has two static helpers:

| Method | What it does |
|---|---|
| `BaseModule.GetModule<T>()` | Returns the loaded module whose type is exactly `T`, or `null`. |
| `BaseModule.FindModule(string name)` | Finds a module by its name, for example `"Vanish"`. Case-insensitive; also matches part of the name. Returns `BaseModule` or `null`. |

Things to know:

- Built-in modules live in the `Carbon.Modules` namespace. Add `using Carbon.Modules;`.
- Modules load before plugins, so you can grab them in `Init` or `OnServerInitialized`. Cache the result in a field.
- `GetModule<T>()` matches the exact type. A subclass of `T` is not returned.

::: info Carbon 3.0
`GetModule<T>()` and `FindModule` still work. 3.0 also adds `Community.Runtime.Modules.Get<T>()`, and `Community.Runtime.ModuleProcessor.Modules` becomes `Community.Runtime.Modules.All`. [Learn more](/devs/project/carbon-3-migration)
:::

## Built-in modules you can use

These core modules are always on. Server owners cannot turn them off, so your plugin can rely on them.

| Module | Class | What you get |
|---|---|---|
| [Color Picker](/devs/modules/color-picker-module) | `ColorPickerModule` | A color picker UI that returns a hex color and alpha. |
| [Date Picker](/devs/modules/date-picker-module) | `DatePickerModule` | A calendar UI that returns a `DateTime`. |
| [File Picker](/devs/modules/file-picker-module) | `FileModule` | A server file browser that returns a file path. |
| [Image Database](/devs/modules/image-db-module) | `ImageDatabaseModule` | Downloads and caches images for your UI, plus QR codes. |
| [Modal](/devs/modules/modal-module) | `ModalModule` | Popup forms with text, number, toggle, color, enum and button fields. |

The admin panel (`AdminModule`) is also a core module, but it is enabled by default rather than forced on, and it is turned off in [Minimal](/owners/features/minimal) builds.

## Optional modules

Optional modules, like Vanish or Stack Manager, ship in `carbon/managed/modules/Carbon.Modules.dll`. The plugin compiler references loaded module assemblies, so plugins can use their public types too.

Optional modules can be off, and Minimal builds don't ship them at all. Always check before you use one:

```csharp
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("VanishCheck", "you", "1.0.0")]
public class VanishCheck : CarbonPlugin
{
    private bool IsVanished(BasePlayer player)
    {
        var vanish = BaseModule.GetModule<VanishModule>();

        // null if the module isn't loaded, IsEnabled() is false if the owner turned it off
        return vanish != null && vanish.IsEnabled() && vanish.IsPlayerVanished(player);
    }
}
```

::: tip
Code that names `VanishModule` only compiles where `Carbon.Modules.dll` is loaded. If you only need to know whether a module is present and on, use `BaseModule.FindModule("Vanish")?.IsEnabled() == true`, which doesn't reference the type.
:::

## Module commands

Owners manage modules with these console commands (auth level 2):

| Command | What it does |
|---|---|
| `c.modules` | Lists all modules. |
| `c.moduleinfo <name>` | Shows hooks, hook times and memory use of a module. |
| `c.setmodule <name> true` | Turns a module on (`false` turns it off). Forced modules can't be changed. |
| `c.loadmodule <name>` | Reloads the module's config and data files from disk. |
| `c.savemodule <name>` | Saves the module's config and data files. |
| `c.reloadmodule <name>` | Disables, reloads and re-enables the module. |

## Creating your own module

A module is a class that derives from `CarbonModule<TConfig, TData>`. You compile it into a DLL and drop it into `carbon/managed/modules`.

Modules are a good fit for server-wide features with a config file and an on/off switch. For most features, a regular [plugin](/devs/creating-your-first-plugin) or an [extension](/devs/features/extensions) is simpler.

### 1. Write the module

```csharp
using System;
using Carbon.Base;
using Oxide.Core;

namespace MyModules;

public class GreeterModule : CarbonModule<GreeterConfig, GreeterData>
{
    public override string Name => "Greeter";               // config goes to carbon/modules/Greeter/
    public override Type Type => typeof(GreeterModule);      // required: used to find hooks and commands
    public override VersionNumber Version => new(1, 0, 0);
    public override bool EnabledByDefault => true;

    // Hook methods work like in plugins. Keep them private.
    private void OnPlayerConnected(BasePlayer player)
    {
        DataInstance.TotalGreetings++;
        player.ChatMessage(ConfigInstance.Message.Replace("{name}", player.displayName));
    }

    public override void OnServerSaved()
    {
        Save(); // writes config.json and data.json
    }
}

public class GreeterConfig
{
    public string Message = "Welcome, {name}!";
}

public class GreeterData
{
    public int TotalGreetings;
}
```

### 2. Add the package entry point

Every module DLL needs one class that implements `IModulePackage`. Without it, Carbon refuses to load the file.

```csharp
using System;
using API.Assembly;

namespace MyModules;

public class Entry : IModulePackage
{
    public void Awake(EventArgs args) { }
    public void OnLoaded(EventArgs args) { }
    public void OnUnloaded(EventArgs args) { }
}
```

::: info Carbon 3.0
`IModulePackage` moves from `API.Assembly` to the `Carbon` namespace. Modules also lose the Oxide-based `Permissions` and `Lang` members. [Learn more](/devs/project/carbon-3-migration)
:::

### 3. Build and install

1. Create a class library that references `Carbon.Common.dll`, `Carbon.SDK.dll` and the Rust assemblies you use. See [Creating your project](/devs/creating-your-project) for the setup.
2. Build the DLL.
3. Copy it into `carbon/managed/modules/`.
4. Restart the server. Module DLLs are only picked up on startup.

On first load Carbon creates `carbon/modules/Greeter/config.json` (and `data.json` if your data type isn't `EmptyModuleData`):

```json
{
  "Enabled": true,
  "Config": {
    "Message": "Welcome, {name}!"
  },
  "Version": "..."
}
```

`Version` is managed by Carbon. When you add or remove fields in your config class, Carbon notices and re-saves the file.

### What a module gets

| Member | What it is |
|---|---|
| `ConfigInstance` | Your `TConfig` object, loaded from `config.json`. |
| `DataInstance` | Your `TData` object, loaded from `data.json`. |
| `ModuleConfiguration.Enabled` | The on/off switch saved in `config.json`. |
| `Save()` / `Load()` / `Reload()` | Write files, read files, or disable-load-enable. |
| `IsEnabled()` / `SetEnabled(bool)` | Read or change the on/off state. |
| `Puts`, `PutsWarn`, `PutsError` | Log with a `[Name]` prefix. |
| `Permissions` | The Oxide permission library (2.x only). |
| `GetDefaultPhrases()` / `GetPhrase(key, playerId)` | Built-in localization. |
| `NextFrame(Action)` | Run code on the next frame. |

Use `EmptyModuleConfig` or `EmptyModuleData` when you don't need a config or data file.

### Behavior flags

Override these to change how your module behaves:

| Property | Default | What it does |
|---|---|---|
| `EnabledByDefault` | `false` | Turn the module on when its config is first created. |
| `ForceEnabled` | `false` | Always on. Owners can't turn it off. |
| `ForceDisabled` | `false` | Always off. Nothing loads. |
| `ForceModded` | `false` | Marks the server as modded while enabled. |
| `ManualCommands` | `false` | Skip automatic registration of command attributes. |
| `ConfigVersionChecks` | `true` | Re-save the config when its structure changes. |

### Lifecycle

Override these to run your own code. Call `base` when you override `OnEnabled`, `OnDisabled` or `OnUnload`.

| Method | When it runs |
|---|---|
| `Init()` | Right after the module is created. |
| `Load()` | Reads config and data. |
| `InitEnd()` | After loading, if enabled. Hooks are found here. |
| `OnEnabled(bool initialized)` | When the module turns on. Commands and hooks are registered here. |
| `OnDisabled(bool initialized)` | When the module turns off. |
| `OnServerInit(bool initial)` | Server finished starting (or the module was enabled later). |
| `OnPostServerInit(bool initial)` | Right after `OnServerInit`. |
| `OnServerSaved()` | Every server save. |
| `OnUnload()` | Unsubscribes hooks and removes commands. |

### Commands in modules

Command attributes work the same as in plugins. They are registered when the module is enabled:

```csharp
[ConsoleCommand("greeter.count")]
[AuthLevel(2)]
private void CountCommand(ConsoleSystem.Arg arg)
{
    arg.ReplyWith($"Greeted {DataInstance.TotalGreetings} players.");
}
```

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Extensions](/devs/features/extensions)
- [Commands](/devs/features/commands)
- [Creating your project](/devs/creating-your-project)
