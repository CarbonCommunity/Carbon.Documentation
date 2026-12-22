---
title: Commands
description: How to add chat, console, RCon and protected commands to a Carbon plugin, and how to limit who can run them.
---

# Commands

Commands let players and admins talk to your plugin from chat, the F1 console, the server console or RCon.
You add a command by putting an attribute on a method. Carbon registers it when the plugin loads and removes it when the plugin unloads.

## Quick start

```csharp
namespace Carbon.Plugins;

[Info("Greeter", "You", "1.0.0")]
public class Greeter : CarbonPlugin
{
    // Type /hello in chat
    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        player.ChatMessage($"Hello, {player.displayName}!");
    }

    // Type "greeter.ping" in the F1 console, server console or RCon
    [ConsoleCommand("greeter.ping")]
    private void PingCommand(ConsoleSystem.Arg arg)
    {
        arg.ReplyWith("pong");
    }
}
```

::: tip Keep command methods private
Carbon looks for command attributes on **non-public instance methods** only. Use `private` (or `protected`/`internal`). A `public` or `static` method with a command attribute is not registered.
:::

## Command types

| Attribute | Chat | F1 console | Server console & RCon | Use it for |
|-----------|:----:|:----------:|:---------------------:|------------|
| `[ChatCommand("name")]` | Yes | No | No | Player commands typed with `/` |
| `[ConsoleCommand("name")]` | No | Yes | Yes | Admin tools, scripts, binds |
| `[Command("name")]` | Yes | Yes | Yes | One method for every place |
| `[RConCommand("name")]` | No | No | Yes | Server-side commands players can't run |
| `[ProtectedCommand("name")]` | No | Generated name only | Generated name only | Buttons in your own UI |

Every command attribute can be used more than once on the same method, so one method can have several names.

### Chat commands

Players type them in chat with a `/` in front. The method receives the player, the command name and the arguments.

```csharp
[ChatCommand("welcome", "Shows the welcome message")]
private void WelcomeCommand(BasePlayer player, string command, string[] args)
{
    player.ChatMessage("Welcome! Type /help to get started.");
}
```

The second argument (help text) is optional.

### Console commands

They work in the F1 console, the server console and RCon. The method receives a `ConsoleSystem.Arg`.

```csharp
[ConsoleCommand("myplugin.give", "Gives the caller some wood")]
private void GiveCommand(ConsoleSystem.Arg arg)
{
    var player = arg.Player(); // null when run from the server console or RCon
    var amount = arg.GetInt(0, 100);

    if (player == null)
    {
        arg.ReplyWith("Run this in-game.");
        return;
    }

    player.GiveItem(ItemManager.CreateByName("wood", amount));
    arg.ReplyWith($"Gave {amount} wood.");
}
```

`arg.ReplyWith` prints the reply where the command came from. If a player ran it in F1, only that player sees it.

### Universal commands

`[Command]` registers the same method as both a chat command and a console command.
It accepts several names at once.

```csharp
[Command("heal", "h")]
private void HealCommand(BasePlayer player, string command, string[] args)
{
    if (player == null)
    {
        Puts("This command needs a player.");
        return;
    }

    player.Heal(100f);
    player.ChatMessage("Healed.");
}
```

::: warning
`player` is `null` when the command runs from the server console or RCon. Always check it.
:::

### RCon commands

`[RConCommand]` runs from RCon and the server console, never from a player's F1 console. The method receives a `ConsoleSystem.Arg`. Permission, group, auth level and cooldown attributes are ignored here.

```csharp
[RConCommand("myplugin.status")]
private void StatusCommand(ConsoleSystem.Arg arg)
{
    arg.ReplyWith($"{BasePlayer.activePlayerList.Count} players online");
}
```

### Protected commands

A protected command gets a random name that changes every time the server restarts.
Players can't guess it, so they can't run it by hand. Use it for commands that only your UI buttons should call.

Get the real name with `Community.Protect`:

```csharp
[ProtectedCommand("myplugin.claim")]
private void ClaimCommand(ConsoleSystem.Arg arg)
{
    var player = arg.Player();
    player?.ChatMessage("Reward claimed.");
}

private void OnServerInitialized()
{
    // Something like "2839104822" – different after every restart
    var realName = Community.Protect("myplugin.claim");
    Puts($"Protected command name: {realName}");
}
```

Put `Community.Protect("myplugin.claim")` in the command of your UI button. Anything after the first space is kept as arguments, so `Community.Protect("myplugin.claim 5")` gives something like `2839104822 5`.

Carbon's UI helpers can do this for you:

- CUI: `CreateProtectedButton` and `CreateProtectedInputField` protect the command you pass.
- [Lightweight UI](/devs/features/lightweight-ui): `CreateButton` and `CreateInput` protect the command by default (`isProtected = true`).

