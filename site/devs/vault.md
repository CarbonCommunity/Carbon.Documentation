---
title: Vault
description: Keep API keys and passwords out of your plugin and its config file.
---

# Vault

Store an API key once on the server and refer to it by name. The key never appears in your code or in a config file that ends up in a screenshot or on GitHub.

Add it in the server console:

```console
c.vault_add discord_webhook "https://discord.com/api/webhooks/..."
```
```console
Added new vault factory encrypted item 'discord_webhook' for factory 'global'
```

Then read it in your plugin:

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("Announcer", "You", "1.0.0")]
public class Announcer : VanillaPlugin
{
	private void OnServerInitialized()
	{
		var webhook = Vault.Get(Vault.Global, "discord_webhook");

		if (webhook == null)
		{
			Logger.Warn("Run c.vault_add discord_webhook <url> first.");
			return;
		}

		Puts($"The webhook has {webhook.Length} characters.");
	}
}
```

A key that isn't there gives you `null`, and Carbon warns in the console.

## Let owners put the name in the config

Mark a setting with `Vault.Protected`. The config file holds the name in curly brackets, and your plugin gets the real value.

<For edition="carbon minimal">

::: code-group

```cs [Announcer.cs]
using Carbon.Components;
using Newtonsoft.Json;

namespace Carbon.Plugins;

[Info("Announcer", "You", "1.0.0")]
public class Announcer : CarbonPlugin
{
	private Settings _settings;

	private class Settings
	{
		public string Prefix = "[Rust]";

		[JsonConverter(typeof(Vault.Protected))]
		public string Webhook = "{global:discord_webhook}";
	}

	protected override void LoadDefaultConfig()
	{
		Config.WriteObject(new Settings(), true);
	}

	protected override void LoadConfig()
	{
		base.LoadConfig();
		_settings = Config.ReadObject<Settings>();
	}

	private void OnServerInitialized()
	{
		Puts(_settings.Webhook == null ? "No webhook set." : "Webhook ready.");
	}
}
```

```json [carbon/configs/Announcer.json]
{
  "Prefix": "[Rust]",
  "Webhook": "{global:discord_webhook}"
}
```

:::

::: warning These settings only take vault names
A normal value typed into such a setting reads as `null`, and so does a name that isn't in the vault. If your plugin then saves its config, the `null` replaces what was in the file. Check for `null` before you save.
:::

</For>
<For edition="vanilla">

Carbon Vanilla has no plugin configs, but `Vault.Protected` works on any class you read with Newtonsoft.Json:

```cs
using Carbon.Components;
using Newtonsoft.Json;

private class Settings
{
	[JsonConverter(typeof(Vault.Protected))]
	public string Webhook;
}

private Settings Read(string json)
{
	return JsonConvert.DeserializeObject<Settings>(json);
}
```

The JSON holds `"Webhook": "{global:discord_webhook}"`. Any other text in there reads as `null`.

</For>

## Give your plugin its own drawer

Keys live in groups, called factories. `global` is the default. Put your own under another name, so two plugins can both have an `api_key`:

```console
c.vault_add api_key abc123 true announcer
```

It is now `Vault.Get("announcer", "api_key")`, or `{announcer:api_key}` in a config.

The third argument says whether to encrypt it. With `false` the value also shows in the list.

## Commands and calls

| In the console | In C# | Does |
| --- | --- | --- |
| `c.vault` | `Vault.GetFactories()` | Lists the names. Encrypted values stay hidden |
| `c.vault_add <key> <value> [encrypted] [factory]` | `Vault.Add(factory, key, value, encrypted)` | Adds a key, or changes it |
| `c.vault_remove <key> [factory]` | `Vault.Remove(factory, key)` | Removes it |
| | `Vault.Get(factory, key)` | Reads it |

The commands need auth level 2.

## What it protects

The vault is `server/<identity>/carbon.vault`, encrypted with AES-GCM. The key for it comes from `carbon.id` in the same folder. That keeps secrets out of configs, code and screenshots. It doesn't help against someone who has all your files, or against a plugin you installed: any plugin can call `Vault.Get`.

Back up both files together. Without `carbon.id` the vault can't be read.
