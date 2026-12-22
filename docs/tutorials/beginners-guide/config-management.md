---
title: Configuration Management
description: Create, load, save and update a JSON config file for your plugin so server owners can change its settings.
header: https://files.facepunch.com/paddy/20250221/hopper_01.jpg
date: 2025-07-04T21:52:21.879Z
tags:
    - tutorial
    - configuration
    - management
    - developer
    - carbon
    - oxide
layout: news-layout
sidebar: false
fmContentType: blogpost
category: beginners-guide
published: true
author: Bubbafett
hidden: false
logo: /news/config-manage.webp
collectionid: 2
---

<NewsSectionTitle text="Introduction" author="bubbafett5611"/>
<NewsSection marginless>

A config file lets server owners change your plugin's settings without editing your code. This tutorial shows you how to create one, load it, and add new options later without breaking existing servers.

:::warning Before you start
This tutorial assumes you can create and load a basic plugin and know basic C# (classes, fields, methods). If not, start with [Creating your First Plugin](/tutorials/beginners-guide/first-plugin).
:::

</NewsSection>

<NewsSectionSubtitle text="What is a config file?"/>
<NewsSection marginless>

A config file is a JSON file named after your plugin's class. Carbon keeps them in one folder:

| Framework | Location |
| --- | --- |
| Carbon | `carbon/configs/YourPlugin.json` |
| Oxide | `oxide/config/YourPlugin.json` |

The code in this tutorial works on both.

By the end, the plugin we build will create this file:

```json
{
  "Permission": "coolplugin.use",
  "Announce joins": true,
  "Config version (do not change)": 2
}
```

</NewsSection>

<NewsSectionSubtitle text="Step 1: Describe your settings"/>
<NewsSection marginless>

Make a class that holds every setting. Each field becomes a key in the JSON file. The value you give the field is its default.

```csharp
using Newtonsoft.Json;

public class Configuration
{
    [JsonProperty("Permission")]
    public string UsePermission = "coolplugin.use";

    [JsonProperty("Config version (do not change)", Order = int.MaxValue)]
    public int ConfigVersion = 1;
}
```

- `[JsonProperty("...")]` sets the name owners see in the file. Use clear, readable names.
- `Order = int.MaxValue` puts the version at the bottom of the file.
- `ConfigVersion` lets you update old config files later. We'll use it in Step 4.

Put this class inside your plugin class, and add a field to hold the loaded values:

```csharp
private Configuration _config;
```

</NewsSection>

<NewsSectionSubtitle text="Step 2: Load and save"/>
<NewsSection marginless>

Override three methods from the plugin base class. Carbon calls them for you when the plugin loads.

```csharp
protected override void LoadDefaultConfig()
{
    // Called when no config file exists yet
    _config = new Configuration();
}

protected override void SaveConfig()
{
    Config.WriteObject(_config, true);
}

protected override void LoadConfig()
{
    base.LoadConfig(); // Creates the file from LoadDefaultConfig if it's missing

    try
    {
        _config = Config.ReadObject<Configuration>();
        if (_config == null)
        {
            throw new JsonException("Config is empty");
        }
    }
    catch (Exception ex)
    {
        PrintError($"Config file is invalid, using defaults: {ex.Message}");
        _config = new Configuration();
        return; // Don't overwrite the owner's broken file
    }

    SaveConfig(); // Writes any new options back to the file
}
```

Here is what happens when the plugin loads:

1. `base.LoadConfig()` checks for the file. If it's missing, Carbon calls `LoadDefaultConfig` and then `SaveConfig`, which writes your defaults.
2. `Config.ReadObject<Configuration>()` reads the file into your class.
3. If the JSON is broken (for example, a missing comma), the plugin logs an error and runs with defaults instead of crashing.
4. `SaveConfig()` writes the file back. Any option missing from the file is added with its default value.

`Config` is a `DynamicConfigFile` that every plugin already has. It points to your plugin's config file.

Carbon loads the config before `Init` runs, so `_config` is ready in every hook.

</NewsSection>

<NewsSectionSubtitle text="Step 3: Use the values"/>
<NewsSection marginless>

Read settings from `_config` anywhere in your plugin. Here we register the permission from the config and check it when a player joins.

```csharp
private void Init()
{
    permission.RegisterPermission(_config.UsePermission, this);
}

private void OnPlayerConnected(BasePlayer player)
{
    if (permission.UserHasPermission(player.UserIDString, _config.UsePermission))
    {
        server.Broadcast($"{player.displayName} joined with Cool Plugin features!");
    }
}
```

Now the owner can rename the permission in the config, reload the plugin, and the new name is used.

:::tip Permission names
Carbon stores permission names in lowercase. Start them with your plugin name, like `coolplugin.use`, so they don't clash with other plugins.
:::

</NewsSection>

<NewsSectionSubtitle text="Step 4: Add options later"/>
<NewsSection marginless>

