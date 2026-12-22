---
title: Commands
description: Give players a chat command, add console commands and settings, and limit who can run them.
---

# Commands

Put an attribute on a private method:

```cs
namespace Carbon.Plugins;

[Info("Scrapper", "You", "1.0.0")]
public class Scrapper : VanillaPlugin
{
	[ChatCommand("scrap")]
	private void ScrapCommand(BasePlayer player, string command, string[] args)
	{
		player.GiveItem(ItemManager.CreateByName("scrap", 10));
		player.ChatMessage("There you go.");
	}

	[ConsoleCommand("scrapper.give"), AuthLevel(2)]
	private void GiveCommand(ConsoleSystem.Arg arg)
	{
		BasePlayer target = BasePlayer.Find(arg.GetString(0));

		if (target == null)
		{
			arg.ReplyWith("Usage: scrapper.give <player> <amount>");
			return;
		}

		target.GiveItem(ItemManager.CreateByName("scrap", arg.GetInt(1, 10)));
		arg.ReplyWith($"Gave scrap to {target.displayName}.");
	}
}
```

Players type `/scrap` in chat. `scrapper.give wolf 50` goes into the server console, a remote console, or an owner's <kbd>F1</kbd> console.

| Attribute | Where it works | Method |
| --- | --- | --- |
| `[ChatCommand("scrap")]` | chat, with `/` | `(BasePlayer player, string command, string[] args)` |
| `[ConsoleCommand("scrapper.give")]` | server console, remote console, F1 | `(ConsoleSystem.Arg arg)` |
| `[Command("scrap")]` | both | either of the two |
| `[RConCommand("scrapper.status")]` | server console and remote console, never for players | `(ConsoleSystem.Arg arg)` |
| `[ProtectedCommand("scrapper.close")]` | buttons in [your interface](/devs/cui), under a name nobody can guess | `(ConsoleSystem.Arg arg)` |

A chat command can leave out what it doesn't need: `(BasePlayer player)` is enough.

::: warning A public command method is ignored
Carbon looks at private, protected and internal methods that aren't static. It skips a public one without a message.
:::

## Limit who can run it

Without a limit every player can run a command. That includes `[ConsoleCommand]`, from <kbd>F1</kbd>.

| Add | Who gets through |
| --- | --- |
| `[AuthLevel(1)]` | Moderators and owners |
| `[AuthLevel(2)]` | Owners |
| `[Cooldown(60_000)]` | Everyone, once a minute. The number is in milliseconds |
| `[Access("scrapper.use")]` | Works on every edition: players with that [permission](/devs/permissions), or owners on Vanilla |

<For edition="carbon minimal">

| Only with the Oxide package | Who gets through |
| --- | --- |
| `[Permission("scrapper.use")]` | Players with the permission. It is registered for you |
| `[Group("vip")]` | Players in the group |

</For>

Put several on one method and all of them count. Several `[Access]` on one method mean one of them is enough. The server console and remote consoles always get through.

```cs
[ChatCommand("supply"), Access("scrapper.supply"), Cooldown(300_000)]
private void SupplyCommand(BasePlayer player, string command, string[] args)
{
	player.GiveItem(ItemManager.CreateByName("supply.signal"));
}
```

Players who are refused see one of these:

```console
You aren't allowed to run this command.
You don't have the minimum auth level [2] required to execute this command [your level: 0].
You're cooled down. Please wait 3m58s.
```

If less than two seconds of a cooldown are left, nothing is said.

## Write your own limit

```cs
namespace Carbon.Plugins;

[Info("NightShop", "You", "1.0.0")]
public class NightShop : VanillaPlugin
{
	public class NightOnlyAttribute : CommandRuleAttribute
	{
		public override string DeniedPhrase => "no_perm";

		public override bool Allows(string playerId)
		{
			return TOD_Sky.Instance.IsNight;
		}
	}

	[ChatCommand("shop"), NightOnly]
	private void ShopCommand(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage("Welcome to the night shop.");
	}
}
```

## Read what was typed

In chat commands `args` holds the words. Quotes keep words together, so `/give "Big Wolf" 5` has two. Check the length before you use one:

```cs
[ChatCommand("pay")]
private void PayCommand(BasePlayer player, string command, string[] args)
{
	if (args.Length != 2 || !int.TryParse(args[1], out int amount) || amount <= 0)
	{
		player.ChatMessage("Usage: /pay <player> <amount>");
		return;
	}

	BasePlayer target = BasePlayer.Find(args[0]);

	if (target == null)
	{
		player.ChatMessage($"Nobody here is called {args[0]}.");
		return;
	}

	player.ChatMessage($"Paid {amount} to {target.displayName}.");
}
```

In console commands `arg` reads and converts: `arg.GetString(0)`, `arg.GetInt(1, 10)` with 10 if there is none, `arg.HasArgs(2)`. `arg.Player()` is the player who ran it, or `null` for the server console.

## A setting you can change from the console

```cs
[CommandVar("scrapper.amount", "Scrap given by /scrap"), AuthLevel(2)]
private int _amount = 10;
```

`scrapper.amount` prints `scrapper.amount: "10"`, and `scrapper.amount 25` changes it. It works on fields and properties of type `string`, `bool`, `int`, `uint`, `float`, `long` and `ulong`. The value is back to 10 after a reload, so use a [config file](/devs/config) for settings that should stay.

## Add a command while the plugin runs

Useful when the name comes from a config file. Commands are removed when the plugin unloads.

```cs
private void OnServerInitialized(bool initial)
{
	cmd.AddChatCommand("discord", this, (player, command, args) =>
	{
		player.ChatMessage("discord.gg/example");
	}, cooldown: 5000);
}
```

`cmd.RemoveChatCommand("discord", this)` takes it away again.

## See what is registered

`c.plugincmds Scrapper` lists the commands of a plugin, and `c.find scrap` searches all console commands. [Rust's own commands](https://rustlas.com/public/commands) and [Carbon's](/references/commands/) are taken, so put your plugin's name in front of console commands.
