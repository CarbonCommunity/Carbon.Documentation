---
title: File Picker Module
description: A built-in file browser window that plugins use to let players pick a file on the server.
---

# File Picker Module

The File Picker module (module ID `File`) is an in-game file browser. Plugins open it when they want a player to choose a file from the server, such as a config or data file. There's nothing for server owners to set up.

![File Picker](/misc/filepicker_a.webp){width=1640px height=502px}

## Overview

| | |
|---|---|
| Module ID | `File` |
| Enabled by default | Yes |
| Can be disabled | No (always on) |
| Settings | None |
| Commands | None |
| Permissions | None |
| Marks server as modded | No |

## What players see

- A list of folders and files with their date and size. Click a folder to open it.
- Only files of the type the plugin asked for (for example `.json`) are shown.
- The plugin can stop players from leaving a starting folder.
- In the admin panel, the **Profiler** uses it to import saved profiles.
- Click a file to pick it. The **X** button closes the browser without picking.
- **DELETE** removes a file. Click it, then click **CONFIRM**.

::: warning
The browser can delete real files on your server. Only use plugins you trust that open it, and make sure they only open it for admins.
:::

## For developers

To open the file browser from your plugin, see [File Picker Module (developers)](/devs/modules/file-picker-module).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
