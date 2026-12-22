---
title: Interfaces with LUI
description: Draw windows, buttons, lists and images on a player's screen with LUI, Carbon's recommended UI builder.
---

# Interfaces with LUI

Show a window when a player types `/welcome`, and close it when they press the button. LUI is the builder to use for anything new.

<LuiPicture name="welcome" />

```cs
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("Welcome", "You", "1.0.0")]
public class Welcome : VanillaPlugin
{
	private const string Root = "welcome.root";

	[ChatCommand("welcome")]
	private void Open(BasePlayer player, string command, string[] args)
	{
		using var cui = CreateCUI();

		var root = cui.v2.CreateParent(CUI.ClientPanels.Overlay, LuiPosition.Full, Root)
			.SetDestroy(Root);

		var window = cui.v2.CreatePanel(root, LuiPosition.MiddleCenter,
			new LuiOffset(-180, -100, 180, 100), "0.11 0.11 0.1 0.97").AddCursor();

		// The red bar, 40 pixels high along the top of the window
		var bar = cui.v2.CreatePanel(window, new LuiPosition(0, 1, 1, 1),
			new LuiOffset(0, -40, 0, 0), "0.8 0.21 0.13 1");
		cui.v2.CreateText(bar, LuiPosition.Full, new LuiOffset(14, 0, -14, 0),
			16, LuiColors.White, "Welcome", TextAnchor.MiddleLeft);

		var text = $"Hi {player.displayName}.\nThe map wipes on Thursday at 18:00.";
		cui.v2.CreateText(window, LuiPosition.Full, new LuiOffset(16, 56, -16, -54),
			14, "0.9 0.88 0.85 1", text, TextAnchor.UpperLeft);

		var close = cui.v2.CreateButton(window, LuiPosition.LowerRight,
			new LuiOffset(-112, 12, -12, 44), "welcome.close", "0.26 0.25 0.23 1");
		cui.v2.CreateText(close, LuiPosition.Full, LuiOffset.None,
			14, LuiColors.White, "Close", TextAnchor.MiddleCenter);

		cui.v2.SendUi(player);
	}

	[ProtectedCommand("welcome.close")]
	private void Close(ConsoleSystem.Arg arg)
	{
		using var cui = CreateCUI();
		cui.Destroy(Root, arg.Player());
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

Every interface follows the same path:

1. `CreateCUI()` gives you a builder. Keep the `using`, it returns the pieces to a pool when you are done.
2. `CreateParent` picks the layer to draw on. `SetDestroy(Root)` removes the copy that is already open, so typing `/welcome` twice doesn't stack two windows.
3. Everything else goes inside something. The first argument is always the element it belongs to.
4. `SendUi` sends the finished interface to one player.

`AddCursor()` frees the mouse. A window with an input field needs `AddKeyboard()` too, or the player walks around while typing.

## Put things where you want them

Drag the rectangle, or type the numbers. The yellow rings are the anchors.

<LuiPlayground />

A rectangle has two parts:

- **Anchors** (`LuiPosition`) are fractions of the parent, from 0 to 1. `0, 0` is the lower left corner and `1, 1` the upper right.
- **Offsets** (`LuiOffset`) are pixels from those anchors. Right and up are positive, on a screen of 1280 x 720 that Rust scales to the monitor.

Shrink the parent in the playground to see the difference. With one anchor the rectangle keeps its size and stays by that corner. With `Full` it keeps its distance to every edge and stretches.

| You want | Position | Offset |
| --- | --- | --- |
| Fill the parent | `LuiPosition.Full` | `LuiOffset.None` |
| Fill it, 10 pixels from the edges | `LuiPosition.Full` | `new LuiOffset(10, 10, -10, -10)` |
| 200 x 100 in the middle | `LuiPosition.MiddleCenter` | `new LuiOffset(-100, -50, 100, 50)` |
| A 40 pixel bar along the top | `new LuiPosition(0, 1, 1, 1)` | `new LuiOffset(0, -40, 0, 0)` |
| The left half | `new LuiPosition(0, 0, 0.5f, 1)` | `LuiOffset.None` |

Both take their numbers as `xMin, yMin, xMax, yMax`. If you'd rather draw the whole thing with the mouse, the [layout designer](/tools/layout-designer/) writes this code for you.

## Do something when a button is pressed

A button runs a console command. LUI scrambles the command's name on every server start, so players can't type it themselves. Catch it with `[ProtectedCommand]`, and read what comes after the name from `arg`:

<!-- example: CUI cui, LUI.LuiContainer window -->
```cs
cui.v2.CreateButton(window, LuiPosition.LowerLeft,
	new LuiOffset(12, 12, 132, 44), "shop.buy rifle.ak 1", "0.3 0.46 0.24 1");
