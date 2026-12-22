---
title: LUI (Lightweight UI)
description: LUI is Carbon's fast, chainable API for building and updating Rust CUI from Carbon plugins.
---

# LUI (Lightweight UI)

LUI is Carbon's built-in API for building Rust UI (CUI). You create elements with short method calls, chain extra settings onto them, and send the result to a player as compact bytes. It is part of Carbon, so there is nothing to install.

You reach it through `cui.v2` on a `CUI` instance.

## Quick start

This plugin opens a small window with a close button when a player types `/hello`.

```csharp
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("LuiExample", "you", "1.0.0")]
public class LuiExample : CarbonPlugin
{
    private const string Root = "luiexample.root";

    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        // Disposing the CUI returns all LUI elements to the pool
        using CUI cui = new CUI(CuiHandler);

        // A full-screen parent on the Overlay layer. SetDestroy removes an old copy first.
        var root = cui.v2.CreateParent(CUI.ClientPanels.Overlay, LuiPosition.Full, Root)
            .SetDestroy(Root);

        // A 300x150 window in the middle of the screen
        var window = cui.v2.CreatePanel(root, LuiPosition.MiddleCenter, new LuiOffset(-150, -75, 150, 75), "0.1 0.1 0.1 0.95")
            .AddCursor();

        cui.v2.CreateText(window, LuiPosition.Full, new LuiOffset(0, 40, 0, 0), 18, LuiColors.White, "Hello from LUI!", TextAnchor.MiddleCenter);

        var close = cui.v2.CreateButton(window, LuiPosition.LowerCenter, new LuiOffset(-50, 10, 50, 40), "luiexample.close", "0.7 0.2 0.2 1");
        cui.v2.CreateText(close, LuiPosition.Full, LuiOffset.None, 14, LuiColors.White, "Close", TextAnchor.MiddleCenter);

        cui.v2.SendUi(player);
    }

    // Buttons are protected by default, so the command must be a ProtectedCommand
    [ProtectedCommand("luiexample.close")]
    private void CloseCommand(ConsoleSystem.Arg arg)
    {
        var player = arg.Player();
        if (player == null) return;

        using CUI cui = new CUI(CuiHandler);
        cui.Destroy(Root, player);
    }
}
```

The steps are always the same:

1. Create a `CUI` with `using`, passing your plugin's `CuiHandler`.
2. Create a parent with `cui.v2.CreateParent`.
3. Add child elements with `cui.v2.Create...`, and chain `Set...` methods to adjust them.
4. Send it with `cui.v2.SendUi(player)`.

::: info Carbon 3.0
In 3.0, `CuiHandler` is available on every plugin, not only `CarbonPlugin`. `TimerFormat` moves to `Carbon.Components`. [Learn more](/devs/project/carbon-3-migration)
:::

## Layout basics

Every element has a **position** (anchors) and an **offset** (pixels), like Unity's RectTransform.

- `LuiPosition(xMin, yMin, xMax, yMax)` sets the anchors as fractions of the parent, from `0` to `1`. `(0, 0)` is the bottom-left corner.
- `LuiOffset(xMin, yMin, xMax, yMax)` moves the element's edges in pixels, relative to those anchors.

Common combinations:

| Goal | Position | Offset |
| --- | --- | --- |
| Fill the parent | `LuiPosition.Full` | `LuiOffset.None` |
| Fill the parent with a 10 px margin | `LuiPosition.Full` | `new LuiOffset(10, 10, -10, -10)` |
| Fixed 200x100 box in the center | `LuiPosition.MiddleCenter` | `new LuiOffset(-100, -50, 100, 50)` |
| Fixed box from the bottom-left of the parent | `LuiPosition.None` | `new LuiOffset(x, y, x + width, y + height)` |

Ready-made positions: `None`, `Full`, `UpperLeft`, `UpperCenter`, `UpperRight`, `MiddleLeft`, `MiddleCenter`, `MiddleRight`, `LowerLeft`, `LowerCenter`, `LowerRight`. `None` and `LowerLeft` are the same anchor, `(0, 0)`.

Colors are strings in the form `"r g b a"`, with values from `0` to `1`. `LuiColors` has a few constants: `Transparent`, `White`, `Gray`, `Black`, `Red`, `Green`, `Blue`.

