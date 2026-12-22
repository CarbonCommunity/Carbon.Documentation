---
title: Cookbook
description: Short, copy-paste C# recipes for the most common Carbon plugin tasks.
---

# Cookbook

Short recipes for everyday plugin work: players, entities, commands, permissions, config, timers, UI, web requests and more. Each one is a small method you can paste into your plugin.

If you have never written a plugin, start with [Creating your first plugin](/devs/creating-your-first-plugin) and [Plugin basics](/devs/plugin-basics) first.

## Plugin template

Every recipe below is a method or field that goes inside this class. The `using` lines cover everything the recipes need.

```csharp
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Components;
using Carbon.Modules;
using Newtonsoft.Json;
using Oxide.Core;
using Oxide.Core.Plugins;
using Oxide.Game.Rust.Cui;
using Oxide.Plugins;
using UnityEngine;

namespace Carbon.Plugins;

[Info("CookbookPlugin", "you", "1.0.0")]
[Description("Recipes from the Carbon cookbook.")]
public class CookbookPlugin : CarbonPlugin
{
    private void OnServerInitialized()
    {
        Puts("Ready!");
    }

    // Paste recipes here.
}
```

Some recipes use the same hook (for example `OnServerInitialized` or `Unload`). If you paste more than one of them, merge their bodies into a single method.

::: warning
Don't add `using Oxide.Core.Libraries;`. It has its own `Timer` class, so `Timer` in your plugin becomes ambiguous and won't compile. The web request recipes write `Oxide.Core.Libraries.RequestMethod` in full instead.
:::

Most recipes also work in a regular Oxide `RustPlugin`. The ones that use `CreateCUI()` and LUI need `CarbonPlugin`. The `[Permission]` and `[Cooldown]` command attributes only work on Carbon.

::: info Carbon 3.0
In 3.0, the default Carbon flavor still ships everything used here. The *Carbon Vanilla* flavor has no Oxide APIs, so `permission`, `lang`, `timer`, `webrequest`, `Config` and data files are not available there. [Learn more](/devs/project/carbon-3-migration)
:::

## Players

### Find a player by name or Steam ID

`BasePlayer.FindAwakeOrSleeping` matches a Steam ID, an exact name, or part of a name.

```csharp
private BasePlayer FindPlayer(string nameOrId)
{
    return BasePlayer.FindAwakeOrSleeping(nameOrId);
}

private BasePlayer FindPlayer(ulong steamId)
{
    return BasePlayer.FindByID(steamId);
}
```

### Loop over online players

`BasePlayer.activePlayerList` holds everyone who is connected right now.

```csharp
private void HealEveryone()
{
    foreach (var player in BasePlayer.activePlayerList)
    {
        player.Heal(100f);
    }
}
```

### Send a chat message

Send to one player, or broadcast to everyone.

```csharp
private void Greet(BasePlayer player)
{
    // To one player
    SendReply(player, "Welcome back, {0}!", player.displayName);

    // Same thing, using the Rust API directly
    player.ChatMessage("Have fun!");

    // To everyone on the server
    PrintToChat("{0} joined the server.", player.displayName);
}
```

### Teleport a player

```csharp
private void TeleportToSpawn(BasePlayer player)
{
    var destination = new Vector3(0f, 50f, 0f);
    player.Teleport(destination);
}
```

### Give an item

Use the item's shortname. You can find shortnames on the [Items](/references/items/) page.

```csharp
private void GiveStarterKit(BasePlayer player)
{
    var item = ItemManager.CreateByName("rifle.ak", 1);
    if (item == null)
    {
        PrintWarning("Unknown item shortname.");
        return;
    }

    player.GiveItem(item);
}
```

### Check if a player is an admin

```csharp
private bool IsAdmin(BasePlayer player)
{
    return player.IsAdmin;
}
```

## Entities

### Spawn an entity

Create the entity from a prefab path, then call `Spawn()`. Prefab paths are listed on the [Prefabs](/references/prefabs/) page.

```csharp
private void SpawnBox(Vector3 position)
{
    var entity = GameManager.server.CreateEntity(
        "assets/prefabs/deployable/woodenbox/woodbox_deployed.prefab",
        position,
        Quaternion.identity);

    if (entity == null)
    {
        return;
    }

    entity.Spawn();
}
```

### Find entities near a point

`Vis.Entities` fills a list with every entity of a type inside a radius.

```csharp
private List<BasePlayer> PlayersNear(Vector3 position, float radius)
{
    var players = new List<BasePlayer>();
    Vis.Entities(position, radius, players);
    return players;
}
```

### Remove an entity

`Kill()` destroys the entity for everyone. Check it is still valid first.