```

```cs
[ProtectedCommand("shop.buy")]
private void Buy(ConsoleSystem.Arg arg)
{
	var player = arg.Player();
	var item = arg.GetString(0);
	var amount = arg.GetInt(1, 1);

	player.ChatMessage($"You want {amount} x {item}.");
}
```

An input field works the same way. What the player typed comes last:

<!-- example: CUI cui, LUI.LuiContainer window -->
```cs
cui.v2.CreateInput(window, LuiPosition.Full, new LuiOffset(16, 60, -16, -60),
	LuiColors.White, "Search", 14, "shop.search",
	charLimit: 32, alignment: TextAnchor.MiddleLeft);
```

To close a window without asking the server, leave the command out and name what to close: `.SetButtonClose(Root)`.

## Change one thing without drawing it all again

<LuiPicture name="votes" />

Give the element a fixed name, then send only the change:

<!-- example: CUI cui, LUI.LuiContainer window, int _votes -->
```cs
cui.v2.CreateText(window, LuiPosition.LowerLeft, new LuiOffset(144, 12, 240, 44),
	14, LuiColors.White, $"{_votes} votes", TextAnchor.MiddleLeft, name: "welcome.votes");
```

```cs
private int _votes;

[ProtectedCommand("welcome.vote")]
private void Vote(ConsoleSystem.Arg arg)
{
	_votes++;

	using var cui = CreateCUI();
	cui.v2.UpdateText("welcome.votes", $"{_votes} votes");
	cui.v2.SendUi(arg.Player());
}
```

`UpdateColor`, `UpdatePosition`, `UpdateRotation` and `UpdateButtonCommand` do the same for the rest. For anything else, `Update("name")` gives you the element and you set what changes: `cui.v2.Update("welcome.votes").SetTextFont(CUI.Handler.FontTypes.PermanentMarker)`.

## Make a list that scrolls

<LuiPicture name="list" />

```cs
private void DrawPlayers(CUI cui, LUI.LuiContainer window)
{
	const int row = 34;
	var players = BasePlayer.activePlayerList;

	var scrollbar = new LuiScrollbar
	{
		size = 4,
		handleColor = "0.8 0.21 0.13 1",
		trackColor = "0.16 0.15 0.14 1"
	};

	var list = cui.v2.CreateScrollView(window, LuiPosition.Full,
		new LuiOffset(10, 10, -10, -44), vertical: true, horizontal: false,
		scrollSensitivity: 30f, verticalScrollOptions: scrollbar);
	list.SetScrollContent(new LuiPosition(0, 1, 1, 1),
		new LuiOffset(0, -players.Count * row, 0, 0));

	for (var i = 0; i < players.Count; i++)
	{
		var top = -i * row;
		var line = cui.v2.CreatePanel(list, new LuiPosition(0, 1, 1, 1),
			new LuiOffset(0, top - 30, -10, top), "0.2 0.19 0.18 1");
		cui.v2.CreateText(line, LuiPosition.Full, new LuiOffset(10, 0, -10, 0),
			14, LuiColors.White, players[i].displayName, TextAnchor.MiddleLeft);
	}
}
```

`SetScrollContent` says how tall the inside is. Here it hangs from the top and grows downward, 34 pixels for each player.

## Show an image

<!-- example: CUI cui, LUI.LuiContainer window, BasePlayer player -->
```cs
cui.v2.CreateItemIcon(window, LuiPosition.UpperLeft,
	new LuiOffset(16, -80, 80, -16), "rifle.ak");

cui.v2.CreateSteamAvatar(window, LuiPosition.UpperRight,
	new LuiOffset(-80, -80, -16, -16), player.UserIDString);

cui.v2.CreateImageFromDb(window, LuiPosition.MiddleCenter,
	new LuiOffset(-32, -32, 32, 32), "star");
