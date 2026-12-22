---
title: Config files
description: Give your plugin a settings file that server owners can edit, and add settings later without losing theirs.
---

# Config files

<For edition="carbon minimal">

Describe your settings as a class and add these three methods. Copy them as they are, only the `Settings` class changes from plugin to plugin:

```cs
namespace Carbon.Plugins;

[Info("Doorbell", "You", "1.0.0")]
public class Doorbell : CarbonPlugin
{
	private Settings _settings;

	private class Settings
	{
		public string Message = "Ding dong!";
		public float Range = 20f;
		public bool Enabled = true;
	}

	protected override void LoadDefaultConfig()
	{
		_settings = new Settings();
	}

	protected override void LoadConfig()
	{
		base.LoadConfig();
		_settings = Config.ReadObject<Settings>();
		SaveConfig();
	}

	protected override void SaveConfig()
	{
		Config.WriteObject(_settings, true);
	}

	private void OnServerInitialized(bool initial)
	{
		Puts($"{_settings.Message} Up to {_settings.Range} m.");
	}
}
```

The first load writes `carbon/configs/Doorbell.json`, named after the class:

```json
{
  "Message": "Ding dong!",
  "Range": 20.0,
  "Enabled": true
}
```

After that the file wins over the values in your code. The settings are ready in `Init` and everywhere after it.

## Try a change without reloading the plugin

```console
c.reloadconfig Doorbell
```

```console
[Doorbell] Reloaded plugin's config.
```

`_settings` now has the new values. Anything you set up from the old ones, a timer for example, stays as it was. `c.reload Doorbell` starts the whole plugin over.

</For>
<For edition="vanilla">

`Config` belongs to the Oxide package. On Carbon Vanilla you read and write the file yourself, which takes one method:

```cs
using System.IO;
using Carbon.Core;
using Newtonsoft.Json;

namespace Carbon.Plugins;

[Info("Doorbell", "You", "1.0.0")]
public class Doorbell : VanillaPlugin
{
	private Settings _settings;

	private class Settings
	{
		public string Message = "Ding dong!";
		public float Range = 20f;
		public bool Enabled = true;
	}

	private void Init()
	{
		string path = Path.Combine(Defines.GetConfigsFolder(), $"{Name}.json");

		_settings = File.Exists(path) ? JsonConvert.DeserializeObject<Settings>(File.ReadAllText(path)) : new Settings();
		File.WriteAllText(path, JsonConvert.SerializeObject(_settings, Formatting.Indented));
	}

	private void OnServerInitialized(bool initial)
	{
		Puts($"{_settings.Message} Up to {_settings.Range} m.");
	}
}
```

The first load writes `carbon/configs/Doorbell.json`:

```json
{
  "Message": "Ding dong!",
  "Range": 20.0,
  "Enabled": true
}
```

After that the file wins over the values in your code. `c.reload Doorbell` reads it again.

</For>

## Add a setting in a later version

Add a field with a default value:

```cs
public string Message = "Ding dong!";
public float Range = 20f;
public bool Enabled = true;
public int Volume = 5; // [!code ++]
```

A file from the old version has no `Volume`, so the default stays. The plugin then saves the file again and the new line is in it, next to the values the owner had. Renaming a field is different: the old name is dropped and the owner's value with it.

## Lists grow on every load

This one catches everybody. The JSON reader **adds** to a list that already has something in it, so your defaults come back each time:

```cs
using System.Collections.Generic;
using Newtonsoft.Json;

private class Settings
{
	// Wrong: one more "wood" after every reload.
	public List<string> Items = new() { "wood" };

	// Right.
	[JsonProperty(ObjectCreationHandling = ObjectCreationHandling.Replace)]
	public List<string> Rewards = new() { "wood" };

	// Arrays don't have the problem.
	public string[] Prizes = ["wood"];
}
```

Dictionaries do the same: a default entry the owner deleted returns. The same attribute fixes them.

## Better names in the file

```cs
using System.Collections.Generic;
using Newtonsoft.Json;

private class Settings
{
	[JsonProperty("Ring range (meters)")]
	public float Range = 20f;

	[JsonProperty("Sounds")]
	public SoundSettings Sounds = new();
}

private class SoundSettings
{
	public bool Enabled = true;
	public int Volume = 5;
}
```

A class inside the class becomes a section, which is easier to read than twenty lines in a row.

## When the owner makes a typo in the file

A missing comma makes the whole file unreadable.

<For edition="carbon minimal">

The console says so, with the line and position of the mistake where the dots are, and the file is left alone:

```console
Failed to load config file (is the config file corrupt?) (...)
[Doorbell] Failed ILoadConfig (...)
```

`_settings` is then `null` and your hooks will throw. Stop early instead:

```cs
private Settings _settings;

private class Settings
{
	public string Message = "Ding dong!";
}

private void Init()
{
	if (_settings == null)
	{
		PrintError($"Fix carbon/configs/{Name}.json and run c.reload {Name}");
		_settings = new Settings();
	}
}
```

</For>
<For edition="vanilla">

`DeserializeObject` throws in `Init` and `_settings` stays `null`. Catch it, tell the owner which file to fix, and go on with `new Settings()`. Don't write the file in that case, or their work is gone.

</For>

## Keep passwords out of it

Config files get pasted into support channels. For tokens and passwords, let the owner put the secret in the [vault](/devs/vault) and write only its name into the config.