After you release your plugin, you will want to add new settings. Add a field with a default value:

```csharp
public class Configuration
{
    [JsonProperty("Permission")]
    public string UsePermission = "coolplugin.use";

    [JsonProperty("Announce joins")] // [!code ++]
    public bool AnnounceJoins = true; // [!code ++]

    [JsonProperty("Config version (do not change)", Order = int.MaxValue)]
    public int ConfigVersion = 2; // [!code ++]
}
```

You don't need any extra code for this. When an old file is loaded, the missing `Announce joins` key gets its default value, and `SaveConfig()` writes it to the file.

Use `ConfigVersion` when you need to **change** something in existing files. For example, renaming a key or changing a default. Compare the version in the file with the current one and fix things up:

```csharp
private const int CurrentConfigVersion = 2;

private void UpdateConfig()
{
    if (_config.ConfigVersion >= CurrentConfigVersion)
    {
        return;
    }

    PrintWarning("Outdated config file detected. Updating...");

    // Example: version 1 configs used a different default permission
    if (_config.ConfigVersion < 2 && _config.UsePermission == "CoolPlugin.use")
    {
        _config.UsePermission = "coolplugin.use";
    }

    _config.ConfigVersion = CurrentConfigVersion;
}
```

Call `UpdateConfig()` in `LoadConfig`, just before the final `SaveConfig()`.

</NewsSection>

<NewsSectionSubtitle text="The full plugin"/>
<NewsSection marginless>

Save this as `carbon/plugins/CoolPlugin.cs`. It creates `carbon/configs/CoolPlugin.json`.

```csharp
using System;
using Newtonsoft.Json;

namespace Oxide.Plugins;

[Info("CoolPlugin", "Bubbafett", "1.0.1")]
[Description("Announces when players with a permission join.")]
public class CoolPlugin : RustPlugin
{
    #region Config

    private const int CurrentConfigVersion = 2;
    private Configuration _config;

    public class Configuration
    {
        [JsonProperty("Permission")]
        public string UsePermission = "coolplugin.use";

        [JsonProperty("Announce joins")]
        public bool AnnounceJoins = true;

        [JsonProperty("Config version (do not change)", Order = int.MaxValue)]
        public int ConfigVersion = CurrentConfigVersion;
    }

    protected override void LoadDefaultConfig() => _config = new Configuration();

    protected override void SaveConfig() => Config.WriteObject(_config, true);

    protected override void LoadConfig()
    {
        base.LoadConfig();

        try
        {
            _config = Config.ReadObject<Configuration>();
            if (_config == null)
            {
                throw new JsonException("Config is empty");
            }
        }
        catch (Exception ex)
        {
            PrintError($"Config file is invalid, using defaults: {ex.Message}");
            _config = new Configuration();
            return;
        }

        UpdateConfig();
        SaveConfig();
    }

    private void UpdateConfig()
    {
        if (_config.ConfigVersion >= CurrentConfigVersion)
        {
            return;
        }

        PrintWarning("Outdated config file detected. Updating...");
        _config.ConfigVersion = CurrentConfigVersion;
    }

    #endregion

    #region Hooks

    private void Init()
    {
        permission.RegisterPermission(_config.UsePermission, this);
    }

    private void OnPlayerConnected(BasePlayer player)
    {
        if (!_config.AnnounceJoins)
        {
            return;
        }

        if (permission.UserHasPermission(player.UserIDString, _config.UsePermission))
        {
            server.Broadcast($"{player.displayName} joined with Cool Plugin features!");
        }
    }

    #endregion
}
```

To test it:

1. Save the file. Carbon loads the plugin and creates the config file.
2. Grant yourself the permission: `c.grant user YourName coolplugin.use`.
3. Reconnect. You should see the announcement in chat.
4. Set `"Announce joins"` to `false` in the config, run `c.reload CoolPlugin`, and reconnect. No announcement.

::: info Carbon 3.0
Configs work the same in Carbon 3.0 for `CarbonPlugin` and Oxide plugins. The Carbon Vanilla flavor of 3.0 has no plugin config system, so `VanillaPlugin` plugins must store their own settings. [Learn more](/devs/project/carbon-3-migration)
:::

</NewsSection>

<NewsSectionSubtitle text="Thanks!"/>
<NewsSection marginless>

This tutorial was made possible thanks to community members who offered help and support.

**Special thanks to:**
- **ViolationHandler.exe** - How to update the config as the plugin updates
- **Raul** - Setting the config field in `LoadDefaultConfig()`
- **Whispers88** - General config handling

</NewsSection>

<NewsSectionSubtitle text="Next steps"/>
<NewsSection marginless>

- [Localization](/tutorials/beginners-guide/localization): translatable chat messages.
- [Permissions](/devs/features/permissions): more on Carbon's permission system.
- [Cookbook](/devs/cookbook): short snippets for common plugin tasks.

</NewsSection>
