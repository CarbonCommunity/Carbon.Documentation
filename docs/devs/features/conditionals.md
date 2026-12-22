---
title: Conditionals
description: Preprocessor symbols Carbon sets when it compiles your plugin, so you can include code only on certain platforms, branches or versions.
---

# Conditionals

When Carbon compiles a plugin, it sets a few preprocessor symbols. You can use them with `#if` to include code only on Carbon, only on Linux, only on a certain Rust branch, or only above a certain Rust or Carbon version.
Code inside a `#if` that is false is never compiled, so it can even use APIs that don't exist on that server.

## Quick start

```csharp
private void OnServerInitialized()
{
#if CARBON
    Puts("Running on Carbon.");
#else
    Puts("Running on Oxide.");
#endif
}
```

## Symbols Carbon sets

| Symbol | When it is set |
|--------|----------------|
| `CARBON` | Always on Carbon. Use `#if !CARBON` for Oxide-only code. |
| `RUST` | Always. |
| `OXIDE_PUBLICIZED` | Always. Added for compatibility with Oxide plugins that check for it. |
| `WIN` | The server runs on Windows. |
| `UNIX` | The server runs on Linux. |
| `MINIMAL` | The server runs the [Minimal](/owners/features/minimal) build of Carbon. |
| `RUST_RELEASE` | Carbon build for Rust's release (main) branch. |
| `RUST_STAGING` | Carbon build for Rust's staging branch. |
| `RUST_AUX01` – `RUST_AUX04` | Carbon build for one of Rust's aux branches. |
| `EXPERIMENTAL` | Experimental Carbon build. |
| `MODIFIERS_PATCHED` | A [modifier](/devs/features/modifiers) file exists for this plugin. |

Only one of the branch symbols (`RUST_RELEASE`, `RUST_STAGING`, `RUST_AUX01`–`RUST_AUX04`, `EXPERIMENTAL`) is set at a time.

::: info Carbon 3.0
`OXIDE_PUBLICIZED` is set by the Oxide compatibility package instead of Carbon's core config. On Ferrite servers, Ferrite adds its own symbols too. [Learn more](/devs/project/carbon-3-migration)
:::

## Operating system

```csharp
private void OnServerInitialized()
{
#if WIN
    Puts("Windows server.");
#elif UNIX
    Puts("Linux server.");
#endif
}
```

## Rust branch

```csharp
private void OnServerInitialized()
{
#if RUST_STAGING
    Puts("Staging branch.");
#elif RUST_AUX01 || RUST_AUX02
    Puts("An aux branch.");
#elif RUST_RELEASE
    Puts("Release branch.");
#endif
}
```

## Rust and Carbon versions

Sometimes you want to ship code for a Rust or Carbon update that isn't out yet. Version symbols let one file compile on both the old and the new version.

The format is `<GAME>_<CHECK>_<MAJOR>_<MINOR>_<PATCH>`:

| Part | Values |
|------|--------|
| `GAME` | `RUST` (Rust protocol, for example `2511.243.1`) or `CARBON` (Carbon protocol, for example `2026.12.03`) |
| `CHECK` | `ABV` (above), `BLW` (below) or `IS` (equal to) |
| `MAJOR_MINOR_PATCH` | The version, with `_` instead of `.`. Missing parts count as `0`. |

```csharp
private void OnServerInitialized()
{
#if RUST_ABV_2511_243_1
    Puts("Rust protocol is above 2511.243.1.");
#endif

#if RUST_BLW_2510
    Puts("Rust protocol is below 2510.0.0.");
#elif RUST_IS_2511_243_1
    Puts("Rust protocol is exactly 2511.243.1.");
#endif

#if CARBON_ABV_2026_12_03 || RUST_IS_2511_243_1
    Puts("Carbon protocol is above 2026.12.03, or Rust is 2511.243.1.");
#endif
}
```

Carbon reads every `#if` and `#elif` in your file, checks each version symbol against the running server, and sets the ones that are true. You can combine them with `||` and `&&`.

::: warning No `!` or brackets on version symbols
Carbon only recognises a version symbol when it starts the condition part, like `RUST_ABV_2511`. Written as `!RUST_ABV_2511` or `(RUST_ABV_2511)`, it is never set, so `#if !RUST_ABV_2511` is always true. Use `#else` or the opposite check (`BLW` instead of `!ABV`).
:::

::: tip
Rust's protocol is `network.save.report` from `Rust.Protocol`. Only the first three numbers of Carbon's protocol are compared.
:::

## Adding your own symbols

Server owners can add custom symbols. They are saved in `carbon/config.json` under `Compiler` → `ConditionalCompilationSymbols`.

| Command | What it does |
|---------|--------------|
| `c.addconditional <symbol>` | Adds a symbol and recompiles plugins that use conditionals. |
| `c.remconditional <symbol>` | Removes a symbol and recompiles plugins that use conditionals. |
| `c.conditionals` | Lists the saved symbols. |

All three need auth level 2.

```csharp
private void OnServerInitialized()
{
#if MY_SERVER_PVE
    Puts("PvE rules enabled.");
#endif
}
```

## Related

- [Creating your first plugin](/devs/creating-your-first-plugin)
- [Modifiers](/devs/features/modifiers)
- [Configuring Carbon](/owners/configuring-carbon)
