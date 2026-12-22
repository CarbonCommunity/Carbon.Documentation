---
title: Vault
description: Keep passwords and API keys out of plugin config files by storing them in Carbon's encrypted Vault.
---

# Vault

The Vault is an encrypted file where Carbon stores secrets like passwords, API keys and webhook URLs. A plugin config then points to the secret instead of containing it.

Use it when you share config files with others (for example when asking for help), or when you don't want secrets stored as plain text on disk.

::: warning Only works with plugins that support it
A plugin config only reads from the Vault if the plugin's developer marked that setting as protected. If a plugin doesn't support the Vault, the placeholder is used as-is and the plugin sees the literal text `{global:my_key}`.
:::

## Quick start

1. Add a secret in the server console:

   ```bash
   c.vault_add discord_webhook "https://discord.com/api/webhooks/..."
   ```

2. In the plugin's config file, replace the secret with a placeholder in the form `{factory:key}`:

   ```json
   {
     "Webhook URL": "{global:discord_webhook}"
   }
   ```

3. Reload the plugin. It now gets the real value, while the config file only shows the placeholder.

::: tip The placeholder must be the whole value
Write the placeholder on its own, like `"{global:discord_webhook}"`. In a protected setting, anything that isn't an exact placeholder for an existing key gives the plugin an empty value. That includes text around a placeholder, such as `"Bearer {global:token}"`, and a key you haven't added yet.
:::

`global` is the default factory. You only need another factory name if you want to group secrets (see below).

## Commands

All commands need admin (auth level 2).

| Command | What it does |
| --- | --- |
| `c.vault` | Lists every factory and key. Values of encrypted items are hidden. |
| `c.vault_add <key> <value> [encrypted] [factory]` | Adds a secret, or updates it if the key already exists. `encrypted` defaults to `true`. `factory` defaults to `global`. |
| `c.vault_remove <key> [factory]` | Removes a secret. `factory` defaults to `global`. |

::: warning Updating an existing key isn't saved right away
Adding a new key or removing one saves the Vault file. Changing the value of a key that already exists only changes it in memory, so it's lost on restart. To change a secret for good, run `c.vault_remove` first, then `c.vault_add` again.
:::

Examples:

```bash
# Encrypted secret in the default "global" factory
c.vault_add db_password "s3cret"

# Encrypted secret in a factory called "discord"
c.vault_add webhook "https://discord.com/api/webhooks/..." true discord

# Unencrypted value (shown by c.vault)
c.vault_add server_region "eu" false

# Remove the "webhook" key from the "discord" factory
c.vault_remove webhook discord
```

Output of `c.vault` looks like this:

```bash
factory     items          encrypted  value
 global     db_password    True
            server_region  False      eu
 discord    webhook        True
```

## Factories and keys

- A **factory** is a group, like a folder. The default is `global`.
- A **key** is the name of one secret inside a factory.
- A placeholder always uses both: `{factory:key}`, for example `{discord:webhook}`.

Use one factory per plugin or per service if you have many secrets. It keeps `c.vault` readable.

## Where the Vault is stored

The Vault is one file: `server/<identity>/carbon.vault`, next to your save files. For example `server/my_server_identity/carbon.vault`.

Encrypted values are locked with a key taken from `server/<identity>/carbon.id`. That file is created by Carbon and is unique to your server.

::: danger Back up carbon.vault and carbon.id together
If you move your server or restore a backup, copy **both** files. Without the matching `carbon.id`, Carbon can't decrypt the encrypted values in `carbon.vault`.
:::

The file is compressed and binary. Don't edit it by hand; use the commands above.

## For plugin developers

To let owners use the Vault for a config setting, add the `Vault.Protected` JSON converter to it. See [Vault for developers](/devs/features/vault).

## Related

- [Vault for developers](/devs/features/vault)
- [Configuring Carbon](/owners/configuring-carbon)
- [Commands reference](/references/commands/)