::: tip
If a command should only ever be called from your UI, make it a `[ProtectedCommand]`.
:::

## Method signatures

Carbon fills in the parameters based on their types.

| Command type | Supported signatures |
|--------------|----------------------|
| Chat, `[Command]` | `(BasePlayer player, string command, string[] args)`, `(IPlayer player, string command, string[] args)`, `(ConsoleSystem.Arg arg)` |
| Console, RCon, protected | `(ConsoleSystem.Arg arg)` |

You can drop trailing parameters you don't need, for example `(BasePlayer player)`.
With `IPlayer`, `player.IsServer` is `true` when the server ran the command.

## Limiting who can run a command

Add these attributes next to the command attribute. They only apply to players. The server console and RCon always pass.

| Attribute | What it does |
|-----------|--------------|
| `[Permission("plugin.use")]` | Player needs this permission (directly or through a group). |
| `[Group("vip")]` | Player must be in this group. |
| `[AuthLevel(2)]` | Player needs at least this Rust auth level. |
| `[Cooldown(5000)]` | Player must wait this many milliseconds between uses. |

### Permission

```csharp
[ConsoleCommand("myplugin.reload"), Permission("myplugin.admin")]
private void ReloadCommand(ConsoleSystem.Arg arg) { }
```

Carbon registers the permission for you if it doesn't exist yet. If you add several `[Permission]` attributes, having **any one** of them is enough.

### Group

```csharp
[ChatCommand("vipkit"), Group("vip"), Group("admin")]
private void VipKitCommand(BasePlayer player, string command, string[] args) { }
```

Being in **any one** of the listed groups is enough.

### AuthLevel

```csharp
[ConsoleCommand("myplugin.wipe"), AuthLevel(2)]
private void WipeCommand(ConsoleSystem.Arg arg) { }
```

| Level | Who |
|:-----:|-----|
| `0` | Player |
| `1` | Moderator (`moderatorid`) |
| `2` | Owner (`ownerid`) |
| `3` | Developer |

### Cooldown

```csharp
// 5 seconds between uses, per player
[ChatCommand("daily"), Cooldown(5_000)]
private void DailyCommand(BasePlayer player, string command, string[] args) { }

// Spamming while on cooldown makes the wait longer
[ChatCommand("report"), Cooldown(10_000, doCooldownPenalty: true)]
private void ReportCommand(BasePlayer player, string command, string[] args) { }
```

The cooldown is per player and per command. Other players are not affected.
Admins (auth level 2 or higher) skip cooldowns when the server owner turns on `c.bypassadmincooldowns`.

### Combining rules

You can stack rules. The player must pass **all** of them.

```csharp
// Needs the permission, owner auth level, and can run it once every 10 seconds
[ChatCommand("announce"),
 Permission("myplugin.announce"),
 AuthLevel(2),
 Cooldown(10_000)]
private void AnnounceCommand(BasePlayer player, string command, string[] args) { }
```

Players who fail a check get a short message in chat (or F1) telling them why.

::: info Carbon 3.0
`[Permission]` and `[Group]` move to the Oxide compatibility package. Carbon 3.0 adds `[Access("name")]`, which uses Carbon's own access system, and lets you write your own rules by deriving from `CommandRuleAttribute`. [Learn more](/devs/project/carbon-3-migration)
:::

## Console variables

Put `[CommandVar]` on a field or property to turn it into a console variable. Typing the name prints the value. Typing the name with a value sets it.

```csharp
[CommandVar("myplugin.maxhomes", "How many homes a player can set")]
[AuthLevel(2)]
private int MaxHomes = 3;
```

Supported types are `string`, `bool`, `int`, `uint`, `float`, `long` and `ulong`.
Use `[CommandVar("name", true)]` to hide the value (it prints as asterisks), which is useful for secrets.

## Adding commands at runtime

If you need to create commands from code (for example from config), use the `cmd` library. This is the same API Oxide plugins use.

```csharp
private void OnServerInitialized()
{
    cmd.AddChatCommand("shop", this, nameof(ShopCommand));
    cmd.AddConsoleCommand("myplugin.shop", this, nameof(ShopConsoleCommand));
}

private void ShopCommand(BasePlayer player, string command, string[] args) { }

private void ShopConsoleCommand(ConsoleSystem.Arg arg) { }
```

`AddChatCommand` and `AddConsoleCommand` also take optional `permissions`, `groups`, `authLevel` and `cooldown` arguments.

## Related

- [Permissions](/devs/features/permissions)
- [Lightweight UI](/devs/features/lightweight-ui)
- [Commands reference](/references/commands/)
- [ConVars reference](/references/convars/)
