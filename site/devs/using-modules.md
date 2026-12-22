---
title: Use modules in a plugin
description: Ask a player for input, let them pick a color or a date, and show your own images with Carbon's built-in modules.
---

# Use modules in a plugin

Carbon has ready-made windows your plugin can open: a form, a color picker, a date picker and a file browser. It also stores images for your interfaces. They are there in every edition and always on.

## Ask a player to fill something in

<LuiPicture name="modal" />

```cs
using System.Collections.Generic;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("Events", "You", "1.0.0")]
public class Events : VanillaPlugin
{
	private static readonly string[] Difficulties = ["Easy", "Normal", "Hard"];

	[ChatCommand("newevent")]
	private void NewEvent(BasePlayer player, string command, string[] args)
	{
		var fields = new Dictionary<string, ModalModule.Modal.Field>
		{
			["name"] = ModalModule.Modal.Field.Make("Name",
				ModalModule.Modal.Field.FieldTypes.String, required: true, @default: "Scrap rush"),
			["reward"] = ModalModule.Modal.Field.Make("Reward",
				ModalModule.Modal.Field.FieldTypes.Integer, @default: 500),
			["difficulty"] = ModalModule.Modal.EnumField.MakeEnum("Difficulty",
				Difficulties, @default: 1),
			["announce"] = ModalModule.Modal.Field.Make("Announce in chat",
				ModalModule.Modal.Field.FieldTypes.Boolean, @default: true)
		};

		ModalModule.Instance.Open(player, "New event", fields, onConfirm: Create);
	}

	private void Create(BasePlayer player, ModalModule.Modal modal)
	{
		var name = modal.Get<string>("name");
		var reward = modal.Get<int>("reward");
		var difficulty = Difficulties[modal.Get<int>("difficulty")];
		var announce = modal.Get<bool>("announce");

		player.ChatMessage($"{name}: {reward} scrap, {difficulty}, announce: {announce}");
	}
}
```

The keys (`name`, `reward`) are how you read the answers. They can't contain spaces. Four fields fit on a page, and the window adds more pages by itself.

Give every field a `@default` of the right type. `Get<int>` on a number the player never touched fails if there was no default.

| Field type | Read it with | Default |
| --- | --- | --- |
| `String` | `Get<string>` | `"text"` |
| `Integer`, `Float`, `ULong` | `Get<int>`, `Get<float>`, `Get<ulong>` | `5`, `1.5f`, `0ul` |
| `Boolean` | `Get<bool>` | `false` |
| `Enum`, made with `MakeEnum` | `Get<int>`, the position in your list | `0` |
| `HexColor`, `RustColor` | `Get<string>` | `"#ff5b38"`, `"1 0.36 0.22 1"` |

### Refuse a wrong answer

`customIsInvalid` returns a message to show, or `null` if the answer is fine. The player can't confirm while there is one.

```cs
private ModalModule.Modal.Field RewardField()
{
	return ModalModule.Modal.Field.Make("Reward",
		ModalModule.Modal.Field.FieldTypes.Integer, @default: 500,
		customIsInvalid: field => field.Get<int>() > 1000 ? "1000 at most" : null);
}
```

## Let a player pick a color

<LuiPicture name="color-picker" />

<!-- example: using Carbon.Base; using Carbon.Modules; -->
```cs
[ChatCommand("color")]
private void PickColor(BasePlayer player, string command, string[] args)
{
	BaseModule.GetModule<ColorPickerModule>().Open(player, (hex, rust, alpha) =>
	{
		player.ChatMessage($"For the web: #{hex.TrimStart('#')}");
		player.ChatMessage($"For an interface: {rust} {alpha}");
	});
}
```

This and the next examples need `using Carbon.Base;` and `using Carbon.Modules;`. Trim the `#`, because it is there when the player types a color and not when they click one. The picker closes after a choice. Closing it with the X doesn't call your code.

## Let a player pick a date

<LuiPicture name="date-picker" />

