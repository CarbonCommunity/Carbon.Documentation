---
title: Interfaces with CUI
description: Read, keep and move Oxide style interfaces, and use Carbon's classic CUI builder.
---

# Interfaces with CUI

CUI is the older way to draw interfaces, and most plugins you'll meet are written with it. They run as they are. For a new interface, use [LUI](/devs/lui).

## One window, three ways

<LuiPicture name="classic" />

All three make this window. The first is what you find in Oxide plugins, the second is Carbon's shorter form of the same thing, and the third is LUI.

::: code-group

```cs [CuiHelper]
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("CuiHello", "You", "1.0.0")]
public class CuiHello : VanillaPlugin
{
	private const string Panel = "cuihello.panel";

	[ChatCommand("panel")]
	private void Open(BasePlayer player, string command, string[] args)
	{
		var container = new CuiElementContainer();

		container.Add(new CuiPanel
		{
			Image = { Color = "0.1 0.1 0.1 0.95" },
			RectTransform = { AnchorMin = "0.35 0.4", AnchorMax = "0.65 0.6" },
			CursorEnabled = true
		}, "Overlay", Panel);

		container.Add(new CuiLabel
		{
			Text = { Text = "Hello from CUI", FontSize = 18, Align = TextAnchor.MiddleCenter },
			RectTransform = { AnchorMin = "0 0.4", AnchorMax = "1 1" }
		}, Panel);

		container.Add(new CuiButton
		{
			Button = { Color = "0.7 0.2 0.2 1", Close = Panel },
			Text = { Text = "Close", FontSize = 14, Align = TextAnchor.MiddleCenter },
			RectTransform = { AnchorMin = "0.35 0.1", AnchorMax = "0.65 0.35" }
		}, Panel);

		CuiHelper.DestroyUi(player, Panel);
		CuiHelper.AddUi(player, container);
	}
}
```

```cs [CUI]
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("CuiHello", "You", "1.0.0")]
public class CuiHello : VanillaPlugin
{
	private const string Panel = "cuihello.panel";

	[ChatCommand("panel")]
	private void Open(BasePlayer player, string command, string[] args)
	{
		using var cui = CreateCUI();

		var container = cui.CreateContainer(Panel, "0.1 0.1 0.1 0.95",
			xMin: 0.35f, xMax: 0.65f, yMin: 0.4f, yMax: 0.6f,
			needsCursor: true, destroyUi: Panel);

		cui.CreateText(container, Panel, "1 1 1 1", "Hello from CUI", 18, yMin: 0.4f);

		cui.CreateProtectedButton(container, Panel, "0.7 0.2 0.2 1", "1 1 1 1", "Close", 14,
			xMin: 0.35f, xMax: 0.65f, yMin: 0.1f, yMax: 0.35f,
			command: "cuihello.close");

		cui.Send(container, player);
	}

	[ProtectedCommand("cuihello.close")]
	private void Close(ConsoleSystem.Arg arg)
	{
		using var cui = CreateCUI();
		cui.Destroy(Panel, arg.Player());
	}
}
```

```cs [LUI]
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("CuiHello", "You", "1.0.0")]
public class CuiHello : VanillaPlugin
{
	private const string Panel = "cuihello.panel";

	[ChatCommand("panel")]
	private void Open(BasePlayer player, string command, string[] args)
	{
		using var cui = CreateCUI();

		var panel = cui.v2.CreateParent(CUI.ClientPanels.Overlay,
				new LuiPosition(0.35f, 0.4f, 0.65f, 0.6f), Panel)
			.SetColor("0.1 0.1 0.1 0.95").SetDestroy(Panel).AddCursor();

		cui.v2.CreateText(panel, new LuiPosition(0, 0.4f, 1, 1), LuiOffset.None,
			18, LuiColors.White, "Hello from CUI", TextAnchor.MiddleCenter);

		var close = cui.v2.CreateButton(panel, new LuiPosition(0.35f, 0.1f, 0.65f, 0.35f),
			LuiOffset.None, null, "0.7 0.2 0.2 1").SetButtonClose(Panel);
		cui.v2.CreateText(close, LuiPosition.Full, LuiOffset.None,
			14, LuiColors.White, "Close", TextAnchor.MiddleCenter);

		cui.v2.SendUi(player);
	}
}
```

:::

## Run an Oxide interface

Put the plugin in `carbon/plugins`. `CuiHelper`, `CuiElementContainer`, `CuiPanel`, `CuiLabel`, `CuiButton` and the rest work the way they do on Oxide.