### Parents and client layers

`CreateParent` attaches your root element to one of Rust's UI layers in `CUI.ClientPanels`:

`Overall`, `Overlay`, `OverlayNonScaled`, `Hud`, `HudMenu`, `Under`, `UnderNonScaled`, `Inventory`, `TechTree`, `Crafting`, `Contacts`, `Clans`, `Map`.

You can also pass a `string` parent (the name of an element that already exists on the client) or another `LuiContainer`.

### Four overloads per element

Every `Create...` method comes in four forms. Pick whichever is shortest:

```csharp
cui.v2.CreatePanel(string parent, LuiPosition position, LuiOffset offset, string color, string name = "");
cui.v2.CreatePanel(string parent, LuiOffset offset, string color, string name = "");             // position = LuiPosition.None
cui.v2.CreatePanel(LuiContainer parent, LuiPosition position, LuiOffset offset, string color, string name = "");
cui.v2.CreatePanel(LuiContainer parent, LuiOffset offset, string color, string name = "");
```

Passing the `LuiContainer` you got back from a previous call is the easiest way to nest elements.

### Element names

If you don't pass a `name`, LUI generates one. Give an element a fixed name when you need to update or destroy it later.

Set `cui.v2.generateNames = false` to turn off generated names. Then every element that has children needs a name you set yourself.

## Element types

Every method returns a `LuiContainer`, so you can chain `Set...` methods onto it.

| Method | Creates |
| --- | --- |
| `CreateParent(panel, position, name)` | Root element on a client layer. |
| `CreateEmptyContainer(parent, name, add)` | Element with only a RectTransform. Useful for grouping. Pass `add: true` or it isn't sent. |
| `CreatePanel(parent, position, offset, color)` | Colored rectangle. |
| `CreateText(parent, position, offset, fontSize, color, text, alignment)` | Text. |
| `CreateButton(parent, position, offset, command, color, isProtected = true)` | Clickable button that runs a console command. |
| `CreateInput(parent, position, offset, color, text, fontSize, command, charLimit = 0, isProtected = true, font, alignment)` | Text input. Runs the command with the typed text on submit. |
| `CreateSprite(parent, position, offset, sprite, color)` | Image from a Rust sprite path. |
| `CreateImage(parent, position, offset, png, color)` | Image from a file storage ID. |
| `CreateImageFromDb(parent, position, offset, dbName, color)` | Image from the Image Database. Returns `null` if the image isn't there. |
| `CreateRawImageFromDb(parent, position, offset, dbName, color)` | Raw image from the Image Database. Returns `null` if the image isn't there. |
| `CreateUrlImage(parent, position, offset, url, color)` | Image downloaded by the client from a URL. |
| `CreateItemIcon(parent, position, offset, shortname or itemId, skinId = 0, color)` | Item icon. Returns `null` for an unknown shortname. |
| `CreateSteamAvatar(parent, position, offset, steamId, color)` | Steam avatar. `steamId` is a `string`. |
| `CreateCountdown(parent, position, offset, fontSize, color, text, alignment, startTime, endTime, step, interval, command, isProtected = true)` | Client-side countdown text. |
| `CreateScrollView(parent, position, offset, vertical, horizontal, ...)` | Scrollable area. |
| `CreateHorizontalLayoutGroup(parent, position, offset, spacing)` | Lays children out in a row. |
| `CreateVerticalLayoutGroup(parent, position, offset, spacing)` | Lays children out in a column. |
| `CreateGridLayoutGroup(parent, position, offset, cellSize)` | Lays children out in a grid. |
| `CreateContentFitter(parent, position, offset, horizontal, vertical)` | Resizes to fit its content. |
| `CreateLayoutElement(parent, position, offset, minWidth, minHeight)` | Size hints for layout groups. |
| `CreateDraggable(parent, position, offset, color, filter, ...)` | Element the player can drag. |
| `CreateSlot(parent, position, offset, filter)` | Drop target for draggables. |
| `CreateCanvasGroup(parent, position, offset, alpha, blocksRaycasts, interactable)` | Controls alpha and input for its children. |
| `CreateMask(parent, position, offset, showMaskGraphic, color)` | Hides children outside its area. |
| `CreateTooltip(parent, position, offset, text, ...)` | Transparent area that shows a tooltip on hover. |

