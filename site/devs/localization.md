---
title: Translations
description: Keep the texts of your plugin in files, so server owners can change them and players read their own language.
---

# Translations

<For edition="carbon minimal">

Register your texts under short keys and ask for them by key:

```cs
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("Bakery", "You", "1.0.0")]
public class Bakery : CarbonPlugin
{
	protected override void LoadDefaultMessages()
	{
		lang.RegisterMessages(new Dictionary<string, string>
		{
			["Baked"] = "You baked {0} loaves, {1}.",
			["Closed"] = "The bakery is closed."
		}, this);

		lang.RegisterMessages(new Dictionary<string, string>
		{
			["Baked"] = "Du hast {0} Brote gebacken, {1}.",
			["Closed"] = "Die Bäckerei ist zu."
		}, this, "de");
	}

	[ChatCommand("bake")]
	private void BakeCommand(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage(Text(player, "Baked", 3, player.displayName));
	}

	private string Text(BasePlayer player, string key, params object[] values)
	{
		return string.Format(lang.GetMessage(key, this, player.UserIDString), values);
	}
}
```

A player with a German client reads "Du hast 3 Brote gebacken, Wolf.", everybody else the English text. The language comes from the player's game, so they set nothing.

## Where the texts end up

```
carbon/lang/en/Bakery.json
carbon/lang/de/Bakery.json
```

```json
{
  "Baked": "You baked {0} loaves, {1}.",
  "Closed": "The bakery is closed."
}
```

Server owners edit these files and run `c.reload Bakery`. To add a language, copy the file into a folder with its code, such as `carbon/lang/fr`.

## Which text a player gets

1. The text in the player's language
2. The English one
3. The key itself, if there is neither. Seeing `Baked` in chat means that key isn't registered

## When you change a text later

A new key is added to the files on the next load. A **changed** text isn't, because the owner may have edited it. If the meaning changes, use a new key: `Baked2`, or better, `BakedWithName`.

The number of `{0}` and `{1}` is part of that. If you pass fewer values than a file asks for, `string.Format` throws an exception.

## Texts for the console

Leave the player out and you get the server's language: `lang.GetMessage("Closed", this)`. Owners set it with `c.language de`.

</For>
<For edition="vanilla">

The `lang` library belongs to the Oxide package, so on Carbon Vanilla you keep the texts yourself. The player's language is there all the same:

```cs
using System.Collections.Generic;

namespace Carbon.Plugins;

[Info("Bakery", "You", "1.0.0")]
public class Bakery : VanillaPlugin
{
	private readonly Dictionary<string, Dictionary<string, string>> _texts = new()
	{
		["en"] = new()
		{
			["Baked"] = "You baked {0} loaves, {1}."
		},
		["de"] = new()
		{
			["Baked"] = "Du hast {0} Brote gebacken, {1}."
		}
	};

	[ChatCommand("bake")]
	private void BakeCommand(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage(Text(player, "Baked", 3, player.displayName));
	}

	private string Text(BasePlayer player, string key, params object[] values)
	{
		string language = player.net.connection.info.GetString("global.language", "en");

		if (!_texts.TryGetValue(language, out Dictionary<string, string> texts) || !texts.TryGetValue(key, out string text))
		{
			text = _texts["en"][key];
		}

		return string.Format(text, values);
	}
}
```

To let server owners edit the texts, read the dictionary from a file the way [Config files](/devs/config) shows.

</For>
