---
title: Get help
description: How to ask for help with Carbon so that you get an answer, and where to ask.
---

# Get help

People answer in their free time, and they answer what they can understand. Fill this in and paste the result into the [Carbon Discord](https://discord.gg/carbonmod).

<HelpMessage />

Nothing you type here is sent anywhere.

## Where to look first

- [Fix a problem](/owners/troubleshooting) has the common messages and what to do about them.
- Press <kbd>Ctrl</kbd> <kbd>K</kbd> and search this site for the error, a command or a hook.
- If one plugin misbehaves and the rest is fine, ask its author. The page you got it from usually has a support tab.

## Get the version and the log

Type `c.version` in the server console and copy the line it prints.

The log is `carbon/logs/Carbon.Core.log`. Copy from the first line that looks wrong, not from the last one. Later errors are often caused by the first.

If the server doesn't start at all, send `Carbon.Preloader.log` and `Carbon.Startup.log` from the same folder as well. If `Carbon.Preloader.log` isn't there, say that too: it means Carbon never ran.

::: warning Read it before you post it
Logs and configs can hold player addresses, passwords and webhook links. Cut those out.
:::

## What gets an answer

| Instead of | Write |
| --- | --- |
| "Vanish not working" | "`/vanish` says I have no permission, I am an owner" |
| "I get an error" | The error, as text and complete |
| "I tried everything" | "Reloaded it, restarted, same without other plugins" |
| A screenshot of the console | The text from it. People search for it |
| "Can someone help?" | The question. Nobody has to say yes first |

Say what you are after in the end, not only where you are stuck. There may be a shorter way.

## If you write plugins

Cut the code down until only the problem is left, and post that with the hook or method it is about. "`OnPlayerConnected` runs twice after `c.reload`" is a question someone can answer from their phone.

## You found a bug in Carbon

Does it still happen with all plugins out of the folder? Then it is ours. Open an [issue on GitHub](https://github.com/CarbonCommunity/Carbon/issues) with the steps to make it happen, the same version line and the log.

If a developer asks for a dump, this records for ten seconds and packs it with the log:

```console
c.devdump true 10
```

The zip is in `carbon/temp`. Take it out before the next start, which empties that folder, and check the log inside before you share it.