```csharp
private void Remove(BaseEntity entity)
{
    if (entity == null || entity.IsDestroyed)
    {
        return;
    }

    entity.Kill();
}
```

## Commands

See [Commands](/devs/features/commands) for every command type and option.

### Chat command

Players type `/hello` in chat.

```csharp
[ChatCommand("hello")]
private void HelloCommand(BasePlayer player, string command, string[] args)
{
    SendReply(player, "Hello, {0}!", player.displayName);
}
```

### Console command

Runs from the F1 console, the server console or RCon. `arg.Player()` is `null` when the server calls it.

```csharp
[ConsoleCommand("cookbook.ping")]
private void PingCommand(ConsoleSystem.Arg arg)
{
    var player = arg.Player();
    var who = player == null ? "server" : player.displayName;

    arg.ReplyWith($"pong ({who})");
}
```

### Read command arguments

```csharp
[ConsoleCommand("cookbook.give")]
private void GiveCommand(ConsoleSystem.Arg arg)
{
    if (!arg.HasArgs(2))
    {
        arg.ReplyWith("Usage: cookbook.give <shortname> <amount>");
        return;
    }

    var shortname = arg.GetString(0);
    var amount = arg.GetInt(1, 1);
    arg.ReplyWith($"You asked for {amount}x {shortname}");
}
```

### Register a command at runtime

Use this when the command name comes from your config.

```csharp
private void OnServerInitialized()
{
    cmd.AddChatCommand("shop", this, nameof(ShopCommand));
}

private void ShopCommand(BasePlayer player, string command, string[] args)
{
    SendReply(player, "The shop is open.");
}
```

### Limit who can run a command

These attributes only work on Carbon. The permission is registered for you, and `Cooldown` is in milliseconds.

```csharp
[ChatCommand("heal"), Permission("cookbookplugin.heal"), Cooldown(10_000)]
private void HealCommand(BasePlayer player, string command, string[] args)
{
    player.Heal(100f);
}
```

## Permissions

See [Permissions](/devs/features/permissions) for groups and more.

### Register a permission

Register permissions when the plugin loads. Permission names are stored in lowercase; prefix them with your plugin name.

```csharp
private const string PermUse = "cookbookplugin.use";

private void Init()
{
    permission.RegisterPermission(PermUse, this);
}
```

::: tip
A `[Permission("...")]` attribute on a command registers the permission for you.
:::

### Check a permission

```csharp
private bool CanUse(BasePlayer player)
{
    return permission.UserHasPermission(player.UserIDString, PermUse);
}
```

### Grant a permission from code

```csharp
private void GrantUse(BasePlayer player)
{
    permission.GrantUserPermission(player.UserIDString, PermUse, this);
}
```

## Config and data

### Typed config file

Carbon saves this to `carbon/configs/CookbookPlugin.json`. It is created with the defaults the first time the plugin loads. More in [Config management](/tutorials/beginners-guide/config-management).

```csharp
private Configuration _config;

private class Configuration
{
    [JsonProperty("Welcome message")]
    public string WelcomeMessage = "Welcome to the server!";

    [JsonProperty("Starter kit enabled")]
    public bool StarterKit = true;
}

protected override void LoadDefaultConfig()
{
    _config = new Configuration();
}

protected override void LoadConfig()
{
    base.LoadConfig();
    _config = Config.ReadObject<Configuration>() ?? new Configuration();
    SaveConfig();
}

protected override void SaveConfig()
{
    Config.WriteObject(_config, true);
}
```

### Save and load data files

Data files go in `carbon/data`. Use them for things that change while the server runs, like player stats.

```csharp
private Dictionary<ulong, int> _kills = new();

private void LoadData()
{
    _kills = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, int>>(Name)
             ?? new Dictionary<ulong, int>();
}

private void SaveData()
{
    Interface.Oxide.DataFileSystem.WriteObject(Name, _kills);
}

private void OnServerSave() => SaveData();
private void Unload() => SaveData();
```

### Keep a secret out of the config file

The [Vault](/devs/features/vault) encrypts a config value on disk. The `#if CARBON` guard keeps the plugin working on Oxide.

```csharp
private class SecretConfig
{
    public string ApiUrl = "https://api.example.com";

#if CARBON
    [JsonConverter(typeof(Vault.Protected))]
#endif
    public string ApiKey = "";
}
```

## Timers

See [Timers](/devs/features/timers) for all timer types.

### Run something once, after a delay

```csharp
private void WarnRestart()
{
    PrintToChat("Restarting in 60 seconds.");
    timer.Once(60f, () => PrintToChat("Restarting now."));
}
```

### Repeat forever, then stop

Keep the timer so you can stop it later. Timers stop on their own when the plugin unloads.

