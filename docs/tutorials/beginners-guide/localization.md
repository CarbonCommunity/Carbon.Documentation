---
title: Localization
description: Put your plugin's chat messages in lang files so server owners can edit them and players see their own language.
header: https://files.facepunch.com/Alistair/128/04/2025/3P09/jungleupdate_jungleruins_22.jpg
date: 2025-07-05T13:42:51.509Z
tags:
    - carbon
    - developer
    - locale
    - oxide
    - tutorial
    - lang
layout: news-layout
sidebar: false
fmContentType: blogpost
category: beginners-guide
published: true
author: Bubbafett
hidden: false
logo: /news/localization.webp
collectionid: 3
---

<NewsSectionTitle text="Introduction" author="bubbafett5611"/>
<NewsSection marginless>

Localization means keeping your plugin's messages in separate lang files instead of hard-coding them. Server owners can then reword or translate them, and each player sees messages in their own game language when a translation exists.

This tutorial shows how to register messages, send them to players, and fill in values like player names.

:::warning Before you start
This tutorial assumes you can create and load a basic plugin and know basic C#. If not, start with [Creating your First Plugin](/tutorials/beginners-guide/first-plugin).
:::

</NewsSection>

<NewsSectionSubtitle text="What are lang files?"/>
<NewsSection marginless>

A lang file is a JSON file of message keys and texts. There is one file per plugin, per language:

| Framework | Location |
| --- | --- |
| Carbon | `carbon/lang/<language>/YourPlugin.json` |
| Oxide | `oxide/lang/<language>/YourPlugin.json` |

`<language>` is a language code such as `en`, `es` or `de`. For example, `carbon/lang/en/HelloThere.json` looks like this:

```json
{
  "Hello": "Hello there!",
  "NoPerm": "You do not have permission to use this command.",
  "Welcome": "Welcome to the server, {0}!"
}
```

Your code only uses the keys (`Hello`, `NoPerm`, `Welcome`). The text comes from the file.

</NewsSection>

<NewsSectionSubtitle text="Step 1: Register your messages"/>
<NewsSection marginless>

Override `LoadDefaultMessages` and pass your default messages to `lang.RegisterMessages`. Carbon calls this method while your plugin loads, before `Init`.

```csharp
using System.Collections.Generic;

protected override void LoadDefaultMessages()
{
    lang.RegisterMessages(new Dictionary<string, string>
    {
        ["Hello"] = "Hello there!",
        ["NoPerm"] = "You do not have permission to use this command.",
        ["Welcome"] = "Welcome to the server, {0}!",
    }, this, "en");
}
```

The first time this runs, Carbon writes `carbon/lang/en/HelloThere.json`.

If the file already exists, Carbon only adds keys that are missing. It never overwrites text the server owner has changed.

To ship more languages, call `RegisterMessages` again with another language code:

```csharp
lang.RegisterMessages(new Dictionary<string, string>
{
    ["Hello"] = "¡Hola!",
    ["NoPerm"] = "No tienes permiso para usar este comando.",
    ["Welcome"] = "¡Bienvenido al servidor, {0}!",
}, this, "es");
```

</NewsSection>

<NewsSectionSubtitle text="Step 2: Get a message for a player"/>
<NewsSection marginless>

Use `lang.GetMessage(key, this, player.UserIDString)` to get the text in that player's language.

Carbon picks the language like this:

1. The player's language. Carbon reads it from their game client when they connect.
2. If there is no text for that language, English (`en`).
3. If there is no English text either, the key itself.

Most plugins add a small helper that also fills in values. `string.Format` replaces `{0}`, `{1}` and so on with the extra arguments:

```csharp
private string GetMsg(string key, BasePlayer player, params object[] args)
{
    string text = lang.GetMessage(key, this, player?.UserIDString);
    return args.Length > 0 ? string.Format(text, args) : text;
}
```

Pass `null` as the player to get the server's default language. Owners set that with the `c.lang` console variable.

</NewsSection>

<NewsSectionSubtitle text="Step 3: Send it"/>
<NewsSection marginless>

Now use the helper in a chat command. The command checks a permission and greets the player by name.

```csharp
private const string PermUse = "hellothere.use";

private void Init()
{
    permission.RegisterPermission(PermUse, this);
}

[ChatCommand("hi")]
private void HiCommand(BasePlayer player, string command, string[] args)
{
    if (!permission.UserHasPermission(player.UserIDString, PermUse))
    {
        player.ChatMessage(GetMsg("NoPerm", player));
        return;
    }

    player.ChatMessage(GetMsg("Hello", player));
    player.ChatMessage(GetMsg("Welcome", player, player.displayName));
}
```

:::tip Registering commands in code
Instead of the `[ChatCommand]` attribute, you can register the command in `Init` with `cmd.AddChatCommand("hi", this, nameof(HiCommand));`. Both work the same.
:::

</NewsSection>

<NewsSectionSubtitle text="The full plugin"/>
<NewsSection marginless>

Save this as `carbon/plugins/HelloThere.cs`.

```csharp
using System.Collections.Generic;

namespace Oxide.Plugins;

[Info("HelloThere", "Bubbafett", "1.0.1")]
[Description("Greets players in their own language.")]
public class HelloThere : RustPlugin
{
    private const string PermUse = "hellothere.use";

    protected override void LoadDefaultMessages()
    {
        lang.RegisterMessages(new Dictionary<string, string>
        {
            ["Hello"] = "Hello there!",
            ["NoPerm"] = "You do not have permission to use this command.",
            ["Welcome"] = "Welcome to the server, {0}!",
        }, this, "en");

        lang.RegisterMessages(new Dictionary<string, string>
        {
            ["Hello"] = "¡Hola!",
            ["NoPerm"] = "No tienes permiso para usar este comando.",
            ["Welcome"] = "¡Bienvenido al servidor, {0}!",
        }, this, "es");
    }

    private void Init()
    {
        permission.RegisterPermission(PermUse, this);
    }

    [ChatCommand("hi")]
    private void HiCommand(BasePlayer player, string command, string[] args)
    {
        if (!permission.UserHasPermission(player.UserIDString, PermUse))
        {
            player.ChatMessage(GetMsg("NoPerm", player));
            return;
        }

        player.ChatMessage(GetMsg("Hello", player));
        player.ChatMessage(GetMsg("Welcome", player, player.displayName));
    }

    private string GetMsg(string key, BasePlayer player, params object[] args)
    {
        string text = lang.GetMessage(key, this, player?.UserIDString);
        return args.Length > 0 ? string.Format(text, args) : text;
    }
}
```

To test it:

1. Save the file. Carbon creates `carbon/lang/en/HelloThere.json` and `carbon/lang/es/HelloThere.json`.
2. Grant yourself the permission: `c.grant user YourName hellothere.use`.
3. Type `/hi` in chat.
4. Change a message in the English file and run `c.reload HelloThere`. Type `/hi` again to see your edit.

::: info Carbon 3.0
Lang files work the same in Carbon 3.0 for `CarbonPlugin` and Oxide plugins. The Carbon Vanilla flavor of 3.0 has no lang system, so `VanillaPlugin` plugins must handle their own messages. [Learn more](/devs/project/carbon-3-migration)
:::

</NewsSection>

<NewsSectionSubtitle text="Next steps"/>
<NewsSection marginless>

- [Hooks](/tutorials/beginners-guide/hooks): react to what happens in the game.
- [Commands](/devs/features/commands): every way to add chat and console commands.
- [Permissions](/devs/features/permissions): more on permissions and groups.

</NewsSection>
