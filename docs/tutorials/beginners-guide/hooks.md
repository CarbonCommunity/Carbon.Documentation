---
title: Hooks
description: Learn what hooks are, how to listen to them, and how to use return values to block or change game behavior.
header: https://files.facepunch.com/mattisaac/2025/June/23_14-51-ObeseShrew.jpg
date: 2025-07-10T19:00:04.254Z
tags:
    - carbon
    - developer
    - oxide
    - tutorial
    - hooks
layout: news-layout
sidebar: false
fmContentType: blogpost
category: beginners-guide
published: true
author: Raul
hidden: false
logo: /news/hooks.webp
collectionid: 4
---

<NewsSectionTitle text="Introduction" author="raulssorban"/>
<NewsSection marginless>

Hooks are how your plugin finds out that something happened in the game. This tutorial explains how to listen to hooks, which ones run when, and how to block or change what the game does.

:::warning Before you start
This tutorial assumes you can already create and load a basic plugin. If not, start with [Creating your First Plugin](/tutorials/beginners-guide/first-plugin).
:::

</NewsSection>

<NewsSectionSubtitle text="What is a hook?"/>
<NewsSection marginless>

A hook is a method in your plugin with a special name. When the matching event happens, Carbon calls every plugin that has a method with that name.

```csharp
namespace Carbon.Plugins;

[Info("HookDemo", "YourName", "1.0.0")]
public class HookDemo : CarbonPlugin
{
    // Called when a player finishes connecting
    private void OnPlayerConnected(BasePlayer player)
    {
        Puts($"{player.displayName} joined the server.");
    }
}
```

There is nothing to register. Carbon finds the method by its name and its parameters.

Carbon only patches a hook into the game when at least one plugin uses it. Hooks nobody listens to cost nothing.

</NewsSection>

<NewsSectionSubtitle text="Finding hooks"/>
<NewsSection marginless>

The [Hooks reference](/references/hooks/) lists every hook. For each one it shows:

- The method signature to copy into your plugin.
- What the parameters are.
- Whether returning a value does anything.

Search by what you want to react to, like "loot", "chat" or "death".

</NewsSection>

<NewsSectionSubtitle text="Plugin lifecycle hooks"/>
<NewsSection marginless>

These hooks run as your plugin loads and unloads. Carbon calls them in this order:

| Hook | When it runs | Use it for |
| --- | --- | --- |
| `LoadConfig` / `LoadDefaultConfig` | First, while loading | Reading your config. See [Configuration Management](/tutorials/beginners-guide/config-management). |
| `LoadDefaultMessages` | Right after the config | Registering chat messages. See [Localization](/tutorials/beginners-guide/localization). |
| `Init()` | Next | Registering permissions and commands. The world may not be ready yet. |
| `Loaded()` | After `Init` | Work that needs the plugin fully set up. |
| `OnServerInitialized(bool initial)` | Once the server has finished starting | Anything that touches players, entities or the map. |
| `Unload()` | When the plugin unloads or reloads | Cleaning up UI, timers and spawned entities. |

If you reload a plugin while the server is already running, `OnServerInitialized` is called straight after `Loaded`. The `initial` parameter is `true` only the first time after server startup.

```csharp
private void OnServerInitialized(bool initial)
{
    Puts($"Server ready. First load since startup: {initial}");
}

private void Unload()
{
    Puts("Cleaning up.");
}
```

</NewsSection>

<NewsSectionSubtitle text="Parameters"/>
<NewsSection marginless>

Each hook passes in values about the event. Copy the signature from the reference.

You can make your method more specific than the hook. Carbon only calls your method when the values fit the types you asked for:

```csharp
// The hook passes a BaseNetworkable for every spawned thing.
// Asking for BasePlayer means this only runs when a player spawns.
private void OnEntitySpawned(BasePlayer player)
{
    Puts($"Player entity spawned: {player.displayName}");
}
```

You can also leave off trailing parameters you don't need. Carbon fills in the rest.

</NewsSection>

<NewsSectionSubtitle text="Blocking or changing behavior"/>
<NewsSection marginless>

Some hooks let you change what happens by returning a value:

- Return `null` to let the game carry on as normal.
- Return anything else (often `true` or `false`) to stop or change the default behavior.

To return a value, your method's return type must be `object`. A `void` method can only listen.

This example blocks chat messages that contain a banned word:

```csharp
private object OnPlayerChat(BasePlayer player, string message, ConVar.Chat.ChatChannel channel)
{
    if (message.Contains("badword"))
    {
        player.ChatMessage("Please keep chat friendly.");
        return true; // Not null, so the message is not sent
    }

    return null; // Let the message through
}
```

Check the [Hooks reference](/references/hooks/) to see which value a hook expects. Returning a value from a hook that ignores it does nothing.

:::warning Hook conflicts
If two plugins return different non-null values from the same hook, Carbon logs a "Hook conflict" warning in the console and uses the result from the plugin that ran last. If you see this, two of your plugins are fighting over the same event.
:::

</NewsSection>

<NewsSectionSubtitle text="Overloads"/>
<NewsSection marginless>

Some hooks fire from several places with different parameters. For example, `CanLootEntity` is called with a different second parameter depending on what is being looted: a storage box, a corpse, and so on.

Write one method per version you care about. The reference lists each version separately.

```csharp
private object CanLootEntity(BasePlayer player, StorageContainer container)
{
    // Only called when looting a storage container
    return null;
}
```

</NewsSection>

<NewsSectionSubtitle text="Good habits"/>
<NewsSection marginless>

- **Keep hooks fast.** Hooks like `OnEntitySpawned` or `OnPlayerTick` run very often. Avoid heavy work, file access or big loops inside them.
- **Return `void` when you only listen.** Only use `object` when you really want to block or change something.
- **Exit early.** Check the cheapest conditions first and `return` as soon as you know the hook doesn't apply.
- **Clean up in `Unload`.** Anything you create (UI, timers, entities) should be removed when the plugin unloads.
- **Check for errors.** If your hook throws an exception, Carbon logs "Failed to call hook" with your plugin name and the stack trace.

</NewsSection>

<NewsSectionSubtitle text="Next steps"/>
<NewsSection marginless>

- [Hooks reference](/references/hooks/): every hook, with signatures.
- [Creating Hooks](/devs/creating-hooks): call your own hooks so other plugins can react to your plugin.
- [Configuration Management](/tutorials/beginners-guide/config-management): the next tutorial in this guide.

</NewsSection>
