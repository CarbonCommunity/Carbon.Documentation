---
title: Color Picker Module
description: Open Carbon's built-in color picker for a player and get the chosen color back in your plugin.
---

# Color Picker Module

The Color Picker module shows a player a color grid with brightness and alpha controls, plus a hex input. When the player picks a color, your callback runs. Use it whenever your plugin lets players or admins choose a color.

![Color Picker](/misc/colorpicker_a.webp){width=1640px height=502px}

## Quick start

```csharp
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("ColorDemo", "you", "1.0.0")]
public class ColorDemo : CarbonPlugin
{
    [ChatCommand("color")]
    private void ColorCommand(BasePlayer player, string command, string[] args)
    {
        var picker = BaseModule.GetModule<ColorPickerModule>();

        picker.Open(player, (hex, raw, alpha) =>
        {
            player.ChatMessage($"You picked <color=#{hex.TrimStart('#')}>this color</color> (alpha {alpha:0.00})");
        });
    }
}
```

## Module facts

| | |
|---|---|
| Class | `ColorPickerModule` (namespace `Carbon.Modules`) |
| Module name | `ColorPicker` |
| Always enabled | Yes. Owners can't turn it off. |
| Config | None |
| Source | [ColorPickerModule.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modules/ColorPickerModule/ColorPickerModule.cs) |

## API

### Open

```csharp
public void Open(BasePlayer player, Action<string, string, float> onColorPicked)
```

Opens the picker for `player`. The callback gets three values:

| Parameter | Type | What it is |
|---|---|---|
| `hex` | `string` | The hex color. |
| `raw` | `string` | The color as a Rust UI color string, like `"0.5 0.2 0.7"`. |
| `alpha` | `float` | The alpha (opacity) from the slider, `0` to `1`. Starts at `1`. |

The format of `hex` and `raw` depends on how the player picked:

| Picked from | `hex` | `raw` |
|---|---|---|
| The color grid | `RRGGBBAA`, no `#` | `"r g b"` |
| The hex input box | `#` plus what the player typed | `"r g b a"` |

::: tip
Normalize the value before you store it, for example `"#" + hex.TrimStart('#')`. To build a Rust UI color yourself, use `CUI.HexToRustColor("#" + hex.TrimStart('#'), alpha)`.
:::

The callback runs once, when the player clicks a color or submits a hex value. Changing brightness or alpha does not call it. If the player closes the picker with the X button, the callback is not called.

### Close

```csharp
public void Close(BasePlayer player)
```

Closes the picker for `player`. The picker also closes itself after a color is picked.

## Full example

This plugin lets each player pick a name color and saves it.

```csharp
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Modules;
using Oxide.Core;

namespace Carbon.Plugins;

[Info("NameColors", "you", "1.0.0")]
[Description("Lets players pick a chat name color.")]
public class NameColors : CarbonPlugin
{
    private Dictionary<ulong, string> _colors = new();
    private ColorPickerModule _picker;

    private void OnServerInitialized()
    {
        _picker = BaseModule.GetModule<ColorPickerModule>();
        _colors = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, string>>(Name) ?? new();
    }

    [ChatCommand("namecolor")]
    private void NameColorCommand(BasePlayer player, string command, string[] args)
    {
        _picker.Open(player, (hex, raw, alpha) =>
        {
            var color = "#" + hex.TrimStart('#');
            _colors[player.userID] = color;
            Interface.Oxide.DataFileSystem.WriteObject(Name, _colors);

            player.ChatMessage($"Your name color is now <color={color}>{color}</color>.");
        });
    }
}
```

## Related

- [Integrating modules](/devs/modules/integrating-modules)
- [Modal module](/devs/modules/modal-module) (its color fields use this picker)
- [Color Picker for server owners](/owners/modules/color-picker-module)
