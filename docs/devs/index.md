---
title: Developer Overview
description: The starting point for writing Carbon plugins and working on Carbon itself.
---

# Developer Overview

This is the developer side of the Carbon docs. Use it if you write plugins, use Carbon's modules from code, or want to work on Carbon itself.

New to Carbon development? Follow the **Start here** rows in order. Everything else is reference you can come back to.

## Start here

| Step | Page | What you get |
| --- | --- | --- |
| 1 | [Local server hosting](/devs/local-server-hosting) | A Rust server with Carbon running on your own PC. |
| 2 | [Creating your project](/devs/creating-your-project) | An IDE project with autocomplete for Rust and Carbon. |
| 3 | [Creating your first plugin](/devs/creating-your-first-plugin) | A working plugin with a hook and a chat command. |
| 4 | [Plugin basics](/devs/plugin-basics) | How plugins load, reload, log, store config and data. |
| 5 | [Creating hooks](/devs/creating-hooks) | How to react to game events and add your own hooks. |
| 6 | [Cookbook](/devs/cookbook) | Short copy-paste snippets for common tasks. |

::: tip Prefer a guided course?
The [Beginner's guide](/tutorials/beginners-guide) walks through a first plugin, hooks, config and localization step by step.
:::

## Plugin features

Tools Carbon gives your plugins on top of the Oxide API.

| Feature | What it does |
| --- | --- |
| [Commands](/devs/features/commands) | Chat, console and combined commands, with auth levels and permissions. |
| [Permissions](/devs/features/permissions) | Register permissions and check them for players and groups. |
| [Timers](/devs/features/timers) | Run code once, on repeat, or on the next frame. |
| [Web requests](/devs/features/web-requests) | Make HTTP calls with callbacks or `async`/`await`. |
| [Lightweight UI (LUI)](/devs/features/lightweight-ui) | Build CUI with a fluent C# API. |
| [Client entities](/devs/features/client-entities) | Show entities to specific players only. |
| [Conditionals](/devs/features/conditionals) | Compile code only when a condition (Carbon, branch, version) is met. |
| [Modifiers](/devs/features/modifiers) | Add fields and changes to Rust classes from your plugin. |
| [Extensions](/devs/features/extensions) | Share compiled code between plugins. |
| [ZIP script packages](/devs/features/zip-script-packages) | Split one plugin over many files. |
| [Vault](/devs/features/vault) | Store secrets (API keys, tokens) encrypted on the server. |
| [Bridge](/devs/features/bridge) | Let servers in your network talk to each other. |
| [Async shutdown](/devs/features/async-shutdown) | Ask the server to wait while your plugin finishes up. |
| [Custom vitals manager](/devs/features/custom-vitals-manager) | Show custom vitals in the player HUD. |
| [Mono profiler](/devs/features/mono-profiler) | Find slow code in plugins, modules and the game. |

## Using modules

Modules are Carbon features you can call from plugins.

| Page | What it does |
| --- | --- |
| [Integrating modules](/devs/modules/integrating-modules) | How to get a module instance and call it. |
| [Color picker](/devs/modules/color-picker-module) | Let a player pick a color in a popup. |
| [Date picker](/devs/modules/date-picker-module) | Let a player pick a date. |
| [File picker](/devs/modules/file-picker-module) | Let a player pick a file on the server. |
| [Image database](/devs/modules/image-db-module) | Load and serve images for your UI. |
| [Modal](/devs/modules/modal-module) | Show a form or dialog to a player. |

## The Carbon project

For contributors and anyone curious how Carbon works inside.

| Page | What it covers |
| --- | --- |
| [Project overview](/devs/project/) | What lives where and how the pieces fit. |
| [Repository layout](/devs/project/repository-layout) | The folders and projects in the Carbon repo. |
| [Building from source](/devs/project/building-from-source) | Set up, build and run Carbon locally. |
| [Architecture](/devs/project/architecture) | Boot order, managers and runtime systems. |
| [Hook pipeline](/devs/project/hook-pipeline) | How hooks are generated, patched and called. |
| [Extension points](/devs/project/extension-points) | Public hooks for building your own packages. |
| [Flavors and Ferrite](/devs/project/flavors-and-ferrite) | Carbon, Carbon Vanilla, and the .NET (Ferrite) server. |
| [Carbon 3.0 migration](/devs/project/carbon-3-migration) | What changes for plugins and contributors in 3.0. |
| [Testing](/devs/project/testing) | Carbon's test projects and how to run them. |
| [Contributing](/devs/project/contributing) | Branches, pull requests and conventions. |

## References

| Reference | What it lists |
| --- | --- |
| [Hooks](/references/hooks/) | Every hook, its arguments and return value. |
| [Commands](/references/commands/) | Carbon console commands. |
| [ConVars](/references/convars/) | Carbon console variables. |
| [Switches](/references/switches/) | Command-line switches for starting the server. |
| [Rust commands](/references/rust-commands/) and [Rust ConVars](/references/rust-convars/) | The game's own commands and variables. |
| [Items](/references/items/), [Entities](/references/entities/), [Prefabs](/references/prefabs/), [Blueprints](/references/blueprints/), [Loot](/references/loot/) | Game data for lookups. |
| [Release notes](/references/release-notes/) and [Commits](/references/commits/) | What changed in each Carbon build. |

## Tools

| Tool | What it does |
| --- | --- |
| [Layout designer](/tools/layout-designer/) | Design in-game UI visually and get ready-to-use C# code. |
| [Control panel](/tools/control-panel/) | Manage a server from your browser over RCON. |
| [Profiler panel](/tools/profiler-panel/) | Open and read Carbon profiler results in your browser. |
| [Changelog generator](/tools/changelog-generator/) | Write release notes as JSON. |
| [Server browser](/tools/server-browser/) | Search and filter the public Rust server list. |

See all tools on the [Tools](/tools/) page.

## Get help

- Read [How to ask](/how-to-ask) before posting a question.
- Join the [Carbon Discord](https://discord.gg/carbonmod) to talk with other developers.
