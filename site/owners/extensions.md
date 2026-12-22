---
title: Extensions and Harmony mods
description: Where a .dll goes that a plugin or author tells you to install, and how to check that it loaded.
---

# Extensions and Harmony mods

Sometimes a plugin needs a `.dll` next to it. Which folder it belongs in depends on what it is, and the author's instructions say so.

| What you have | Folder | Loads | Check with |
| --- | --- | --- | --- |
| A plugin, `.cs` or `.cszip` | `carbon/plugins` | at once | `c.plugins` |
| An extension, `.dll` | `carbon/extensions` | when the server starts | `c.extensions` |
| A Harmony mod, `.dll` | `HarmonyMods`, next to `carbon` | when the server starts | `harmony.mods` |

An **extension** is code that several plugins share, for example a Discord connection. A **Harmony mod** changes the game directly and also runs on a server without Carbon.

::: warning A .dll can do anything
It runs with the same rights as your server, and you can't read it like a `.cs` file. Only take them from people you trust.
:::

## Install an extension

1. Stop the server.
2. Put the `.dll` in `carbon/extensions`. Not in a folder inside it, Carbon only looks at the top.
3. Start the server and type `c.extensions`.

To update or remove one, stop the server first as well. Carbon doesn't swap extensions while it runs.

<For edition="carbon minimal">

## Oxide extensions

Files called `Oxide.Ext.Something.dll` go in the same folder, and Carbon adapts them while loading. If you came from Oxide, Carbon already moved them there on its first start.

</For>
<For edition="vanilla">

## Oxide extensions don't run on Vanilla

A file called `Oxide.Ext.Something.dll` needs the Oxide part of Carbon. Use [Carbon + Oxide](/owners/editions) if a plugin depends on one.

</For>

## If it isn't in the list

The log says why:

| Message | Meaning |
| --- | --- |
| `it has no ICarbonExtension entry point` | It is a plain library or a Harmony mod, not an extension. Try the folder the author names |
| `its assembly couldn't be loaded` | The file is damaged, or something it needs is missing |
| `Unresolved library: '...'` | It needs another `.dll`. The name is in the message |

Nothing at all in the log means the file is in the wrong place. Harmony mods report their errors through Rust, so look for the file name in the server's own log.

::: tip Many mods need no .dll
Plugins can patch the game themselves. If there is a `.cs` version of a Harmony mod, prefer it: it reloads without a restart and you can read what it does.
:::
