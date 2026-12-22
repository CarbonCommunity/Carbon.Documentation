---
title: Modal Module
description: A built-in pop-up form that the admin panel and plugins use to ask players for input.
---

# Modal Module

The Modal module shows pop-up forms (modals) in game. The admin panel and plugins use them to ask for input, such as a ban reason or a new group name. There's nothing for server owners to set up.

![Modal](/misc/modal_a.webp){width=1640px height=502px}

## Overview

| | |
|---|---|
| Module ID | `Modal` |
| Enabled by default | Yes |
| Can be disabled | No (always on) |
| Settings | None |
| Commands | None |
| Permissions | None |
| Marks server as modded | No |

## What players see

A form with a title and one or more fields. A field can be:

- Text, a whole number, a decimal number, or a large ID number (like a Steam ID).
- A yes/no toggle.
- A drop-down list of options.
- A color (Rust color or hex color).
- A button that runs an action.

Fields marked with a red `*` are required. **CONFIRM** only works once every required field is valid. **CANCEL** closes the form.

You'll see modals in the admin panel when you kick or ban a player, or create and edit permission groups.

## For developers

To show your own forms from a plugin, see [Modal Module (developers)](/devs/modules/modal-module).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
