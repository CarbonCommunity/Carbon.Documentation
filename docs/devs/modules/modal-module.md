---
title: Modal Module
description: Show players a popup form with typed fields using Carbon's built-in Modal module, and read the answers in your plugin.
---

# Modal Module

The Modal module shows a player a popup form. You define the fields (text, numbers, toggles, colors, dropdown-style choices, buttons), and get the values back when they click confirm. Use it for settings screens and admin input without writing your own UI.

![Modal](/misc/modal_a.webp){width=1640px height=502px}

## Quick start

```csharp
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("ModalDemo", "you", "1.0.0")]
public class ModalDemo : CarbonPlugin
{
    [ChatCommand("form")]
    private void FormCommand(BasePlayer player, string command, string[] args)
    {
        var fields = new Dictionary<string, ModalModule.Modal.Field>
        {
            ["name"] = ModalModule.Modal.Field.Make("Name", ModalModule.Modal.Field.FieldTypes.String, required: true),
            ["age"] = ModalModule.Modal.Field.Make("Age", ModalModule.Modal.Field.FieldTypes.Integer, @default: 18)
        };

        BaseModule.GetModule<ModalModule>().Open(player, "About you", fields,
            onConfirm: (p, modal) =>
            {
                var name = modal.Get<string>("name");
                var age = modal.Get<int>("age");
                p.ChatMessage($"Hi {name}, you are {age}.");
            });
    }
}
```

## Module facts

| | |
|---|---|
| Class | `ModalModule` (namespace `Carbon.Modules`) |
| Module name | `Modal` |
| Always enabled | Yes. Owners can't turn it off. |
| Config | None |
| Source | [ModalModule.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modules/ModalModule/ModalModule.cs) |

## API

### Open

```csharp
public ModalModule.Modal Open(BasePlayer player,
    string title,
    Dictionary<string, ModalModule.Modal.Field> fields,
    Action<BasePlayer, ModalModule.Modal> onConfirm = null,
    Action onCancel = null,
    Action<ModalModule.Modal, string, ModalModule.Modal.Field, object, object> onFieldChanged = null)
```

| Parameter | What it does |
|---|---|
| `player` | Who sees the form. |
| `title` | Header text. |
| `fields` | The fields, by key. The key is what you pass to `Get`. Fields show in dictionary order. |
| `onConfirm` | Runs when the player clicks confirm and every field is valid. The modal closes after. |
| `onCancel` | Runs when the player closes the modal. |
| `onFieldChanged` | Runs after a field changes. Arguments: the modal, the field key, the field, the old value, and the raw input. The raw input is the text the player typed (a `string`, even for number and toggle fields) or the new index for enum fields. Read `field.Value` for the converted value. |

The modal draws on the next frame. Four fields fit on a page; more fields add page buttons.

### Close

```csharp
public void Close(BasePlayer player)
```

Closes the modal for `player`.

### Reading values

```csharp
T modal.Get<T>(string key)   // value of a field, or default if the key doesn't exist
T field.Get<T>()             // value of one field
```

`Get<T>` casts the stored value directly, so `T` must match the field type:

| Field type | Read it as | Notes |
|---|---|---|
| `String` | `string` | |
| `Integer` | `int` | |
| `Float` | `float` | |
| `ULong` | `ulong` | Good for Steam IDs. |
| `Boolean` | `bool` | Clicking toggles it. |
| `Enum` | `int` | The index into `Options`. |
| `RustColor` | `string` | Like `"1 0.5 0 1"`. Opens the [color picker](/devs/modules/color-picker-module). A color typed into the picker's hex box comes back as white (`"1 1 1 a"`), so pick from the grid. |
| `HexColor` | `string` | Like `"#FF8000FF"`. Opens the color picker. |
| `Button` | – | Has no value. Runs a callback. |

::: warning
Give `Integer`, `Float`, `ULong`, `Boolean` and `Enum` fields a `@default` of the right type (for example `0`, `0f`, `0UL`, `false`). If the player never touches the field, its value stays `null`, and `Get<int>` on `null` throws.
:::

## Creating fields

### Field.Make

```csharp
public static ModalModule.Modal.Field Make(string displayName, ModalModule.Modal.Field.FieldTypes type,
    bool required = false, object @default = null, bool isReadOnly = false,
    Func<ModalModule.Modal.Field, string> customIsInvalid = null)
```