### Text

`CreateText` takes the font size, color, text and alignment. When you pass a `string` parent with a position, alignment defaults to `MiddleCenter`. The other overloads default to `UpperLeft`, so pass the alignment you want.

```csharp
cui.v2.CreateText(window, LuiPosition.Full, LuiOffset.None, 14, LuiColors.White, "Hello", TextAnchor.MiddleLeft)
    .SetTextFont(CUI.Handler.FontTypes.RobotoCondensedRegular)
    .SetTextOverflow(VerticalWrapMode.Truncate);
```

| Method | What it does |
| --- | --- |
| `SetText(text, fontSize = 0, color = null, alignment, update = false)` | Sets text, and optionally size, color and alignment. |
| `SetTextColor(color)` | Sets the color. |
| `SetTextFont(font)` | Sets the font from `CUI.Handler.FontTypes`. |
| `SetTextAlign(align)` | Sets the alignment (`TextAnchor`). |
| `SetTextOverflow(verticalOverflow)` | Sets vertical overflow (`VerticalWrapMode`). |

Fonts in `CUI.Handler.FontTypes`: `RobotoCondensedBold`, `RobotoCondensedRegular`, `RobotoRegular`, `RobotoMonoBold`, `RobotoMonoRegular`, `PermanentMarker`, `DroidSansMono`, `Poxel`, `LCD`, `PressStart`, `Dripping`, `SuperChiby`, `NoToEmoji`, `NotoSansArabicBold`, `NotoSansArabicRegular`, `NotoSansHebrewBold`, `NotoSansCJKBold`, `Unifont`.

### Buttons

Buttons run a console command when clicked. `isProtected` is `true` by default, which wraps the command with `Community.Protect`. Register the handler with `[ProtectedCommand]`, as in the quick start. See [Commands](/devs/features/commands).

| Method | What it does |
| --- | --- |
| `SetButton(command = null, color = null)` | Sets the command and color. The command is used as given (not protected). |
| `SetButtonColors(color, normalColor, highlightedColor, pressedColor, selectedColor, disabledColor, colorMultiplier, fadeDuration)` | Sets the color for each button state. |
| `SetButtonClose(name)` | Destroys the named element when clicked. |
| `SetButtonSprite(sprite, imageType)` | Sets the button sprite. |
| `SetButtonMaterial(material)` | Sets the button material. |
| `SetButtonInteractable(bool)` | Enables or disables clicking. |

### Input fields

The input runs its command with the typed text appended when the player submits. Like buttons, the command is protected by default.

| Method | What it does |
| --- | --- |
| `SetInput(color, text, fontSize, command, charLimit, font, alignment, update)` | Sets the main input options. |
| `SetInputPassword(bool)` | Hides the typed characters. |
| `SetInputReadOnly(bool)` | Makes the field read-only. |
| `SetInputAutoFocus(bool)` | Focuses the field when it appears. |
| `SetInputKeyboard(needsKeyboard = false, hudMenuInput = false)` | Controls keyboard capture. |
| `SetInputLineType(lineType)` | Single line or multi line (`InputField.LineType`). |
| `SetInputPlaceholder(placeholderId)` | Uses another element as placeholder. |
| `SetInputInteractable(bool)` | Enables or disables input. |

### Images

| Method | What it does |
| --- | --- |
| `SetColor(color)` | Tint color. Also the panel color. |
| `SetMaterial(material)` | Image material. |
| `SetSprite(sprite, color, imageType)` | Rust sprite. |
| `SetImage(png, color)` | File storage image. |
| `SetImageType(imageType)` | `Simple`, `Sliced`, `Tiled` or `Filled`. |
| `SetFillCenter(bool)`, `SetImageSlice(slice)`, `SetPpuMultiplier(value)` | Options for sliced images. |
| `SetItemIcon(itemId, skinId)` | Item icon. |
| `SetUrlImage(url, color)` | Raw image from a URL. |
| `SetRawImage(png, color)` | Raw image from file storage. |
| `SetSteamIcon(steamId, color)` | Steam avatar. `steamId` is a `string`. |
| `SetRawSprite(sprite, color)`, `SetRawMaterial(material, color)` | Raw image sprite and material. |

