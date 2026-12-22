---
title: Creating your First Plugin
description: Build a small Carbon plugin step by step, from an empty file to one that reacts to players.
header: https://files.facepunch.com/Alistair/103/07/2025/9944/vlcsnap-2025-07-03-08h13m45s177-min.png
date: 2025-07-05T21:45:36.805Z
tags:
    - tutorial
    - first plugin
    - developer
    - carbon
layout: news-layout
sidebar: false
fmContentType: blogpost
category: beginners-guide
published: true
author: Bubbafett
hidden: false
logo: /news/first-plugin.webp
collectionid: 1
---

<NewsSectionTitle text="Introduction" author="bubbafett5611"/>
<NewsSection marginless>

This tutorial walks you through your first plugin. You will write a plugin that prints a message when it loads, gives players a rock when they wake up, and adds a chat command.

You don't need any modding experience. Basic C# helps, but every step is explained.

:::tip What you need
- A Rust server with Carbon installed. A local test server is best. See [Local Server Hosting](/devs/local-server-hosting).
- A code editor. See [Creating Your Project](/devs/creating-your-project) to set up one with autocomplete.
:::

</NewsSection>

<NewsSectionSubtitle text="Step 1: Create the file"/>
<NewsSection marginless>

Plugins are single `.cs` files. Carbon compiles them for you, so you never build a DLL.

1. Go to your server's `carbon/plugins` folder.
2. Create a file called `MyFirstPlugin.cs`.
3. Give the class inside the same name as the file: `MyFirstPlugin`.

Carbon uses the class name as the plugin's name. Your config file, lang files and console commands like `c.reload MyFirstPlugin` all use it.

</NewsSection>

<NewsSectionSubtitle text="Step 2: The smallest plugin"/>
<NewsSection marginless>

Paste this into the file:

```csharp
namespace Carbon.Plugins;

[Info("MyFirstPlugin", "YourName", "1.0.0")]
[Description("A simple plugin that prints a message when loaded.")]
public class MyFirstPlugin : CarbonPlugin
{
}
```

Here is what each part does:

- `namespace Carbon.Plugins;` tells Carbon this is a plugin.
- `[Info(...)]` sets the title, author and version. Every plugin needs it.
- `[Description(...)]` is a short summary. It is optional.
- `CarbonPlugin` is the base class. It gives you everything you need: hooks, commands, permissions, configs, timers and more.

Save the file. Carbon notices the change and loads the plugin. In the server console you will see a line like this:

```text
Loaded plugin MyFirstPlugin v1.0.0 by YourName [120ms]
```

:::info Carbon or Oxide?
Carbon runs Oxide plugins too. If you want your plugin to work on both Carbon and Oxide servers, use `namespace Oxide.Plugins;` and inherit from `RustPlugin` instead. Everything else in this tutorial stays the same. If you only target Carbon, use `Carbon.Plugins` and `CarbonPlugin`.
:::

</NewsSection>

<NewsSectionSubtitle text="Step 3: Do something when it loads"/>
<NewsSection marginless>

Right now the plugin does nothing. Let's print a message when it loads.

To react to something, you add a **hook**. A hook is a method with a special name. Carbon calls it when that thing happens. `Loaded` is called once your plugin has finished loading.

```csharp
namespace Carbon.Plugins;

[Info("MyFirstPlugin", "YourName", "1.0.0")]
[Description("A simple plugin that prints a message when loaded.")]
public class MyFirstPlugin : CarbonPlugin
{
    private string _message = "Do a flip!"; // [!code ++]

    private void Loaded() // [!code ++]
    { // [!code ++]
        Puts(_message); // [!code ++]
    } // [!code ++]
}
```

`Puts` writes a line to the server console, prefixed with your plugin's title. Save the file and you will see:

```text
[MyFirstPlugin] Do a flip!
```

You can browse every hook on the [Hooks reference](/references/hooks/). The [Hooks tutorial](/tutorials/beginners-guide/hooks) explains them in more detail.

</NewsSection>

<NewsSectionSubtitle text="Step 4: React to a player"/>
<NewsSection marginless>

Now let's give players a rock when they wake up. The hook for that is `OnPlayerSleepEnded`. Carbon passes in the player who woke up.

```csharp
private void OnPlayerSleepEnded(BasePlayer player)
{
    Item rock = ItemManager.CreateByName("rock", 1);
    player.GiveItem(rock);
    player.ChatMessage($"You got a {rock.info.displayName.english} for waking up!");
}
```

What this does:

1. `ItemManager.CreateByName("rock", 1)` creates one rock. `"rock"` is the item's short name. You can find short names on the [Items reference](/references/items/).
2. `player.GiveItem(rock)` puts it in the player's inventory.
3. `player.ChatMessage(...)` sends a chat message only that player can see.

The `$"..."` string lets you put values inside `{ }`. Here it inserts the item's English display name.

Hooks that return `void` only listen. They cannot change what the game does. Some hooks let you block or change things by returning a value. The [Hooks tutorial](/tutorials/beginners-guide/hooks) covers that.

</NewsSection>

<NewsSectionSubtitle text="Step 5: Add a chat command"/>
<NewsSection marginless>

Players type chat commands with a slash, like `/flip`. Add the `[ChatCommand]` attribute to a method and Carbon registers it for you.

```csharp
[ChatCommand("flip")]
private void FlipCommand(BasePlayer player, string command, string[] args)
{
    player.ChatMessage(_message);
}
```

A chat command method takes these three parameters:

| Parameter | What it holds |
| --- | --- |
| `player` | The player who typed the command. |
| `command` | The command name, here `flip`. |
| `args` | Any words typed after the command. `/flip twice` gives `args[0] == "twice"`. |

</NewsSection>

<NewsSectionSubtitle text="The full plugin"/>
<NewsSection marginless>

```csharp
namespace Carbon.Plugins;

[Info("MyFirstPlugin", "YourName", "1.0.0")]
[Description("Prints a message, gives a rock on wake up and adds /flip.")]
public class MyFirstPlugin : CarbonPlugin
{
    private string _message = "Do a flip!";

    private void Loaded()
    {
        Puts(_message);
    }

    private void OnPlayerSleepEnded(BasePlayer player)
    {
        Item rock = ItemManager.CreateByName("rock", 1);
        player.GiveItem(rock);
        player.ChatMessage($"You got a {rock.info.displayName.english} for waking up!");
    }

    [ChatCommand("flip")]
    private void FlipCommand(BasePlayer player, string command, string[] args)
    {
        player.ChatMessage(_message);
    }
}
```

:::tip Useful commands
- `c.reload MyFirstPlugin` reloads your plugin. Carbon also reloads it on save.
- `c.unload MyFirstPlugin` unloads it.
- `c.plugins` lists every loaded plugin.

Compile errors show up in the server console with the file name and line number.
:::

</NewsSection>

<NewsSectionSubtitle text="Next steps"/>
<NewsSection marginless>

- [Hooks](/tutorials/beginners-guide/hooks): how hooks work and how to block game actions.
- [Configuration Management](/tutorials/beginners-guide/config-management): let server owners change your settings.
- [Localization](/tutorials/beginners-guide/localization): translatable chat messages.
- [Developer docs](/devs/): commands, permissions, timers, UI and more.

To explore the game's own classes like `BasePlayer` and `Item`, use your editor's autocomplete or a decompiler such as ILSpy or dnSpy.

</NewsSection>
