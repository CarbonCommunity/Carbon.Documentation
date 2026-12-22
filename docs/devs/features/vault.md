---
title: Vault
description: Keep passwords and API keys out of plugin config files with Carbon's encrypted vault.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { CodeIcon } from 'lucide-vue-next'
</script>

# Vault

The vault is an encrypted store for secrets like passwords, API keys and webhook URLs. Your config file holds a placeholder such as `{global:dbpass}`, and Carbon swaps in the real value when the config loads.

This page shows plugin developers how to support it. Server owners: see [Vault for owners](/owners/features/vault).

<CarbonButton href="https://github.com/CarbonCommunity/Carbon/blob/production/src/Carbon.Components/Carbon.Common/src/Carbon/Components/Vault.cs" :icon="CodeIcon" text="Source Code" external/>

## Quick start

Add the `Vault.Protected` converter to any `string` config field that may hold a secret.

```csharp
using Newtonsoft.Json;

namespace Carbon.Plugins;

[Info("MyPlugin", "You", "1.0.0")]
public class MyPlugin : CarbonPlugin
{
    private Configuration config;

    private class Configuration
    {
        public string Username = "admin";

#if CARBON
        [JsonConverter(typeof(Carbon.Components.Vault.Protected))]
#endif
        public string Password;
    }

    protected override void LoadConfig()
    {
        base.LoadConfig();
        config = Config.ReadObject<Configuration>();
    }

    protected override void LoadDefaultConfig() => config = new Configuration();

    protected override void SaveConfig() => Config.WriteObject(config);
}
```

The owner then stores the secret and points the config at it:

```bash
c.vault_add dbpass "my-secret-password"
```

```json
{
  "Username": "admin",
  "Password": "{global:dbpass}"
}
```

At runtime `config.Password` is `my-secret-password`. The file on disk only ever contains `{global:dbpass}`.

## How it works

- Values are grouped into **factories**. A factory is like a folder. The default factory is `global`.
- A placeholder has the form `{factory:key}`, for example `{global:dbpass}` or `{discord:webhook}`.
- When the config is **read**, a protected field that matches a vault placeholder gets the real value.
- When the config is **written**, a protected field whose value matches a vault entry is written back as its placeholder. Secrets don't leak into the file on save.

::: warning
A protected field only accepts vault placeholders on Carbon. If it holds plain text that isn't in the vault, it reads as `null`. Tell your users to add their secret with `c.vault_add` first.
:::

## Oxide compatibility

Wrap the attribute in `#if CARBON` as shown above. On Oxide the attribute is skipped, so the field is a normal string and users put the plain value in the config. See [Conditionals](/devs/features/conditionals).

## Reading the vault from code

You can also read and write values directly with the static `Vault` class in `Carbon.Components`.

```csharp
using Carbon.Components;

// Read a value
var token = Vault.Get("discord", "bot_token");

// Add or update a value (encrypted by default)
Vault.Add("discord", "bot_token", "abc123", encrypted: true);

// Remove a value
Vault.Remove("discord", "bot_token");
```

| Method | What it does |
| --- | --- |
| `Vault.Get(factory, key)` | Returns the value, or `null` (with a warning) if it doesn't exist. |
| `Vault.Add(factory, key, value, encrypted = true)` | Adds or updates a value. Returns `false` if any argument is empty. |
| `Vault.Remove(factory, key)` | Removes a value. Returns `true` if it existed. |
| `Vault.GetFactories()` | All factories and their items. |

## Console commands

All need auth level 2.

| Command | What it does |
| --- | --- |
| `c.vault` | Lists every factory and key. Encrypted values are hidden. |
| `c.vault_add <key> <value> [encrypted] [factory]` | Adds or updates a value. `encrypted` defaults to `true`, `factory` to `global`. |
| `c.vault_remove <key> [factory]` | Removes a value. `factory` defaults to `global`. |

```bash
> c.vault_add webhook "https://discord.com/api/webhooks/..." true discord
Added new vault factory encrypted item 'webhook' for factory 'discord'

> c.vault
factory   items    encrypted  value
 discord  webhook  True
 global   motd     False      Welcome!
```

## Storage

- The vault is one file: `carbon.vault` in the server identity folder (for example `server/my_server/carbon.vault`).
- It is compressed, and encrypted values use AES-GCM.
- The encryption key comes from the server's `carbon.id` file in the same folder.

::: danger
Back up `carbon.vault` and `carbon.id` together. Without the matching `carbon.id`, encrypted values can't be read.
:::

## Related

- [Vault for server owners](/owners/features/vault)
- [Conditionals](/devs/features/conditionals)
- [Web requests](/devs/features/web-requests)