::: tip
URL images are downloaded by each client and can appear late. Prefer the [Image Database](/devs/modules/image-db-module) with `CreateImageFromDb`.
:::

### Countdowns

A countdown runs on the client, so the server doesn't need to send updates. The text replaces `%TIME_LEFT%` with the remaining time. When it reaches the end, it runs `command` (if set, protected by default like buttons) and destroys itself.

| Method | What it does |
| --- | --- |
| `SetCountdown(startTime, endTime, step = 1, interval = 1, command = null, numberFormat = null)` | Sets the countdown range and speed. |
| `SetCountdownDestroy(bool)` | Whether the element is destroyed at the end. Default `true`. |
| `SetCountdownTimerFormat(TimerFormat)` | Time format, for example `TimerFormat.MinutesSeconds`. |

`TimerFormat` lives in the `Oxide.Game.Rust.Cui` namespace. In Carbon 3.0 it moves to `Carbon.Components`.

### Scroll views

Create the scroll view, then set the size of the scrolling content with `SetScrollContent`.

```csharp
var scroll = cui.v2.CreateScrollView(window, LuiPosition.Full, new LuiOffset(10, 10, -10, -10), vertical: true, horizontal: false)
    .SetScrollContent(new LuiPosition(0, 1, 1, 1), new LuiOffset(0, -600, 0, 0)); // 600 px tall content
```

`LuiScrollbar` is a struct you can pass as `verticalScrollOptions` or `horizontalScrollOptions`. Its fields are `disabled`, `invert`, `autoHide`, `handleSprite`, `size`, `handleColor`, `highlightColor`, `pressedColor`, `trackSprite`, `trackColor` and `fadeDuration`. Leave it as `default` for a standard scrollbar.

Other scroll methods: `SetScrollView(...)` (all options at once), `SetScrollPivot(pivot)` and `SetScrollbarPosition(horizontal, vertical)`.

### Layout groups

Layout groups position their children for you.

| Group | Methods |
| --- | --- |
| Horizontal | `SetHorizontalLayoutSpacing`, `SetHorizontalLayoutAlignment`, `SetHorizontalLayoutForceExpand`, `SetHorizontalLayoutControl`, `SetHorizontalLayoutScale`, `SetHorizontalLayoutPadding` |
| Vertical | `SetVerticalLayoutSpacing`, `SetVerticalLayoutAlignment`, `SetVerticalLayoutForceExpand`, `SetVerticalLayoutControl`, `SetVerticalLayoutScale`, `SetVerticalLayoutPadding` |
| Grid | `SetCellSize`, `SetCellSpacing`, `SetStartCorner`, `SetStartAxis`, `SetChildAlign`, `SetContraint`, `SetContraintCount`, `SetGridLayoutPadding` |
| Content size fitter | `SetFitMode` |
| Layout element | `SetPrefferedSize`, `SetMinimalSize`, `SetFlexible`, `SetIgnoreLayout` |

`SetContraint`, `SetContraintCount` and `SetPrefferedSize` are spelled this way in the API.

### Draggables and slots

`CreateDraggable` makes an element the player can drag, and `CreateSlot` makes a drop target. A draggable can only drop into slots with a matching `filter`.

Extra draggable methods: `SetDraggable(...)`, `SetDragAlpha`, `SetParentLimitIndex`, `SetDraggableParentPadding`, `SetDraggableAnchorOffset`, `SetDraggableRPC`. Slots use `SetSlot(filter)`.

## Common methods

These work on any element.

| Method | What it does |
| --- | --- |
| `AddCursor()` | Unlocks the mouse while the element is open. |
| `AddKeyboard()` | Captures the keyboard while the element is open. |
| `SetOutline(color, distance, useGraphicAlpha = false)` | Adds an outline. `distance` is a `Vector2`. |
| `SetAnchors(pos)`, `SetOffset(off)`, `SetAnchorAndOffset(pos, off)` | Moves or resizes the element. |
| `SetRotation(degrees)` | Rotates the element. |
| `SetRectParent(name)`, `SetRectIndex(index)` | Moves it to another parent, or changes its sibling index. |
| `SetDestroy(name)` | Destroys the named element before this one is created. |
| `SetFadeOut(seconds)` | Fade-out time when the element is destroyed. |
| `SetName(name)` | Renames the element. |
| `SetActiveSelf(bool)` | Shows or hides the element. |
| `SetTooltip(text, ...)` | Adds a tooltip. |
| `SetCanvasGroup(alpha, blocksRaycasts, interactable)`, `SetMask(showMaskGraphic)` | Adds a canvas group or mask. |

