---
title: Tools
description: Free browser tools for Carbon server owners and plugin developers.
---

# Tools

These tools run in your browser. You don't need to install anything. Some of them connect to your own server, others only work with files or data you give them.

| Tool | Use it to | Connects to your server |
| --- | --- | --- |
| [Control Panel](/tools/control-panel/) | Run and watch your server remotely | Yes |
| [Profiler Panel](/tools/profiler-panel/) | Read a profiler recording | No |
| [Layout Designer](/tools/layout-designer/) | Design in-game UI and get the C# code | Optional |
| [Server Browser](/tools/server-browser/) | Find public Rust servers | No |
| [Changelog Generator](/tools/changelog-generator/) | Write release notes as JSON | No |

## Control Panel

A remote admin dashboard for your Rust server. Add your server's address and RCon password, and you get a live console and chat.

Turn on **Bridge** mode to unlock the rest: players, permissions, entities, plugins, the profiler and a 3D map. Bridge mode needs Carbon's WebControlPanel set up on the server. See [WebControlPanel](/owners/features/webcontrolpanel) for the setup.

::: tip
If you open the Control Panel over `https://` and your server has no SSL certificate, change the page address to `http://` to connect. This isn't needed for a local server (`localhost` or `127.0.0.1`).
:::

The 3D map tab works best with the `WebPanelMap` plugin on your server. Without it, the map falls back to plain terrain from Carbon. To see buildings and textures, also point the map at the `Bundles` folder of your Rust client. The tab tells you what's missing.

Saved servers, including their passwords, are stored in your browser's local storage on your own computer.

[Open the Control Panel](/tools/control-panel/)

## Profiler Panel

A viewer for Carbon profiler recordings. Load a `.cprf` file (or drag it onto the page) to see assemblies, method calls and memory allocations. Each list can be sorted.

By default, Carbon saves recordings in the `carbon/profiles` folder. To learn how to record one, see [Profiler](/owners/features/profiler).

[Open the Profiler Panel](/tools/profiler-panel/)

## Layout Designer

A visual editor for Rust's in-game UI (CUI). Add panels, text, buttons, inputs and other elements, place them on a canvas, and copy the generated C#.

It can generate code for:

- **Carbon**: the LUI fluent API.
- **Oxide**: classic `CuiElementContainer` code.
- **Both**: one file that uses `#if CARBON` so it compiles on either.

With a Control Panel server in Bridge mode, you can also live-preview the layout on a real player's screen. The account needs the `draw_ui` permission.

[Open the Layout Designer](/tools/layout-designer/)

## Server Browser

A searchable list of public Rust servers. Search by name, IP, map or tags. Filter by region, Rust version and player count, or by tags such as wipe schedule, game mode and framework (Carbon or Oxide).

[Open the Server Browser](/tools/server-browser/)

## Changelog Generator

A form for writing Carbon release notes. Add changes under **Add**, **Update**, **Remove**, **Fix** and **Misc**, then copy the result as JSON or download it as a file. You can also import JSON from your clipboard to keep editing. Your draft is saved in your browser.

Carbon's [Release Notes](/references/release-notes/) are written in this format.

[Open the Changelog Generator](/tools/changelog-generator/)

## Related

- [WebControlPanel setup](/owners/features/webcontrolpanel)
- [Bridge (developers)](/devs/features/bridge)
- [Lightweight UI (LUI)](/devs/features/lightweight-ui)
- [Release Notes](/references/release-notes/)