<!-- example: using Carbon.Base; using Carbon.Modules; -->
```cs
[ChatCommand("wipedate")]
private void PickDate(BasePlayer player, string command, string[] args)
{
	BaseModule.GetModule<DatePickerModule>().Open(player, date =>
	{
		player.ChatMessage($"The next wipe is on {date:d MMMM yyyy}.");
	});
}
```

All players share one selected date, so two people using it at the same time change each other's. Keep it for admin commands.

## Let an admin pick a file

<!-- example: using Carbon.Base; using Carbon.Modules; using Carbon.Core; -->
```cs
[ChatCommand("openconfig")]
[AuthLevel(2)]
private void PickFile(BasePlayer player, string command, string[] args)
{
	var folder = Defines.GetConfigsFolder();

	FileModule.Instance.Open(player, "Pick a config", folder, folder, "json",
		onConfirm: (admin, browser) => admin.ChatMessage($"You picked {browser.SelectedFile}"));
}
```

`Defines` is in `Carbon.Core`.

::: warning Only for people you trust
The browser can delete files, and the folder limit is a loose check. Keep the command behind an auth level or a permission.
:::

## Show your own images

A player's game can't draw a picture until the server has stored it. The image database downloads it once and keeps it under a name you choose:

```cs
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Components;
using Carbon.Modules;
using UnityEngine;

namespace Carbon.Plugins;

[Info("Logo", "You", "1.0.0")]
public class Logo : VanillaPlugin
{
	private const string Root = "logo.root";

	private void OnServerInitialized()
	{
		BaseModule.GetModule<ImageDatabaseModule>().Queue(new Dictionary<string, string>
		{
			["logo.main"] = "https://carbonmod.gg/social.png"
		});
	}

	[ChatCommand("logo")]
	private void Show(BasePlayer player, string command, string[] args)
	{
		if (!BaseModule.GetModule<ImageDatabaseModule>().HasImage("logo.main"))
		{
			player.ChatMessage("The picture is still downloading.");
			return;
		}

		using var cui = CreateCUI();
		var root = cui.v2.CreateParent(CUI.ClientPanels.Overlay, LuiPosition.Full, Root)
			.SetDestroy(Root);
		cui.v2.CreateImageFromDb(root, LuiPosition.UpperCenter,
			new LuiOffset(-120, -146, 120, -20), "logo.main");
		cui.v2.SendUi(player);
	}

	private void Unload()
	{
		using var cui = CreateCUI();
		foreach (var player in BasePlayer.activePlayerList)
		{
			cui.Destroy(Root, player);
		}
	}
}
```

Queue your images every time the plugin loads. One that is already stored isn't downloaded again, and after a wipe the database starts empty. A picture can be about 4 MB at most.

| Call | Does |
| --- | --- |
| `Queue(key, url)` | Downloads one picture |
| `HasImage(key)` | Is it there yet? |
| `GetImageString(key)` | Its ID, for vitals, `CreateImage` and Oxide's `Png` |
| `AddImage(key, bytes)` | Stores a picture you made yourself |
| `GetQRCode("https://...")` | Makes a QR code and returns its ID |

Carbon's own pictures are there under short names, such as `checkmark`, `close`, `gear`, `star`, `reload`, `trashcan` and `folder`.

## Use a module that may be off

Vanish, Whitelist and the others are up to the server owner, and [each has a page](/modules/). Look it up by name, so your plugin still compiles when it isn't installed:

```cs
private bool IsOn(string module)
{
	return BaseModule.FindModule(module)?.IsEnabled() == true;
}
```

<For edition="carbon vanilla">

To call one, use its class. This hides an admin who types `/hide`:

```cs
[ChatCommand("hide"), AuthLevel(1)]
private void Hide(BasePlayer player, string command, string[] args)
{
#if !MINIMAL
	var vanish = BaseModule.GetModule<VanishModule>();

	if (vanish.IsEnabled())
	{
		vanish.DoVanish(player, true);
	}
#endif
}
```

`#if !MINIMAL` keeps it working on Carbon Minimal, which doesn't have these modules.

</For>
<For edition="minimal">

Carbon Minimal doesn't come with the optional modules, so `IsOn("Vanish")` is always `false` there. Code that names a class like `VanishModule` has to be inside `#if !MINIMAL`.

</For>
