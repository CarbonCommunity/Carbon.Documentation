---
title: Add your first plugin
description: Put a plugin into carbon/plugins, see it load, change its settings, update it and take it out again.
---

# Add your first plugin

Put a `.cs` file into `carbon/plugins`. Carbon loads it right away, while people play.

## Try it with this one

Make a new text file in `carbon/plugins`, name it `Hello.cs` and paste this:

```cs
namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : VanillaPlugin
{
	[ChatCommand("hello")]
	private void SayHello(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage($"Hello, {player.displayName}. {BasePlayer.activePlayerList.Count} players are online.");
	}
}
```

The console tells you when it’s ready:

```console
Loaded plugin Hello v1.0.0 by You [214ms]
```

Type `/hello` in the chat. Then change the text in the file and save. The console prints the line again and the new text is live.

<For os="windows">

Nothing happened? Windows may have named the file `Hello.cs.txt`. In the Explorer, turn on **View → Show → File name extensions** and rename it.

</For>

## Where to get plugins

You don’t have to write any yourself. Two sites have thousands that are ready to download:

- [Codefling](https://codefling.com/plugins/) has free and paid ones.
- [OxideMod](https://oxidemod.com/marketplace/plugins), formerly uMod, has free and paid ones, written for Oxide.

<For edition="carbon minimal">

<PluginShowcase />

These are other people’s plugins. Carbon’s team hasn’t tested them, so read the page of a plugin before you install it.

</For>

<For edition="carbon">

You can browse and install Codefling plugins without leaving the game, in the **Plugins** tab of the [admin panel](/owners/admin-panel).

</For>
<For edition="vanilla">

::: warning Most of them don’t run on Vanilla
Vanilla only runs plugins whose class is a `VanillaPlugin`. [See how to tell](/owners/editions#will-this-plugin-run-on-vanilla), or switch to Carbon + Oxide.
:::

</For>

A plugin can do anything your server can, including reading its files. Take plugins from places and authors you trust. “Leaked” copies of paid plugins are a common way to lose a server.

Keep the file name as you downloaded it. It has to match the name of the class in the file. Capitals, spaces, dots and dashes don’t count.

## Change its settings

<For edition="carbon minimal">

Most plugins write a settings file when they first load: `Kits.cs` makes `carbon/configs/Kits.json`. Open it in a text editor, change what you want, save, then:

```console
c.reload Kits
```

The file is JSON. A missing comma or quote is enough to break it, so if the plugin complains after your change, paste the file into [jsonlint.com](https://jsonlint.com) and it shows you the line. Take passwords out first.

Texts that players see are in `carbon/lang/en/Kits.json`.

</For>
<For edition="vanilla">

Carbon Vanilla has no shared place for plugin settings. Where a plugin keeps them, if it has any, is up to its author.

</For>

## What’s running

```console
c.plugins
```

prints three lists: the plugins that run, the ones you unloaded, and the ones that failed, with the line and the reason. For the running ones you see how long their code took so far. `c.plugins -t` puts the slowest first.

| To do this | Type |
| --- | --- |
| Load it again | `c.reload Kits` |
| Stop it until you load it or the server restarts | `c.unload Kits` |
| Start it again | `c.load Kits` |
| See its commands | `c.plugincmds Kits` |
| Take it out and keep a copy | `c.uninstallplugin Kits` |
| Bring that copy back | `c.installplugin Kits` |

The first three take several names, separated by spaces, or `*` for all. A plugin you only unload comes back with the next restart. To keep it off, uninstall it. Uninstalled plugins wait in `carbon/plugins/backups`.

## Update one

Replace the file with the new version. Carbon swaps it while the server runs. If the new one has an error, the plugin stays off and the console tells you why. Keep the old file until you know the new one works.

Settings stay. Whether a new version adds its new settings to your file depends on the plugin, so read its notes.

## Sort plugins into folders

Carbon looks only into `carbon/plugins` itself. To use folders inside it as well:

```console
c.scriptwatchersoption 1
```

## Plugins that need something else

- **Another plugin.** The console says `Couldn't find required plugin 'ImageLibrary' for 'Shop', retrying..` Put that plugin into the folder too. The order doesn’t matter.
- **An extension**, a `.dll` file. It goes into `carbon/extensions`. See [Extensions and Harmony mods](/owners/extensions).
- **A permission.** <For edition="carbon minimal">Many plugins stay silent until you [allow players to use them](/owners/permissions).</For><For edition="vanilla">Vanilla has no groups. Who may use a command is decided by the plugin.</For>

Something else is wrong? Paste the line from your console into [Fix a problem](/owners/troubleshooting).