| Parameter | What it does |
|---|---|
| `displayName` | Label shown next to the field. |
| `type` | One of the `FieldTypes` above. |
| `required` | The form can't be confirmed while this field is empty. |
| `@default` | Starting value. Must match the type. |
| `isReadOnly` | Show the value but don't allow changes. |
| `customIsInvalid` | Your own check. Return an error message to block confirm, or `null` if the value is fine. |

### EnumField.MakeEnum

```csharp
public static ModalModule.Modal.EnumField MakeEnum(string displayName, string[] options,
    bool required = false, object @default = null, bool isReadOnly = false,
    Func<ModalModule.Modal.Field, string> customIsInvalid = null)
```

Shows `options` with arrows to step through them. The value is the selected index (`int`). Use `@default: 0` to start on the first option.

### ButtonField.MakeButton

```csharp
public static ModalModule.Modal.ButtonField MakeButton(string displayName, string buttonName,
    Action<ModalModule.Modal> callback, bool isReadOnly = false)
```

Shows a button labeled `buttonName`. Clicking it runs `callback` and redraws the modal. Use it for actions like "Reset" or "Fill from my position".

## The Modal object

`Open` returns the `ModalModule.Modal`. Change it right after `Open` and the changes apply when it draws.

| Member | What it is |
|---|---|
| `Title` | Header text. |
| `Fields` | The field dictionary. |
| `Page` / `Pages` | Current page and the last page index. |
| `IsValid()` | `true` if no field is invalid. |
| `BackgroundColor` | Default `"0 0 0 0.99"`. |
| `PositionXMin`, `PositionXMax`, `PositionYMin`, `PositionYMax` | Screen anchors. Defaults `0.3`, `0.7`, `0.275`, `0.825`. |
| `Draw(BasePlayer player)` | Redraw the modal, for example after changing a field in code. |

## Full example

A settings form for a home teleport plugin, with validation, an enum, a color and a button.

```csharp
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("HomeSettings", "you", "1.0.0")]
[Description("Edit home teleport settings in a popup.")]
public class HomeSettings : CarbonPlugin
{
    private static readonly string[] Modes = { "Off", "Friends only", "Everyone" };

    private string _homeName = "Base";
    private int _cooldown = 60;
    private int _mode = 1;
    private bool _notify = true;
    private string _markerColor = "#FF8000FF";

    [ChatCommand("homesettings")]
    private void HomeSettingsCommand(BasePlayer player, string command, string[] args)
    {
        var fields = new Dictionary<string, ModalModule.Modal.Field>
        {
            ["name"] = ModalModule.Modal.Field.Make("Home name", ModalModule.Modal.Field.FieldTypes.String,
                required: true, @default: _homeName,
                customIsInvalid: f => f.Get<string>()?.Length > 20 ? "Max 20 characters" : null),

            ["cooldown"] = ModalModule.Modal.Field.Make("Cooldown (seconds)", ModalModule.Modal.Field.FieldTypes.Integer,
                @default: _cooldown,
                customIsInvalid: f => f.Get<int>() < 0 ? "Must be 0 or more" : null),

            ["mode"] = ModalModule.Modal.EnumField.MakeEnum("Who can visit", Modes, @default: _mode),

            ["notify"] = ModalModule.Modal.Field.Make("Notify on arrival", ModalModule.Modal.Field.FieldTypes.Boolean,
                @default: _notify),

            ["color"] = ModalModule.Modal.Field.Make("Map marker color", ModalModule.Modal.Field.FieldTypes.HexColor,
                @default: _markerColor),

            ["reset"] = ModalModule.Modal.ButtonField.MakeButton("Defaults", "Reset", modal =>
            {
                modal.Fields["cooldown"].Value = 60;
                modal.Fields["mode"].Value = 1;
                modal.Fields["notify"].Value = true;
            })
        };

        BaseModule.GetModule<ModalModule>().Open(player, "Home settings", fields,
            onConfirm: (p, modal) =>
            {
                _homeName = modal.Get<string>("name");
                _cooldown = modal.Get<int>("cooldown");
                _mode = modal.Get<int>("mode");
                _notify = modal.Get<bool>("notify");
                _markerColor = modal.Get<string>("color");

                p.ChatMessage($"Saved. Visitors: {Modes[_mode]}, cooldown {_cooldown}s.");
            },
            onCancel: () => player.ChatMessage("No changes saved."),
            onFieldChanged: (modal, key, field, oldValue, newValue) =>
            {
                Puts($"{player.displayName} changed {key}");
            });
    }
}
```

## Related

- [Integrating modules](/devs/modules/integrating-modules)
- [Color Picker module](/devs/modules/color-picker-module)
- [Modal for server owners](/owners/modules/modal-module)
