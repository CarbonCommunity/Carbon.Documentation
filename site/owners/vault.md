---
title: Keep keys in the vault
description: Store webhooks, passwords and API keys encrypted, so that you can share a config file without giving them away.
---

# Keep keys in the vault

Put a secret in the vault once, and write a placeholder in the config. You can then post that config when you ask for help, or show it on stream.

```json
// Before
"Webhook": "https://discord.com/api/webhooks/81.../kT9..."
```

```json
// After
"Webhook": "{global:discord_webhook}"
```

## Does your plugin support it?

Only settings the author marked for the vault can use it. The plugin's page says so, or the config already comes with a placeholder in `{ }`. In any other setting, the plugin gets the placeholder as plain text.

It also works the other way round: a setting made for the vault takes nothing else.

::: warning Don't put the key itself in a vault setting
The plugin receives nothing, and the next time it saves its config your key is replaced with `null`. Add it to the vault and write the placeholder.
:::

## Store a key

```console
c.vault_add discord_webhook "https://discord.com/api/webhooks/81.../kT9..."
```

The answer is:

```console
Added new vault factory encrypted item 'discord_webhook' for factory 'global'
```

Now write `{global:discord_webhook}` in the config, on its own between the quotes. `"Bearer {global:token}"` doesn't work, the placeholder has to be the whole value. Reload the plugin and you're done.

To change a key, run `c.vault_add` with the same name again and reload the plugin. To delete it, `c.vault_remove discord_webhook`.

## See what is in there

```console
c.vault
```

Names are shown, encrypted values are not.

If several plugins use the same name for different things, put them in groups. The group is the last word, after `true` for encrypted:

```console
c.vault_add token "abc123" true shop
```

This one is `{shop:token}`. `global` is only the group you get when you don't name one.

## What it protects, and what it doesn't

The vault is the file `server/<identity>/carbon.vault`, and the key to it is made from `carbon.id` in the same folder. That keeps secrets out of configs, screenshots and backups of your `carbon` folder. It doesn't help against someone who has all your server's files, because they have both.

Back up the two files together. Without the right `carbon.id` the encrypted values are lost.