```csharp
private Timer _announcer;

private void StartAnnouncer()
{
    _announcer = timer.Every(300f, () => PrintToChat("Join our Discord!"));
}

private void StopAnnouncer()
{
    _announcer?.Destroy();
}
```

### Repeat a fixed number of times

```csharp
private void Countdown(BasePlayer player)
{
    var remaining = 5;
    timer.Repeat(1f, 5, () => SendReply(player, "{0}...", remaining--));
}
```

### Run on the next frame

Useful inside a hook, when the game has not finished its own work yet.

```csharp
private void OnPlayerRespawned(BasePlayer player)
{
    NextFrame(() => GiveStarterKit(player));
}
```

## UI

Rust UI is sent to the client as elements with a name. Send a new copy to update it, and destroy it by name to close it. Always remove your UI in `Unload`.

### CUI (Oxide style)

Works in any plugin. Builds a panel with a label and a close button.

```csharp
private const string UiName = "cookbook.panel";

private void ShowPanel(BasePlayer player)
{
    var container = new CuiElementContainer();

    container.Add(new CuiPanel
    {
        Image = { Color = "0.1 0.1 0.1 0.9" },
        RectTransform = { AnchorMin = "0.4 0.4", AnchorMax = "0.6 0.6" },
        CursorEnabled = true
    }, "Overlay", UiName);

    container.Add(new CuiLabel
    {
        Text = { Text = "Hello!", FontSize = 18, Align = TextAnchor.MiddleCenter },
        RectTransform = { AnchorMin = "0 0.3", AnchorMax = "1 1" }
    }, UiName);

    container.Add(new CuiButton
    {
        Button = { Close = UiName, Color = "0.8 0.2 0.2 1" },
        Text = { Text = "Close", Align = TextAnchor.MiddleCenter },
        RectTransform = { AnchorMin = "0.3 0.05", AnchorMax = "0.7 0.25" }
    }, UiName);

    CuiHelper.DestroyUi(player, UiName); // remove the old copy first
    CuiHelper.AddUi(player, container);
}

private void Unload()
{
    foreach (var player in BasePlayer.activePlayerList)
    {
        CuiHelper.DestroyUi(player, UiName);
    }
}
```

### LUI (Carbon)

[LUI](/devs/features/lightweight-ui) is Carbon's faster, fluent UI builder. Needs `CarbonPlugin`.

```csharp
private const string LuiName = "cookbook.lui";

private void ShowLui(BasePlayer player)
{
    using var cui = CreateCUI();

    var root = cui.v2.CreateParent(CUI.ClientPanels.Overlay, LuiPosition.MiddleCenter, LuiName);
    root.SetDestroy(LuiName); // replaces the old copy if it is open

    var panel = cui.v2.CreatePanel(root, new LuiOffset(-150, -75, 150, 75), "0.1 0.1 0.1 0.95");
    panel.AddCursor();

    cui.v2.CreateText(panel, LuiPosition.Full, LuiOffset.None, 18, LuiColors.White,
        "Hello from LUI!", TextAnchor.MiddleCenter);

    cui.v2.CreateButton(panel, LuiPosition.UpperRight, new LuiOffset(-30, -30, 0, 0),
        "", "0.8 0.2 0.2 1", isProtected: false)
        .SetButtonClose(LuiName);

    cui.v2.SendUi(player);
}
```

## Images

Carbon's [Image Database](/devs/modules/image-db-module) downloads images once and stores them on the server, so UI can show them by key.

```csharp
private void OnServerInitialized()
{
    var images = BaseModule.GetModule<ImageDatabaseModule>();
    images.Queue("cookbook.logo", "https://example.com/logo.png");
}

private void ShowLogo(BasePlayer player)
{
    var images = BaseModule.GetModule<ImageDatabaseModule>();
    if (!images.HasImage("cookbook.logo"))
    {
        return; // not downloaded yet
    }

    using var cui = CreateCUI();

    var root = cui.v2.CreateParent(CUI.ClientPanels.Hud, LuiPosition.UpperLeft, "cookbook.logo.ui");
    root.SetDestroy("cookbook.logo.ui");

    // Logs a warning and fails if the image is missing, so check HasImage first.
    cui.v2.CreateImageFromDb(root, new LuiOffset(10, -110, 110, -10), "cookbook.logo");

    cui.v2.SendUi(player);
}
```

::: tip
For a one-off image, `cui.v2.CreateUrlImage(...)` takes a URL directly.
:::

## Web requests

See [Web requests](/devs/features/web-requests) for POST, headers and async.

### GET request

The callback gets the HTTP status code and the response body.

