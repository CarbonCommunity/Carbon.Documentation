---
title: Auto Updates
description: How Carbon updates itself and its hooks when your server starts, and how to control it.
slug: auto-updates
---

# Auto Updates

Carbon checks for a newer build every time your server starts and installs it before the game loads. It also downloads the latest hooks. This page explains how that works and how to change it.

![Auto Updates](/misc/auto-updates.webp){width=1640px height=502px}

## Quick setup

Auto updates are on by default. You don't need to do anything.

To turn them off, set `Enabled` to `false` in `carbon/config.json` and restart:

```json
"SelfUpdating": {
  "Enabled": false,
  "HookUpdates": true,
  "RedirectUri": null
}
```

| Key | Default | What it does |
|---|---|---|
| `Enabled` | `true` | Updates Carbon on startup when a newer build is out. |
| `HookUpdates` | `true` | Downloads the latest hooks on startup. When `false`, Carbon uses the hooks already on disk. |
| `RedirectUri` | `null` | Download Carbon from this URL on every startup instead of GitHub. |

::: warning
The updater downloads with `curl`. Windows 10 and later include it. On Linux, make sure `curl` is installed.
:::

## What happens at startup

1. Carbon reads `SelfUpdating` from `carbon/config.json`. If `Enabled` is `false`, it skips to step 5.
2. It downloads the list of the latest Carbon builds from `api.carbonmod.gg` and compares it with the build you run.
3. If the latest version differs from yours, it downloads the same build type for your operating system from the [GitHub Releases page](https://github.com/CarbonCommunity/Carbon/releases). For example, a Production Release install on Linux gets `Carbon.Linux.Release.tar.gz` from `production_build`.
4. It replaces the files in `carbon/managed` and `carbon/native`. Nothing else is touched, so your plugins, configs and data are safe. A file that another process has locked is skipped, and the console says so.
5. The server keeps booting. Carbon prepares the Rust assemblies and loads.

The console tells you what happened, for example `Carbon Release is up to date` or `finished self-updating`.

## Which builds update when

Carbon only updates to newer versions of the build you installed. Production stays on Production, Edge stays on Edge, and so on. The build type stays the same too: a Minimal install gets the next Minimal build.

### Production

On Rust's wipe days, a new Carbon build often only works with the new Rust version. To avoid breaking your server, a **Production** install won't update to such a build until your Rust server is updated too.

- Update your Rust server files, then restart. Carbon updates with it.
- If you restart without updating Rust, Carbon stays on the old build and logs `Skipped self-updating since the pending Carbon update has changed its protocol`.

Carbon stores the versions it last saw in `carbon/.protocol` to make this check.

### Edge, Experimental and Rust beta builds

These builds update on the next restart whenever a newer build is out. Nothing waits for Rust.

## Hook updates

Hooks are the points in Rust's code where plugins plug in. Carbon downloads the latest hooks from `cdn.carbonmod.gg` on every startup, after the server starts booting and before plugins load.

- Carbon gets the hooks that match its own version (its "protocol").
- If the download fails, Carbon logs `Unable to update the hooks at this time` and uses the hooks on disk.
- Set `HookUpdates` to `false` to always use the hooks on disk.

Run `c.protocol` to see the protocol your build uses.

## Switching builds

Use `c.changeversion` to move to a different build. The switch happens on the next restart.

```bash
c.changeversion production Release   # stable build
c.changeversion edge Debug           # newest changes
c.changeversion production Minimal   # plugins only
c.changeversion rustbeta_staging Debug
c.changeversion reset                # cancel a pending switch
```

The first argument is the build (`production`, `edge`, `experimental`, `rustbeta_staging`, `rustbeta_release`, `rustbeta_aux01`, `rustbeta_aux02`, `rustbeta_aux03`). The second is the build type (`Release`, `Debug` or `Minimal`). Check which types each build offers on [Getting Started](/owners/getting-started#releases).

`c.changeversion` turns `SelfUpdating.Enabled` back on if it was off, because the switch needs it.

## Update manually

If auto updates are off, install updates the same way you installed Carbon:

1. Stop the server.
2. Download the build from [Getting Started](/owners/getting-started#releases).
3. Extract it over your server folder.
4. Start the server.

See [Installing Carbon](/owners/installing-carbon) for details.

## Release schedule

- **Production** gets regular updates and hotfixes. On Rust's monthly wipe update, the matching Production build is usually published shortly before the Rust update goes live.
- **Edge** and **Experimental** update as changes land.
- **Rust beta builds** follow Facepunch's beta branches. For example, `staging` usually starts getting changes around the middle of the month.

Follow the [News](/news) page and the [release notes](/references/release-notes/) to see what changed.

::: info Carbon 3.0
In 3.0 the updater also keeps your flavor (for example `.Vanilla`), uses download timeouts, and swaps locked files by renaming them instead of skipping them. [Learn more](/owners/carbon-3)
:::

## Related

- [Configuring Carbon](/owners/configuring-carbon#selfupdating)
- [Installing Carbon](/owners/installing-carbon)
- [Getting Started](/owners/getting-started)
- [Release notes](/references/release-notes/)