### Component-level settings

Some settings take the component type as a generic argument, such as `LuiTextComp`, `LuiImageComp`, `LuiButtonComp` or `LuiOutlineComp`. These methods don't return the container, so call them last or on their own line.

| Method | What it does |
| --- | --- |
| `SetEnabled<T>(bool)` | Enables or disables one component. |
| `SetFadeIn<T>(seconds)` | Fade-in time of one component. |
| `SetBlocksRaycast<T>(bool)` | Whether that component blocks clicks. |
| `SetPlaceholderParentId<T>(id)` | Sets the placeholder parent of a component. |
| `UpdateComp<T>()` | Returns the component itself so you can set any field. Creates it if missing. |

```csharp
var text = cui.v2.CreateText(window, LuiPosition.Full, LuiOffset.None, 14, LuiColors.White, "Fading in");
text.SetFadeIn<LuiTextComp>(0.5f);

// Set a field that has no helper method
text.UpdateComp<LuiTextComp>().verticalOverflow = "Overflow";
```

## Updating and destroying UI

You don't need to redraw a whole window to change one thing. Update the element by name, then send. Only the changed fields go over the network.

```csharp
using CUI cui = new CUI(CuiHandler);

cui.v2.UpdateText("luiexample.status", "Online", color: "0.3 0.9 0.3 1");
cui.v2.UpdateColor("luiexample.window", "0.2 0.2 0.2 0.95");
cui.v2.Update("luiexample.title").SetTextFont(CUI.Handler.FontTypes.RobotoCondensedBold);

cui.v2.SendUi(player);
```

| Method | What it updates |
| --- | --- |
| `Update(name)` | Nothing yet. Chain any `Set...` method onto it. |
| `UpdatePosition(name, pos)`, `UpdatePosition(name, off)`, `UpdatePosition(name, pos, off)` | Anchors, offset or both. |
| `UpdateRotation(name, rotation)` | Rotation. |
| `UpdateColor(name, color)` | Color. |
| `UpdateText(name, text, fontSize = 0, color = null)` | Text, and optionally size and color. |
| `UpdateButtonCommand(name, command, isProtected = true)` | Button command. |

To remove UI:

- `cui.Destroy(name, player)` destroys an element and its children.
- `SetDestroy(name)` on a new parent replaces the old copy in the same packet.
- `SetButtonClose(name)` closes an element when a button is clicked, with no server round trip.

## Sending and debugging

| Method | What it does |
| --- | --- |
| `SendUi(player)` | Builds and sends the UI as bytes. Use this one. |
| `GetUiBytes()` | Builds the UI once and returns the bytes. |
| `SendUiBytes(player, bytes)` | Sends bytes from `GetUiBytes()`. |
| `SendUiJson(player)` | Sends the UI as JSON. Slower, for debugging. |
| `ToJson()` | Returns the built UI as a JSON string. |

```csharp
// Print the built UI to the console to inspect it
Puts(cui.v2.ToJson());
```

The JSON isn't formatted. Paste it into a JSON formatter to read it.

## Performance tips

- Always create the `CUI` with `using`. Disposing it returns every element and component to LUI's pool.
- Don't keep a `LuiContainer` after the `CUI` is disposed. It goes back to the pool and gets reused.
- Use `SendUi`, not `SendUiJson`.
- Sending the same UI to many players? Call `GetUiBytes()` once and `SendUiBytes` for each player.
- Use `Update...` methods for small changes instead of redrawing the whole window.
- Use countdowns for timers. They run on the client and need no updates.
- Prefer images from the Image Database over URL images.

## Related

- [Commands](/devs/features/commands)
- [Image Database module](/devs/modules/image-db-module)
- [Source: LUI.cs](https://github.com/CarbonCommunity/Carbon/blob/production/src/Carbon.Components/Carbon.Common/src/Carbon/Components/LUI.cs)