<For edition="carbon minimal">

`using Oxide.Game.Rust.Cui;` stays where it is. Carbon points it at its own classes while it compiles.

</For>
<For edition="vanilla">

Carbon Vanilla has the same classes in `Carbon.Components`. When you move a plugin over, change `using Oxide.Game.Rust.Cui;` to `using Carbon.Components;`.

</For>

Two hooks see what goes through `CuiHelper` and the CUI builder: `CanUseUI` runs before an interface is sent, and anything but `null` stops it. `OnDestroyUI` runs when one is removed. LUI doesn't call `CanUseUI`.

## Move a call from CUI to LUI

Watch the order of the numbers. CUI names them and pairs up the x and y values. LUI takes one corner, then the other.

<!-- example: CUI cui, CuiElementContainer container, string parent -->
```cs
cui.CreatePanel(container, parent, "0.2 0.2 0.2 1", xMin: 0, xMax: 0.5f, yMin: 0, yMax: 1); // [!code --]
cui.v2.CreatePanel(parent, new LuiPosition(0, 0, 0.5f, 1), LuiOffset.None, "0.2 0.2 0.2 1"); // [!code ++]
```

| CUI | LUI |
| --- | --- |
| `CreateContainer(name, color, ...)` | `CreateParent(layer, position, name)` |
| `xMin, xMax, yMin, yMax` | `new LuiPosition(xMin, yMin, xMax, yMax)` |
| `OxMin, OxMax, OyMin, OyMax` | `new LuiOffset(xMin, yMin, xMax, yMax)` |
| `needsCursor: true` | `.AddCursor()` |
| `destroyUi: name` | `.SetDestroy(name)` |
| `CreateProtectedButton(..., text, size, ...)` | `CreateButton` and a `CreateText` inside it |
| `id: name` | `name: name` |
| `cui.Send(container, player)` | `cui.v2.SendUi(player)` |

`cui.Destroy(name, player)` is the same for both.

## The CUI builder

Every method takes the container, then the parent. What it returns works as the parent for the next one:

```cs
private void DrawCard(CUI cui, CuiElementContainer container, string window)
{
	var card = cui.CreatePanel(container, window, "0.2 0.2 0.2 1",
		xMin: 0.05f, xMax: 0.95f, yMin: 0.5f, yMax: 0.9f);

	cui.CreateItemImage(container, card, itemID: -932201673, skinID: 0, "1 1 1 1",
		xMax: 0f, OxMin: 8, OxMax: 48, OyMin: 8, OyMax: -8);

	cui.CreateText(container, card, "1 1 1 1", "Scrap", 14,
		OxMin: 60, align: TextAnchor.MiddleLeft);
}
```

| Method | Makes |
| --- | --- |
| `CreatePanel` | A rectangle. `blur: true` blurs what is behind it |
| `CreateText` | Text |
| `CreateProtectedButton`, `CreateProtectedInputField` | A button or text field whose command players can't type. Catch it with `[ProtectedCommand]` |
| `CreateButton`, `CreateInputField` | The same with a normal console command |
| `CreateImage` | A picture from the [image database](/devs/using-modules#show-your-own-images). A plain panel until it is stored |
| `CreateClientImage` | A picture the player downloads from a URL |
| `CreateItemImage`, `CreatePlayerImage`, `CreateSprite`, `CreateQRCodeImage` | An item, a Steam avatar, a game texture, a QR code |
| `CreateScrollView`, `CreateCountdown` | A scrolling area, a text that counts by itself |

### Update one element

Give it an `id` when you create it, then send the change:

```cs
private void SetScore(BasePlayer player, int score)
{
	using var cui = CreateCUI();
	using var updates = cui.UpdatePool();

	updates.Add(cui.UpdateText("cuihello.score", "1 1 1 1", $"{score}", 14));
	updates.Send(player);
}
```

### Keep a finished interface

An interface that is the same for everyone only has to be built once:

```cs
private void ShowRules(BasePlayer player)
{
	using var cui = CreateCUI();

	if (cui.CacheInstance.TrySend("rules", player))
	{
		return;
	}

	var container = cui.CreateContainer("rules", "0 0 0 0.9", destroyUi: "rules");
	cui.CreateText(container, "rules", "1 1 1 1", "Be nice.", 30);

	cui.CacheInstance.TryStore("rules", container);
	cui.CacheInstance.TrySend("rules", player);
}
```
