---
title: Custom vitals
description: Add your own status bars above a player's health, with text, an icon and a countdown.
---

# Custom vitals

Vitals are the small bars above a player's health, like the ones for comfort or being wet. Your plugin can add its own, for one player or for everyone.

<VitalPreview />

Copy the code into a plugin and hand the result to `AddSharedVital` to show it to everyone:

```cs
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("AirdropVital", "You", "1.0.0")]
public class AirdropVital : VanillaPlugin
{
	private CustomVitalManager.SharedIdentifiableVital _vital;

	private void OnServerInitialized()
	{
		var info = CustomVitalManager.RentVitalInfo(
			backgroundColor: new Color(0.15f, 0.15f, 0.18f, 0.9f),
			leftText: "Airdrop inbound", leftTextColor: Color.white,
			rightText: "{timeleft:m\\:ss}", rightTextColor: Color.white,
			timeLeft: 307);

		_vital = CustomVitalManager.AddSharedVital(info);
	}

	private void Unload()
	{
		if (_vital != null)
		{
			CustomVitalManager.RemoveSharedVital(_vital);
		}
	}
}
```

Set every color. A color you leave out is fully transparent, and that includes the text.

## Show it to one player for a while

`AddVital` takes the player, and `expiry` is how many seconds it stays. Type `/rest` to get this one. It goes away by itself after a minute:

```cs
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("Rested", "You", "1.0.0")]
public class Rested : VanillaPlugin
{
	[ChatCommand("rest")]
	private void Rest(BasePlayer player, string command, string[] args)
	{
		var info = CustomVitalManager.RentVitalInfo(
			backgroundColor: new Color(0.2f, 0.4f, 0.25f, 0.9f),
			leftText: "Rested", leftTextColor: Color.white,
			rightText: "{timeleft:s}s", rightTextColor: Color.white,
			timeLeft: 60);

		CustomVitalManager.AddVital(player, info, expiry: 60);
	}

	private void Unload()
	{
		foreach (var player in BasePlayer.allPlayerList)
		{
			CustomVitalManager.ClearVitals(player);
		}
	}
}
```

The countdown is only text. `expiry` is what removes the vital, so set both.

::: warning Remove your vitals in Unload
They don't belong to your plugin. Whatever you leave behind stays on screen and comes back when the player reconnects. `ClearVitals` removes the player's vitals from every plugin, so keep the vital and use `RemoveVital(player, vital)` if yours isn't the only one that uses them.
:::

## Change a vital that is showing

```cs
private void SetText(CustomVitalManager.IdentifiableVital vital, string text)
{
	vital.info.leftText = text;
	vital.SendUpdate();
}
```

| Call | Does |
| --- | --- |
| `vital.info` | The texts and colors. Nothing reaches players until `SendUpdate()` |
| `vital.SetTimeLeft(30)` | Starts the countdown again from 30. Follow it with `SendUpdate()` |
| `vital.RestartExpiry()` | Starts the time until it is removed again |
| `vital.RemoveSelf()` | Removes it |

A vital that was removed or has expired goes back to a pool and is used again for another one. Set your field to `null` once you remove it.

## Write the countdown your way

Put `{timeleft:...}` in either text and fill in the format. `h`, `m` and `s` are hours, minutes and seconds, doubled for a leading zero. Everything else needs `\\` in front of it in C#.

| In your code | With 307 seconds left |
| --- | --- |
| `"{timeleft:s}"` | 7 |
| `"{timeleft:m\\:ss}"` | 5:07 |
| `"{timeleft:hh\\:mm\\:ss}"` | 00:05:07 |
| `"{timeleft:m\\m\\ s\\s}"` | 5m 7s |

`s` stops at 59 because the rest is in the minutes. Use one `{timeleft}` for each text.

## Add an icon

`icon` takes the ID of a picture in the image database. Carbon comes with a few, for example `star`, `gear` and `checkmark`:

```cs
using Carbon.Base;
using Carbon.Modules;

private CustomVitalManager.PlayerIdentifiableVital AddStar(BasePlayer player)
{
	var images = BaseModule.GetModule<ImageDatabaseModule>();
	var info = CustomVitalManager.RentVitalInfo(
		icon: images.GetImageString("star"), iconColor: Color.yellow,
		backgroundColor: new Color(0f, 0f, 0f, 0.9f),
		leftText: "Lucky", leftTextColor: Color.white);

	return CustomVitalManager.AddVital(player, info);
}
```

To use your own picture, [store it first](/devs/using-modules#show-your-own-images).