```csharp
private void FetchStatus()
{
    webrequest.Enqueue("https://api.example.com/status", null, (code, body) =>
    {
        if (code != 200 || body == null)
        {
            PrintWarning($"Request failed: {code}");
            return;
        }

        Puts($"Status: {body}");
    }, this, Oxide.Core.Libraries.RequestMethod.GET);
}
```

### POST JSON

```csharp
private void PostKill(ulong steamId)
{
    var json = JsonConvert.SerializeObject(new { steamId, time = System.DateTime.UtcNow });
    var headers = new Dictionary<string, string> { ["Content-Type"] = "application/json" };

    webrequest.Enqueue("https://api.example.com/kills", json,
        (code, body) => Puts($"Posted: {code}"),
        this, Oxide.Core.Libraries.RequestMethod.POST, headers);
}
```

## Talking to other plugins

### Call another plugin

`[PluginReference]` fills the field when a plugin with that name is loaded. It is `null` otherwise.

```csharp
[PluginReference]
private Plugin Economics;

private double GetBalance(BasePlayer player)
{
    if (Economics == null)
    {
        return 0;
    }

    return Economics.Call<double>("Balance", player.UserIDString);
}
```

### Expose an API to other plugins

Any method in your plugin can be called by name. Other plugins call it with `Call`.

```csharp
// Other plugins: CookbookPlugin.Call<int>("API_GetKills", player.userID.Get())
private int API_GetKills(ulong steamId)
{
    return _kills.TryGetValue(steamId, out var kills) ? kills : 0;
}
```

### Fire your own hook

Every loaded plugin with a method named `OnCookbookEvent` will be called.

```csharp
private void AnnounceEvent(BasePlayer player)
{
    Interface.CallHook("OnCookbookEvent", player);
}
```

## Hooks

Hooks are methods Carbon calls when something happens in the game. Find them all in the [Hooks reference](/references/hooks/).

### React to a player joining

```csharp
private void OnPlayerConnected(BasePlayer player)
{
    PrintToChat("{0} has joined.", player.displayName);
}

private void OnPlayerDisconnected(BasePlayer player, string reason)
{
    Puts($"{player.displayName} left: {reason}");
}
```

### Block an action

Return any non-`null` value to stop the game from doing the action. Return `null` to let it happen.

```csharp
// Stop players from opening boxes they don't own.
private object CanLootEntity(BasePlayer player, StorageContainer container)
{
    if (container.OwnerID != 0 && container.OwnerID != player.userID)
    {
        SendReply(player, "That isn't yours.");
        return false;
    }

    return null;
}

// Turn off damage to players.
private object OnEntityTakeDamage(BaseCombatEntity entity, HitInfo info)
{
    if (entity is BasePlayer)
    {
        return true;
    }

    return null;
}
```

::: warning
If two plugins return different non-`null` values for the same hook, Carbon logs a conflict. Return `null` whenever you don't need to block.
:::

## Localization

Register your messages in English (and other languages if you have them). Players see the message in their own language when one exists. More in [Localization](/tutorials/beginners-guide/localization).

```csharp
protected override void LoadDefaultMessages()
{
    lang.RegisterMessages(new Dictionary<string, string>
    {
        ["Welcome"] = "Welcome, {0}!",
        ["NoPermission"] = "You can't use this command."
    }, this);

    lang.RegisterMessages(new Dictionary<string, string>
    {
        ["Welcome"] = "Bienvenido, {0}!",
        ["NoPermission"] = "No puedes usar este comando."
    }, this, "es");
}

private string Msg(string key, BasePlayer player, params object[] args)
{
    return string.Format(lang.GetMessage(key, this, player?.UserIDString), args);
}

private void OnPlayerConnected(BasePlayer player)
{
    SendReply(player, Msg("Welcome", player, player.displayName));
}
```

## Logging

### Write to the console

Each message is prefixed with your plugin's title.

```csharp
private void LogExamples()
{
    Puts("Normal message");
    PrintWarning("Something looks wrong");
    PrintError("Something broke");
}
```

### Write to a log file

`LogToFile` appends a line to a dated file in `carbon/logs/CookbookPlugin/`.

```csharp
private void OnPlayerDisconnected(BasePlayer player, string reason)
{
    LogToFile("disconnects", $"{player.displayName} ({player.UserIDString}): {reason}", this);
}
```

## Related

- [Plugin basics](/devs/plugin-basics)
- [Creating hooks](/devs/creating-hooks)
- [Commands](/devs/features/commands)
- [Permissions](/devs/features/permissions)
- [Timers](/devs/features/timers)
- [LUI](/devs/features/lightweight-ui)
- [Web requests](/devs/features/web-requests)
- [Hooks reference](/references/hooks/)
