---
title: Color Picker Module
description: A built-in color selection window that the admin panel and plugins use to let players pick a color.
---

# Color Picker Module

The Color Picker module is a pop-up window where a player picks a color, its brightness and its transparency. The admin panel and plugins open it when they need a color from you. There's nothing for server owners to set up.

![Color Picker](/misc/colorpicker_a.webp){width=1640px height=502px}

## Overview

| | |
|---|---|
| Module ID | `ColorPicker` |
| Enabled by default | Yes |
| Can be disabled | No (always on) |
| Settings | None |
| Commands | None |
| Permissions | None |
| Marks server as modded | No |

## What players see

- A color grid to click on.
- A brightness strip and a column of grey shades.
- An **ALPHA** box where you type the transparency, from `0` (invisible) to `1` (solid).
- A box where you can type a hex color code, such as `#FF8800`.
- An **X** button that closes the window.

The plugin that opened the window decides what happens with the color you pick.

In the admin panel, it opens when you change panel colors on the **Configuration** page, edit a color in the config editor, or fill in a color field in a pop-up form.

## For developers

To open the color picker from your plugin, see [Color Picker Module (developers)](/devs/modules/color-picker-module).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