```

Item names are on [Rustlas](https://rustlas.com/public/items). `CreateImageFromDb` takes a picture that the server has already stored: [put your own in the image database](/devs/using-modules#show-your-own-images). An unknown item or image prints a warning and then throws an exception, so nothing is sent. Ask `HasImage` first if the picture may still be downloading, as in that example.

`CreateUrlImage` makes each player download the picture from the web instead. It shows up a moment later than the rest.

## Everything you can create

All of these take a parent, a position and an offset first. Leave the position out and it is the lower left corner.

| Method | Makes |
| --- | --- |
| `CreateParent(layer, position, name)` | The start of an interface, on one of the game's layers |
| `CreatePanel(color)` | A filled rectangle |
| `CreateText(fontSize, color, text, alignment)` | Text. Always pass the alignment, the default isn't the same everywhere |
| `CreateButton(command, color)` | A clickable rectangle, put a text inside |
| `CreateInput(color, text, fontSize, command, charLimit)` | A text field |
| `CreateItemIcon(shortname, skinId)` | An item's icon |
| `CreateSteamAvatar(steamId)` | A profile picture |
| `CreateImageFromDb(name)`, `CreateImage(png)` | A picture stored on the server |
| `CreateUrlImage(url)` | A picture the player downloads |
| `CreateSprite(sprite, color)` | A picture from the game files |
| `CreateCountdown(fontSize, color, text, alignment, startTime, endTime)` | A text that counts by itself. Put `%TIME_LEFT%` in it |
| `CreateScrollView(vertical, horizontal)` | An area that scrolls |
| `CreateHorizontalLayoutGroup(spacing)`, `CreateVerticalLayoutGroup(spacing)`, `CreateGridLayoutGroup(cellSize)` | A box that places what is inside it for you |
| `CreateContentFitter`, `CreateLayoutElement` | Sizes inside those boxes |
| `CreateDraggable(color, filter)`, `CreateSlot(filter)` | Something to drag, and where it can be dropped |
| `CreateTooltip(text)` | An area with a hint on hover |
| `CreateMask`, `CreateCanvasGroup(alpha)` | Cuts off or fades everything inside |

The layers are `CUI.ClientPanels`: `Overlay` sits above the game and `Hud` with the health bars. `HudMenu`, `Under`, `Overall`, `Inventory`, `Crafting`, `Contacts`, `Clans`, `TechTree` and `Map` follow the game's own screens.

## Style an element

Chain these onto whatever you created.

| Setter | Does |
| --- | --- |
| `SetTextFont(CUI.Handler.FontTypes.RobotoCondensedRegular)` | Picks one of the game's fonts |
| `SetOutline("0 0 0 1", new Vector2(1, 1))` | Adds an outline |
| `SetRotation(45)` | Turns it, in degrees |
| `SetButtonColors(...)` | A color for hover, pressed and disabled |
| `SetInputPassword(true)`, `SetInputReadOnly(true)`, `SetInputAutoFocus(true)` | How a text field behaves |
| `SetSprite(...)`, `SetMaterial(...)` | A texture or blur from the game files |
| `SetCountdownTimerFormat(TimerFormat.MinutesSeconds)` | How a countdown writes the time |
| `SetFadeOut(0.3f)` | Fades it when it is destroyed |

Colors are `"red green blue alpha"`, each from 0 to 1. `LuiColors` has the common ones, and `CUI.HexToRustColor("#cb3520", 0.95f)` converts from hex. `SetFadeIn<LuiTextComp>(0.3f)` fades one part in and returns nothing, so it goes on its own line.

All the methods with their arguments are in the API reference: [the builder](/api/carbon-components-lui) and [the setters](/api/carbon-components-lui-luicontainer).

## Send one interface to everyone

If all players see the same thing, build it once:

```cs
private void ShowEveryone(CUI cui)
{
	var bytes = cui.v2.GetUiBytes();

	foreach (var player in BasePlayer.activePlayerList)
	{
		cui.v2.SendUiBytes(player, bytes);
	}
}
```

## When nothing shows up

- Print what you built with `Puts(cui.v2.ToJson())`. An element that is missing there was never created.
- Check the parent. If a parent is `null` or its name is wrong, the game drops the element.
- Check the alpha. `"1 0 0 0"` is invisible.
- Something is stuck on your screen: type `c.wipeui` in the game console (F1). It clears all plugin interfaces on your client.
