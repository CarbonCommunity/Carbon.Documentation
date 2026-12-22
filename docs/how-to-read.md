---
title: How to Read
description: How this documentation site is organized and how to find what you need quickly.
search: false
---

# How to Read the Docs

This page explains how the Carbon docs are laid out, so you can find answers fast. It's for anyone new to the site, whether you run a server or write plugins.

## Quick start

1. **Run a server?** Click **Server Owners** in the top bar.
2. **Write plugins or work on Carbon?** Click **Developers** in the top bar.
3. **Looking for something specific?** Press `Ctrl` + `K` (or `/`) and search.

## The two main sections

The site is split into two sections. Each one has its own sidebar.

| Section | Who it's for | What's in it |
| --- | --- | --- |
| [Server Owners](/owners/getting-started) | People who run a Rust server | Installing, configuring and updating Carbon, moving from Oxide, features, modules, troubleshooting. |
| [Developers](/devs/) | People who write plugins or contribute to Carbon | Setting up a project, plugin basics, features like timers and UI, snippets, and how Carbon itself works. |

You can jump between them at any time. The first link at the top of each sidebar switches to the other section:

- **Switch to Developer docs** takes you from the owner pages to the developer pages.
- **Switch to Server Owner docs** takes you back.

## The top bar

| Menu | What you'll find |
| --- | --- |
| **Home** | The front page. |
| **Server Owners** | The owner section. |
| **Developers** | The developer section. |
| **Tutorials** | Longer, step-by-step guides, including the [Beginner's Guide](/tutorials/beginners-guide) to writing plugins. |
| **News** | Announcements and update posts. |
| **References** | Searchable lists generated from Carbon and Rust. See below. |
| **Tools** | Web tools that work with your server. See below. |
| **Changes** | [Release Notes](/references/release-notes/) for each Carbon release, and the [Commits](/references/commits/) log. |

## References

References are lookup lists, not guides. Use them when you know what you're looking for.

- **Carbon**: [Hooks](/references/hooks/), [Commands](/references/commands/), [ConVars](/references/convars/) and [Switches](/references/switches/) (startup options).
- **Rust**: [Items](/references/items/), [Blueprints](/references/blueprints/), [Entities](/references/entities/), [Prefabs](/references/prefabs/), [Loot Tables](/references/loot/), [ConVars](/references/rust-convars/) and [Commands](/references/rust-commands/).

Most lists have their own search box at the top.

## Tools

The [Tools](/tools/) pages run in your browser. They include a [Control Panel](/tools/control-panel/) to manage your server over RCon, a [Profiler Panel](/tools/profiler-panel/) to open Carbon profiler recordings, a [Server Browser](/tools/server-browser/), a [Changelog Generator](/tools/changelog-generator/) and a [Layout Designer](/tools/layout-designer/).

## Reading a page

Most pages follow the same order:

1. A short intro saying what the page covers and who it's for.
2. A quick start with the shortest working steps or code.
3. Details, with the most-used parts first.
4. **Related** links to similar pages.

The **On this page** outline on the right lets you jump to any heading.

### Callout boxes

Colored boxes highlight things you shouldn't miss:

::: tip
Helpful advice or a shortcut.
:::

::: info Carbon 3.0
What changes in Carbon 3.0. The rest of the page describes the current stable release.
:::

::: warning
Something that can go wrong if you skip it.
:::

::: danger
Something that can break your server or lose data.
:::

### Code blocks

Code blocks have a copy button in the top-right corner. Some show tabs, for example **Windows** and **Linux**. Pick the one that matches your system.

## Searching

Press `Ctrl` + `K` (`Cmd` + `K` on macOS) or `/` to open search. It searches page titles, headings and text. Most reference lists also have their own search box.

## Found a mistake?

Click **Suggest a change** at the bottom of any page to edit it on GitHub. If you're stuck on a problem, read [How to Ask](/how-to-ask) and then ask in the [Carbon Discord](https://discord.gg/carbonmod).
