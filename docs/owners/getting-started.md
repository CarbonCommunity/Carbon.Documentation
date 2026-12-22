---
title: Getting Started
description: What Carbon is, which build to download, and how to get it running on your Rust server.
slug: getting-started
---

<script lang="ts" setup>
import CarbonBuildsDownloads from '@/components/CarbonBuildsDownloads.vue'
</script>

![alt](/logos/carbon-banner-dark-small.webp){.dark-only width=720px height=128px}
![alt](/logos/carbon-banner-light-small.webp){.light-only width=720px height=128px}

# Getting Started

Carbon is a modding framework for Rust dedicated servers. It runs your Oxide plugins, adds its own features on top, and keeps itself up to date.

This page is for server owners setting up Carbon for the first time.

## Install in 3 steps

1. Download the **Production** build for your operating system from [Downloads](#releases) below.
2. Extract the archive into your server's root folder, the one that contains `RustDedicated.exe` (Windows) or `RustDedicated` (Linux).
3. Start your server. On Linux, start it through `carbon.sh` (see [Installing Carbon](/owners/installing-carbon)).

When the server finishes booting, run `c.version` in the server console. If it prints a Carbon version, Carbon is running.

::: tip Coming from Oxide?
On a fresh install, Carbon copies your Oxide plugins, configs, data and lang files into the `carbon` folder on first start. Read [Moving from Oxide](/owners/oxide-porting) before you switch.
:::

## What Carbon gives you

- **Oxide plugin support.** Most Oxide plugins work without changes.
- **Automatic updates.** Carbon updates itself and its hooks when the server starts. See [Auto Updates](/owners/auto-updates).
- **Built-in modules.** An in-game admin panel, stack and gather managers, vanish, whitelist and more. See [What are modules?](/owners/modules/what-are-modules)
- **Extra server settings.** [CarbonAuto](/owners/features/carbonauto) adds convars for things Rust doesn't expose.
- **Tools.** A [web control panel](/owners/features/webcontrolpanel) and a [profiler](/owners/features/profiler) to find slow plugins.

## Which build should I pick?

Every build comes for **Windows** (`.zip`) and **Linux** (`.tar.gz`).

| Build | Use it when | Rust branch |
|---|---|---|
| **Production** | You run a live server. This is the stable build. | `public` / `release` |
| **Edge** | You want the newest Carbon changes before they reach Production. | `public` / `release` |
| **Experimental** | You want to test ideas that may never be released. | `public` / `release` |
| **Rust (Beta) Staging / Release / Aux01–03** | Your server runs one of Rust's beta branches. | matching branch |

Each build also comes in different types:

| Type | What it is |
|---|---|
| **Release** | Optimized build. Offered for Production and Rust (Beta) Release. |
| **Debug** | Includes extra debugging features for plugin developers, such as the `cszip_dev` folder. Offered for Edge, Experimental and the Rust beta builds. |
| **Minimal** | Runs plugins only. It leaves out the in-game admin panel, the optional modules and CarbonAuto. See [Minimal](/owners/features/minimal). |

::: tip
If you are not sure, pick **Production → Release** for your operating system.
:::

Carbon keeps you on the build you installed. A Production install only updates to newer Production builds. To switch builds later, see [Switching builds](/owners/auto-updates#switching-builds).

::: info Carbon 3.0
Carbon 3.0 is currently on the Edge build. It adds a **Vanilla** flavor (`.Vanilla` archives) that runs Carbon plugins only. [Learn more](/owners/carbon-3)
:::

## Downloads {#releases}

<CarbonBuildsDownloads></CarbonBuildsDownloads>

All builds are also listed on the [GitHub Releases page](https://github.com/CarbonCommunity/Carbon/releases). The source code lives at [github.com/CarbonCommunity](https://github.com/CarbonCommunity).

## Next steps

1. [Install Carbon](/owners/installing-carbon) with the full Windows and Linux steps.
2. [Configure Carbon](/owners/configuring-carbon) with `carbon/config.json`.
3. Learn how [auto updates](/owners/auto-updates) work, so a wipe-day update doesn't surprise you.
4. Open the in-game [admin panel](/owners/modules/admin-module) with `/cp`.

## Related

- [Installing Carbon](/owners/installing-carbon)
- [Moving from Oxide](/owners/oxide-porting)
- [Minimal build](/owners/features/minimal)
- [Troubleshooting](/owners/troubleshooting)
