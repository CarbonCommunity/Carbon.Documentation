---
title: Whitelist Module
description: Only let approved players join your server, using a permission or a group.
---

# Whitelist Module

Whitelist blocks every player who isn't on your list. Players get on the list through a permission or a group.

It is off by default. Use it for private servers, events, or test servers.

![Whitelist Module](/misc/whitelist_a.webp){width=1640px height=502px}

## Quick start

1. In the server console, run `c.setmodule Whitelist 1`.
2. Add your players:

```bash
c.usergroup add 76561198000000000 whitelisted
```

Players not on the list are now kicked when they connect, with the message "Not whitelisted". Owners (auth level 2, set with `ownerid`) can always join, so you won't lock yourself out.

## Who can join

A player can join if any of these is true:

- They have the `whitelist.bypass` permission.
- They are in the `whitelisted` group.
- They are a server owner (auth level 2, set with `ownerid`). Moderators (auth level 1) still need the permission or group.

Players already online when you enable the module are not kicked. The check runs when a player connects.

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule Whitelist 1` |
| Turn off | `c.setmodule Whitelist 0` |
| Config file | `carbon/modules/Whitelist/config.json` |
| Reload config | `c.loadmodule Whitelist` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

## Managing the list

```bash
# Add a player by permission
c.grant user 76561198000000000 whitelist.bypass

# Or add a player to the group
c.usergroup add 76561198000000000 whitelisted

# Remove a player
c.revoke user 76561198000000000 whitelist.bypass
c.usergroup remove 76561198000000000 whitelisted
```

You can also grant the permission to a whole group, for example `c.grant group vip whitelist.bypass`.

## Config keys

| Key | Default | What it does |
| --- | --- | --- |
| `BypassPermission` | `whitelist.bypass` | Players with this permission can join. |
| `BypassGroup` | `whitelisted` | Players in this group can join. The group is created for you. |

```json
{
  "Enabled": true,
  "Config": {
    "BypassPermission": "whitelist.bypass",
    "BypassGroup": "whitelisted"
  }
}
```

## Permissions

| Permission | What it does |
| --- | --- |
| `whitelist.bypass` | Lets the player join while the whitelist is on. |

The module has no commands.

## Kick message

The default English message is `Not whitelisted`, under the key `denied`. To change it, edit `carbon/lang/en/Whitelist.json`. For other languages, add the same file under that language's folder, for example `carbon/lang/de/Whitelist.json`.

::: info Carbon 3.0
Permission checks go through Carbon's access control. With the Oxide package installed, `c.grant` and `c.usergroup` work as above. Without it, only server owners (`ownerid`) can join. [Learn more](/owners/carbon-3)
:::

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Selective EAC Module](/owners/modules/optional-modules/selective-eac-module)
- [Permissions for developers](/devs/features/permissions)
