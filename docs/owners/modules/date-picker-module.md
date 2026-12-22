---
title: Date Picker Module
description: A built-in calendar window that the admin panel and plugins use to let players pick a date.
---

# Date Picker Module

The Date Picker module is a pop-up calendar where a player picks a year, month and day. The admin panel and plugins open it when they need a date from you. There's nothing for server owners to set up.

![Date Picker](/misc/datepicker_a.webp){width=1640px height=502px}

## Overview

| | |
|---|---|
| Module ID | `DatePicker` |
| Enabled by default | Yes |
| Can be disabled | No (always on) |
| Settings | None |
| Commands | None |
| Permissions | None |
| Marks server as modded | No |

## What players see

- A year box with `<` and `>` buttons. You can also type the year.
- A list of months and a grid of days.
- **NOW** jumps to today's date.
- **CONFIRM** sends the date back. **X** closes the window without picking.

In the admin panel, it opens when you set the in-game date on the **Environment** tab, and when you pick an end date for a ban.

## For developers

To open the date picker from your plugin, see [Date Picker Module (developers)](/devs/modules/date-picker-module).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
