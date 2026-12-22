---
title: What is Carbon?
description: Carbon runs plugins on your Rust server. What a plugin is, how the pieces fit together and what your first ten minutes look like.
---

# What is Carbon?

Carbon is a free program that sits inside your Rust server and runs plugins. Plugins are how servers get homes, kits, teleports, shops and everything else that Rust doesn’t have.

You put it into the folder of your server and start the server as usual. Players install nothing.

## A plugin is one text file

This is a whole one. It adds a chat command:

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

Save it as `Hello.cs` in the folder `carbon/plugins`, and Carbon turns it into a running part of your server. No restart, nothing to click. A player types `/hello` and gets the answer. Delete the file and the command is gone.

You don’t have to be able to write that. [Plenty of plugins are ready to download](/owners/plugins#where-to-get-plugins), and using one is the same: put the file in the folder.

## How it fits together

<div style="margin-top: 24px">
<EditionLayers />
</div>

From the bottom up:

- **Rust** is the server program from Facepunch. Carbon doesn’t change its files. Take Carbon out and you have the plain game again.
- **Carbon** loads the plugins and tells them what happens in the game: someone joined, a door opened, a barrel broke. It also brings itself up to date when the server starts.
- **The admin panel and the modules** come with Carbon. The panel is a window in the game where you manage players, plugins and settings. Modules are features such as vanish or a whitelist that you switch on.
- **The Oxide package** lets plugins written for Oxide run too. Oxide is the older framework most Rust plugins were made for.
- **Your plugins** are what you choose.

Switch between Carbon, Vanilla and Minimal under “Your setup” and you see which parts each edition leaves out. Carbon + Oxide has them all, and [it’s the one to take](/owners/editions) if you’re not sure.

## Your first ten minutes

| Minute | You |
| --- | --- |
| 0 | [Install Carbon](/owners/install): download an archive, unpack it into the server folder, start the server. |
| 4 | Type `c.version` in the server console. An answer means it runs. |
| 5 | Make yourself an owner with one command, join the server and type `/cp`. The admin panel opens. |
| 7 | [Add your first plugin](/owners/plugins) and watch the console load it. |
| 9 | [Give players the right to use it](/owners/permissions). |

You need a Rust server for this. If you don’t have one yet, [the install page](/owners/install#no-rust-server-yet) sets one up on your own computer first. If you rent one, look at [hosting](/owners/hosting): your panel may already have a switch for Carbon.

## Good to know before you start

**Is my server still in the normal server list?** Yes, under Modded. That’s where servers with plugins that change the game belong. [Which list you’re in](/owners/troubleshooting#my-server-is-listed-as-modded) is a setting.

**I use Oxide. Do I lose anything?** No. Carbon copies your plugins, their settings, data and permissions on the first start and leaves the originals where they are. [Move from Oxide](/owners/from-oxide) has the steps.

**What happens on wipe day?** You update Rust, start the server, and Carbon fetches the version that fits. [Updates](/owners/updates) explains the details.

**Is it a cheat?** No. It runs on your server and only there. Players can’t use it anywhere else.
